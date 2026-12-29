import { json } from "@sveltejs/kit";
import { submitToIngest, screenSubmission } from "@reddoorla/maintenance/forms";
import {
  addCrmNote,
  addCrmTags,
  attributionFields,
  attributionLines,
  upsertCrmContact,
} from "$lib/ghl/client";
import { TAG_FRICTION_SURVEY } from "$lib/ghl/constants";
import { eventTags } from "$lib/ghl/events";
import { normalizeZone } from "$lib/schedule/timezone";
import {
  bandLabel,
  isCompleteAnswers,
  scoreSurvey,
  type SurveyResult,
} from "$lib/friction-score/score";
import { ROLES, SCALE, STAGES, STATEMENTS } from "$lib/friction-score/survey";
import { LOW_ANSWER_MAX, LOW_ANSWER_TELLS } from "$lib/server/friction-survey-notes";
import { oneLine, passedIngest, sendLead } from "$lib/server/lead";
import { leadSource } from "$lib/server/lead-source";
import { alertLead } from "$lib/server/lead-alert";
import * as env from "$app/env/private";
import type { RequestHandler } from "./$types";

// The Brand Friction Survey's email gate (/friction-score). Modelled on
// /api/inquiry: the bot screen first, then validation, then central ingest as
// the source of record (the notification to Reddoor), then the CRM on top of
// it, best-effort. The score is computed HERE from the 18 answers, never taken
// from the browser, so the note a salesperson reads cannot be forged upward.
export const prerender = false;

const MAX_LEN = {
  email: 254,
  firstName: 100,
  company: 200,
  sourceUrl: 500,
  referrer: 500,
  // Cloudflare documents a token as at most 2048 characters.
  turnstileToken: 2048,
};

/** The ingest message's first words. */
const SOURCE = "Brand Friction Survey";

const scaleLabel = (v: number) => SCALE.find((s) => s.value === v)?.full ?? String(v);

/** The visitor's answers and score, as the ingest message carries them. */
function composeMessage(
  r: SurveyResult,
  answers: number[],
  who: { company: string; role: string; stage: string },
): string {
  return [
    `${SOURCE}: ${r.overall}/100, ${bandLabel(r.band)}. Biggest Barrier: ${r.biggestBarrier.label}.`,
    "",
    `Company: ${who.company}`,
    `Role: ${who.role}`,
    `Company stage: ${who.stage || "—"}`,
    "",
    ...r.categories.map((c) => `${c.label}: ${c.score}/100`),
    "",
    ...STATEMENTS.map((s, i) => `${s.n}. ${s.text} ${answers[i]} (${scaleLabel(answers[i])})`),
  ].join("\n");
}

/** The CRM note: the message plus what each low answer tells Reddoor. */
function composeNote(message: string, answers: number[], attribution: string[]): string {
  const lows = STATEMENTS.filter((_, i) => answers[i] <= LOW_ANSWER_MAX).map(
    (s) => `${s.n}. ${LOW_ANSWER_TELLS[s.n]}`,
  );
  return [
    message,
    "",
    lows.length
      ? ["What the low answers (1–2) tell us:", ...lows].join("\n")
      : "No low answers (1–2).",
    "",
    ...attribution,
  ].join("\n");
}

