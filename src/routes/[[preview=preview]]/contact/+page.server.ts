import { fail } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { PUBLIC_TURNSTILE_SITE_KEY } from "$app/env/public";
import { submitToIngest, screenSubmission } from "@reddoorla/maintenance/forms";
import { ogCardPath } from "$lib/og/url";
import { createClient } from "$lib/prismicio";
import { leadSource } from "$lib/server/lead-source";
import { alertLead } from "$lib/server/lead-alert";
import { replyCopyFor } from "$lib/server/reply-copy";
import { loadRouteMeta } from "$lib/server/route-meta";
import type { Actions, PageServerLoad } from "./$types";

// The root layout sets `prerender = "auto"`; this page now has a form `action`,
// and a prerendered/static page can't run a server action ("Cannot prerender
// pages with actions"). Opt this route out — it is genuinely dynamic now.
export const prerender = false;

export const load: PageServerLoad = async ({ fetch, cookies }) => {
  // Editor overrides from the page's route_meta document, if one exists.
  const meta = await loadRouteMeta(createClient({ fetch, cookies }), "contact");
  return {
    title: meta?.meta_title || "Contact | Reddoor Creative",
    meta_description:
      meta?.meta_description ||
      "We design beautiful marketing materials that help you thrive. Talk to us.",
    meta_title: meta?.meta_title || "Contact | Reddoor Creative",
    meta_image: meta?.meta_image || ogCardPath("site", "contact"),
    // Planted per-request for the bot timing check (see screenSubmission).
    formTs: Date.now(),
  };
};

function elapsedMs(tsRaw: FormDataEntryValue | null): number | null {
  const ts = Number(tsRaw);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  return Date.now() - ts;
}

export const actions: Actions = {
  default: async (event) => {
    // Destructured from the event rather than in the signature: replyCopyFor
    // needs the whole RequestEvent to build a Prismic client bound to this
    // request's fetch.
    const { request, fetch, url, getClientAddress } = event;
    const form = await request.formData();

    // Bot screen: a filled honeypot or an implausibly fast fill is silently
    // accepted (no forward) so bots get no signal.
    const screen = screenSubmission({
      botField: form.get("bot-field")?.toString() ?? null,
      elapsedMs: elapsedMs(form.get("ts")),
    });
    if (!screen.ok) return { success: true };

    // Server-side validation: the browser's `required` attributes don't bind a
    // direct POST — an empty submission must not report success, and oversized
    // payloads must not be forwarded to ingest.
    const fields = {
      name: form.get("name")?.toString().trim() ?? "",
      email: form.get("email")?.toString().trim() ?? "",
      phone: form.get("phone")?.toString().trim() ?? "",
      message: form.get("message")?.toString().trim() ?? "",
      company: form.get("company")?.toString().trim() ?? "",
    };
    const MAX_LEN = { name: 200, email: 254, phone: 50, message: 5000, company: 200 };
    if (!fields.email || !fields.message) {
      return fail(400, { error: "Please provide an email address and a message." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) {
      return fail(400, { error: "Please provide a valid email address." });
    }
    for (const key of Object.keys(MAX_LEN) as (keyof typeof MAX_LEN)[]) {
      if (fields[key].length > MAX_LEN[key]) {
        return fail(400, { error: "One of the fields is too long — please shorten it." });
      }
    }

    const testMode = form.get("testMode")?.toString() === "true";
    const alert = (problem: string) =>
      testMode
        ? Promise.resolve(false)
        : alertLead({ form: "contact form", problem, ...fields }, fetch);

    if (!env.FORMS_INGEST_URL || !env.FORMS_INGEST_TOKEN) {
      console.error("[contact] FORMS_INGEST_URL / FORMS_INGEST_TOKEN not set");
      await alert("This message was not stored: the site has no address or token for the store.");
      return fail(500, {
        error: "The contact form is temporarily unavailable. Please email info@reddoorla.com.",
      });
    }

    // Transient `_meta` envelope for central ingest: the Cloudflare Turnstile token
    // (verified centrally) plus IP/UA used only for verification + scoring. None of
    // it is persisted. Reddoor's site row requires the token: a message without one is
    // stored as spam and emails nobody (see the end of this action).
    const turnstileToken = form.get("cf-turnstile-response")?.toString().trim();
    const userAgent = request.headers.get("user-agent")?.trim();
    let clientIp: string | undefined;
    try {
      clientIp = getClientAddress();
    } catch {
      // Some adapters expose no client address — drop it silently.
    }
    const meta = {
      ...(turnstileToken ? { turnstileToken } : {}),
      ...(clientIp ? { clientIp } : {}),
      ...(userAgent ? { userAgent } : {}),
    };

    // Confirmation-email copy the client wrote in Prismic, resolved
    // server-side. Undefined until the `form replies` document is written —
    // the shared package then sends its own per-form-type default, so this
    // form keeps replying exactly as it does today until copy exists.
    const reply = await replyCopyFor(event, "contact");

    let sentSource: unknown;
    try {
      sentSource = JSON.parse(form.get("source")?.toString() ?? "null");
    } catch {
      // Not ours: treated as none.
    }

    const result = await submitToIngest({
      url: env.FORMS_INGEST_URL,
      token: env.FORMS_INGEST_TOKEN,
      fetch,
      payload: {
        formType: "contact",
        name: fields.name || undefined,
        email: fields.email,
        phone: fields.phone || undefined,
        message: fields.message,
        company: fields.company || undefined,
        sourceUrl: `${url.origin}${url.pathname}`,
        ...leadSource(sentSource, url.href),
        // Synthetic end-to-end probe marker (the fleet `form-e2e` audit). Forwarded
        // ONLY when the submitted form carries testMode=true — a real visitor never
        // sets it; central ingest recognizes it and routes the submission away from
        // every real sink.
        ...(testMode ? { testMode: true } : {}),
        ...(Object.keys(meta).length ? { _meta: meta } : {}),
        ...(reply ? { _reply: reply } : {}),
      },
    });

    if (!result.ok) {
      console.error(`[contact] ingest failed (${result.status}): ${result.error}`);
      await alert(
        "The submissions store did not confirm this message, so it may not be there. The visitor was asked to try again or email.",
      );
      return fail(502, {
        error:
          "Something went wrong sending your message. Please try again or email info@reddoorla.com.",
      });
    }
    // Stored, but as spam that nobody is emailed about, so do not thank the
    // visitor for it. No alert here: the 13 tokenless messages read on 12-22
    // were all solicitations, and a real sender is told what to do. The fleet's
    // probe sends no token and must see success.
    if (!turnstileToken && PUBLIC_TURNSTILE_SITE_KEY?.trim() && !testMode) {
      return fail(400, {
        error:
          "Our security check didn’t run in your browser, so your message may not reach us. Please email info@reddoorla.com instead.",
      });
    }
    return { success: true };
  },
};
