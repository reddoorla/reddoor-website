import { json } from "@sveltejs/kit";
import * as privateEnv from "$app/env/private";
import * as publicEnv from "$app/env/public";
import * as prismicio from "$lib/prismicio";
import { currentlyShowsHidden } from "$lib/server/content-visibility";
import type { RequestHandler } from "./$types";

// A live probe — must never be prerendered.
export const prerender = false;

type PrismicHealth = "ok" | "error" | "skipped";

type PrismicClient = { getRepository: () => Promise<unknown> };
type PrismicModule = {
  createClient?: (opts: { fetch: typeof globalThis.fetch }) => PrismicClient;
  isPlaceholderRepo?: boolean;
};

// Server-side Prismic reachability probe. Hits the PUBLIC repository-metadata
// endpoint (getRepository — no token), time-boxed, returning ONLY a status
// string; the repository body is never included (/health is public).
async function probePrismic(fetch: typeof globalThis.fetch): Promise<PrismicHealth> {
  const mod = prismicio as PrismicModule;
  const isPlaceholder = mod.isPlaceholderRepo ?? false;
  if (isPlaceholder || typeof mod.createClient !== "function") return "skipped";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const client = mod.createClient({ fetch });
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("prismic health probe timed out")), 5000);
    });
    await Promise.race([client.getRepository(), timeout]);
    return "ok";
  } catch {
    return "error";
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const GET: RequestHandler = async ({ fetch }) => {
  const prismic = await probePrismic(fetch);
  const forms = {
    ingestUrl: !!privateEnv.FORMS_INGEST_URL,
    ingestToken: !!privateEnv.FORMS_INGEST_TOKEN,
    turnstile: !!publicEnv.PUBLIC_TURNSTILE_SITE_KEY?.trim(),
    // Declares that this deploy's contact form forwards the `testMode` marker
    // to central ingest (contact +page.server.ts action payload) — the fleet
    // form-e2e probe refuses to submit without this flag. Never copy it to a
    // build whose form does not forward the marker (the probe would land as a
    // real lead).
    testMode: true,
  };
  // What a lead or an order needs after it is accepted. Without one of these it
  // still reaches the visitor as a success, so say here which are unset.
  const integrations = {
    crm: !!privateEnv.CRM_FUNNEL_ACTIVE_TOKEN,
    stripe: !!privateEnv.STRIPE_SECRET_KEY?.trim(),
    stripeWebhook: !!privateEnv.STRIPE_WEBHOOK_SECRET?.trim(),
    email: !!privateEnv.RESEND_API_KEY?.trim(),
  };
  // We're inside the handler, so the function ran; ok is false only when the
  // Prismic probe actively errored.
  const ok = prismic !== "error";
  // Per deploy, not per request: the cookie case is a preview session, not a
  // mode. Production answers "hidden"; the staging site answers "shown".
  const hiddenContent = currentlyShowsHidden(undefined) ? "shown" : "hidden";
  return json({ ok, prismic, forms, integrations, hiddenContent });
};