export const POST: RequestHandler = async ({ request, fetch, url, getClientAddress, cookies }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Malformed request." }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return json({ error: "Malformed request." }, { status: 400 });
  }

  const str = (v: unknown) => (typeof v === "string" ? oneLine(v) : "");

  // Bot screen FIRST, ahead of every 400, exactly as /api/inquiry: a filled
  // honeypot or an implausibly fast fill is silently accepted and forwarded
  // nowhere, so a bot gets no accepted-vs-rejected signal.
  const ts = Number(body.ts);
  const screen = screenSubmission({
    botField: str(body.botField) || null,
    elapsedMs: Number.isFinite(ts) && ts > 0 ? Date.now() - ts : null,
  });
  if (!screen.ok) return json({ success: true });

  // The answers are the page's own radios: a wrong shape is a bug or a bot.
  if (!isCompleteAnswers(body.answers)) {
    return json({ error: "Malformed request." }, { status: 400 });
  }
  const answers = body.answers;

  const email = str(body.email);
  const firstName = str(body.firstName);
  const company = str(body.company);
  const role = str(body.role);
  const stage = str(body.stage);
  // Neither is the visitor's to fix: a long campaign URL is cut, never refused,
  // so it cannot cost them 18 answers (review round 1).
  const sourceUrl = str(body.sourceUrl).slice(0, MAX_LEN.sourceUrl);
  const referrer = str(body.referrer).slice(0, MAX_LEN.referrer);
  const timezone = normalizeZone(body.timezone);

  if (!firstName) return json({ error: "Please tell us your first name." }, { status: 400 });
  if (!email) return json({ error: "Please provide an email address." }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: "Please provide a valid email address." }, { status: 400 });
  }
  if (!company) return json({ error: "Please tell us your company." }, { status: 400 });
  if (!(ROLES as readonly string[]).includes(role)) {
    return json({ error: "Please choose your role." }, { status: 400 });
  }
  if (stage && !(STAGES as readonly string[]).includes(stage)) {
    return json({ error: "Please choose your company stage." }, { status: 400 });
  }
  if (
    email.length > MAX_LEN.email ||
    firstName.length > MAX_LEN.firstName ||
    company.length > MAX_LEN.company
  ) {
    return json({ error: "One of the fields is too long — please shorten it." }, { status: 400 });
  }

  // Forwarded as /api/inquiry forwards it: the reddoor site row requires
  // Turnstile, so a tokenless submission is stored as spam and emails nobody.
  // Only length-checked here; central ingest verifies it.
  const rawToken = str(body.turnstileToken);
  const turnstileToken =
    rawToken && rawToken.length <= MAX_LEN.turnstileToken ? rawToken : undefined;
  const userAgent = request.headers.get("user-agent")?.trim();
  let clientIp: string | undefined;
  try {
    clientIp = getClientAddress();
  } catch {
    // Some adapters expose no client address.
  }
  const meta = {
    ...(turnstileToken ? { turnstileToken } : {}),
    ...(clientIp ? { clientIp } : {}),
    ...(userAgent ? { userAgent } : {}),
  };

  const result = scoreSurvey(answers);
  const message = composeMessage(result, answers, { company, role, stage });
  const source = sourceUrl || `${url.origin}${url.pathname}`;
  const testMode = body.testMode === true;

  const alert = (problem: string) =>
    testMode
      ? Promise.resolve(false)
      : alertLead({ form: "friction survey", problem, email, name: firstName, message }, fetch);

  if (!env.FORMS_INGEST_URL || !env.FORMS_INGEST_TOKEN) {
    console.error("[friction-survey] FORMS_INGEST_URL / FORMS_INGEST_TOKEN not set");
    await alert("This survey was not stored: the site has no address or token for the store.");
    return json(
      { error: "The survey is temporarily unavailable. Please email info@reddoorla.com." },
      { status: 500 },
    );
  }

  const from = leadSource(body.source, str(body.sourceUrl));
  const ingest = await submitToIngest({
    url: env.FORMS_INGEST_URL,
    token: env.FORMS_INGEST_TOKEN,
    fetch,
    payload: {
      // Central ingest knows five form types and files any other as "contact"
      // (maintenance src/reports/submission-row.ts toFormType). A survey that
      // collects an email is a lead, so it rides as "inquiry"; the message's
      // first words name the survey.
      formType: "inquiry",
      email,
      name: firstName,
      firstName,
      message,
      sourceUrl: source,
      utm: from.utm,
      extra: {
        ...from.extra,
        survey: "brand-friction",
        answers,
        score: result.overall,
        band: result.band,
        categories: Object.fromEntries(result.categories.map((c) => [c.id, c.score])),
        biggestBarrier: result.biggestBarrier.id,
        company,
        role,
        stage,
        // The message is this endpoint's template, the same words for everyone
        // with the same answers; what the visitor typed is the name and company.
        composedMessage: true,
        visitorText: [firstName, company].join("\n"),
      },
      ...(testMode ? { testMode: true } : {}),
      ...(Object.keys(meta).length ? { _meta: meta } : {}),
    },
  });
  if (!ingest.ok) {
    console.error(`[friction-survey] ingest failed (${ingest.status}): ${ingest.error}`);
    await alert(
      "The submissions store did not confirm this survey, so it may not be there. It is not in the CRM.",
    );
    return json(
      { error: "Something went wrong. Please try again or email info@reddoorla.com." },
      { status: 502 },
    );
  }

  // The server copy of the browser's Lead. sendLead sends nothing unless the
  // page is a funnel path, consent was accepted, a token and _fbp are present,
  // and the per-IP slot is free.
  const leadSent: Promise<boolean> = testMode
    ? Promise.resolve(false)
    : sendLead({
        tag: body.metaLead,
        // Uncut, as on /api/inquiry.
        sourceUrl: str(body.sourceUrl),
        url,
        userAgent,
        clientIp,
        passed: passedIngest(ingest),
        email,
        phone: "",
        cookies,
        fetch,
      }).catch((err) => {
        console.error(`[friction-survey] Lead not sent: ${(err as Error)?.message ?? err}`);
        return false;
      });

  // The CRM, on top of ingest and never fatal: the visitor still sees their
  // scorecard if it fails. Probes never touch it, and neither does a survey
  // ingest did not pass.
  if (!testMode) {
    if (!env.CRM_FUNNEL_ACTIVE_TOKEN) {
      console.warn("[friction-survey] CRM_FUNNEL_ACTIVE_TOKEN not set — skipping CRM sync");
    } else if (!passedIngest(ingest)) {
      console.warn(
        `[friction-survey] not passed by ingest (spam=${ingest.spam}, turnstile=${ingest.turnstile}): no CRM sync`,
      );
      if (ingest.turnstile !== true) {
        await alert(
          "The spam check did not pass this survey, so it is in the submissions store only (look under spam too), not in the CRM. If it reads like a real person, add them by hand.",
        );
      }
    } else {
      const token = env.CRM_FUNNEL_ACTIVE_TOKEN;
      const contact = await upsertCrmContact({
        token,
        fetch,
        email,
        firstName,
        timezone,
        // lead_source only. `funnel` is left alone: it holds an industry page's
        // uid, which the CRM's chase emails send people back to (/inquiry
        // falls back to /medtech for anything else), so the survey must not
        // overwrite it (review round 2 cut round 1's funnel write).
        customFields: attributionFields(""),
      });
      if (!contact.ok) {
        console.error(`[friction-survey] CRM upsert failed (${contact.status}): ${contact.error}`);
        await alert(
          "This survey went to the submissions store (look under spam too), but the CRM did not take it.",
        );
      } else if (!contact.data.contactId) {
        // An upsert that names no contact: tags and a note would go nowhere.
        console.error("[friction-survey] CRM upsert returned no contact id");
        await alert(
          "This survey went to the submissions store (look under spam too), but the CRM did not take it.",
        );
      } else {
        const contactId = contact.data.contactId;
        const [tagged, noted] = await Promise.all([
          addCrmTags({
            token,
            fetch,
            contactId,
            tags: [TAG_FRICTION_SURVEY, ...eventTags(source)],
          }),
          addCrmNote({
            token,
            fetch,
            contactId,
            body: composeNote(message, answers, attributionLines(source, referrer)),
          }),
        ]);
        const failed = [!tagged.ok && "tag", !noted.ok && "note"].filter(Boolean);
        console.info(`[friction-survey] -> crm contact ${contactId}`);
        if (failed.length) {
          console.warn(
            `[friction-survey] contact ${contactId} saved; failed: ${failed.join(", ")}`,
          );
          await alert(
            `The CRM saved this contact, but not everything with it. Missing: ${failed.join(", ")}.`,
          );
        }
      }
    }
  }

  // `lead` tells the browser to fire its half of the Lead, and only then.
  return json({ success: true, ...((await leadSent) ? { lead: true } : {}) });
};
