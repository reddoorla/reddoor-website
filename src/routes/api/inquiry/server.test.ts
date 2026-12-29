import { createHash } from "node:crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { TAG_APPLICATION_COMPLETED } from "$lib/ghl/constants";
import { HELD_ALERT_LIMIT, resetAlertLimit } from "$lib/server/lead-alert";
import { resetLeadLimit } from "$lib/server/leadLimit";

// The e2e suite stubs /api/inquiry wholesale, so the handler's own logic —
// screen ordering, validation, message composition, ingest forwarding — runs
// nowhere else. This exercises it directly. submitToIngest is mocked to capture
// payloads and drive success/failure; screenSubmission stays REAL so the
// honeypot/timing contract is the true one.
const submitToIngest = vi.fn();
// Mutable per test: the Conversions API token and test code are read at call
// time through getters, so a test can unset the token without re-mocking.
const metaEnv = vi.hoisted(() => ({
  META_CAPI_ACCESS_TOKEN: "test-token" as string | undefined,
  META_CAPI_TEST_EVENT_CODE: undefined as string | undefined,
  // Unset by default, as it was under $env/dynamic: the CRM sync stays off in
  // every test except the ones that set it.
  CRM_FUNNEL_ACTIVE_TOKEN: undefined as string | undefined,
}));
const ingest = vi.hoisted(() => ({
  url: "https://ingest.test/api/forms/reddoor" as string | undefined,
}));
vi.mock("$app/env/private", () => ({
  get FORMS_INGEST_URL() {
    return ingest.url;
  },
  FORMS_INGEST_TOKEN: "test-token",
  RESEND_API_KEY: "re_test",
  get CRM_FUNNEL_ACTIVE_TOKEN() {
    return metaEnv.CRM_FUNNEL_ACTIVE_TOKEN;
  },
  get META_CAPI_ACCESS_TOKEN() {
    return metaEnv.META_CAPI_ACCESS_TOKEN;
  },
  get META_CAPI_TEST_EVENT_CODE() {
    return metaEnv.META_CAPI_TEST_EVENT_CODE;
  },
}));
vi.mock("@reddoorla/maintenance/forms", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@reddoorla/maintenance/forms")>();
  return { ...actual, submitToIngest: (opts: unknown) => submitToIngest(opts) };
});
// The CRM client, replaced whole: each sync resolves to a contact unless a test
// swaps in its own implementation (to make the CRM slow, say).
const crm = vi.hoisted(() => ({
  application: vi.fn(async (_opts: unknown) => ({ ok: true, data: { contactId: "c1" } })),
  inquiry: vi.fn(async (_opts: unknown) => ({ ok: true, data: { contactId: "c1" } })),
}));
vi.mock("$lib/ghl/client", () => ({
  syncApplicationToCrm: (opts: unknown) => crm.application(opts),
  syncInquiryToCrm: (opts: unknown) => crm.inquiry(opts),
}));

// The page's step titles, as Prismic serves them. A rejected lookup stands in
// for an outage, a `page`-type campaign, or an unknown uid.
const getByUID = vi.fn();
vi.mock("$lib/prismicio", () => ({ createClient: () => ({ getByUID }) }));
const industryDoc = (titles: string[]) => ({
  data: {
    slices: [
      {
        slice_type: "text_columns",
        variation: "iconColumns",
        primary: { columns: titles.map((title) => ({ title })) },
      },
    ],
  },
});

const { POST } = await import("./+server");
const { questionsFor } = await import("$lib/ghl/questions");
const { DEFAULT_INQUIRY_SURVEY_ID } = await import("$lib/ghl/constants");

type Body = Record<string, unknown>;
// Comfortably past the min-fill timing screen, so timing never masks the thing
// under test.
const OLD_TS = () => Date.now() - 10_000;

/** Graph is stubbed through the event's fetch; ingest and the CRM never use it. */
let graph: ReturnType<typeof vi.fn>;

function call(
  body: Body,
  opts: {
    cookies?: Record<string, string>;
    /** Replaces the cookie jar outright, for a test that makes reading it throw. */
    cookieJar?: { get: (name: string) => string | undefined };
    userAgent?: string | null;
    /** The client address; null makes getClientAddress throw (no address). */
    ip?: string | null;
    origin?: string;
  } = {},
) {
  const origin = opts.origin ?? "https://reddoorla.com";
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.userAgent !== null) headers["user-agent"] = opts.userAgent ?? "vitest";
  const event = {
    request: new Request(`${origin}/api/inquiry`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    fetch: graph,
    url: new URL(`${origin}/api/inquiry`),
    getClientAddress: () => {
      if (opts.ip === null) throw new Error("no client address");
      return opts.ip ?? "203.0.113.7";
    },
    cookies: opts.cookieJar ?? { get: (name: string) => opts.cookies?.[name] },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
  return Promise.resolve(POST(event)).then(async (res: Response) => ({
    status: res.status,
    json: (await res.json().catch(() => ({}))) as Record<string, unknown>,
  }));
}

const lastPayload = () =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (submitToIngest.mock.calls.at(-1)?.[0] as any).payload as Record<string, unknown>;

beforeEach(() => {
  resetLeadLimit();
  resetAlertLimit();
  getByUID.mockReset();
  getByUID.mockRejectedValue(new Error("no such document"));
  submitToIngest.mockReset();
  submitToIngest.mockResolvedValue({ ok: true, id: "sub_1", spam: false, turnstile: true });
  metaEnv.META_CAPI_ACCESS_TOKEN = "test-token";
  metaEnv.META_CAPI_TEST_EVENT_CODE = undefined;
  metaEnv.CRM_FUNNEL_ACTIVE_TOKEN = undefined;
  crm.application.mockClear();
  crm.inquiry.mockClear();
  graph = vi.fn(async () => new Response(null, { status: 200 }));
});

/** Calls the Conversions API (Graph) made by this request, if any. */
const graphCalls = () =>
  graph.mock.calls.filter(([u]) => String(u).startsWith("https://graph.facebook.com/"));
/** The one event Meta received. */
const sentEvent = () => {
  expect(graphCalls()).toHaveLength(1);
  const init = graphCalls()[0][1] as RequestInit;
  return JSON.parse(String(init.body)).data[0];
};

describe("POST /api/inquiry", () => {
  it("runs the honeypot screen BEFORE any validation 400", async () => {
    // A filled honeypot AND a malformed answers array: the bot must get the
    // silent-success contract, never the 400 that would confirm it reached
    // validation. This is the ordering the fix restored.
    const { status, json } = await call({
      email: "bot@spam.test",
      botField: "i am a bot",
      answers: "not-an-array",
      ts: OLD_TS(),
    });
    expect(status).toBe(200);
    expect(json).toEqual({ success: true });
    expect(submitToIngest).not.toHaveBeenCalled();
  });

  it("rejects a malformed answers array once past the screen", async () => {
    const { status, json } = await call({ email: "a@b.com", answers: 123, ts: OLD_TS() });
    expect(status).toBe(400);
    expect(String(json.error)).toMatch(/malformed/i);
    expect(submitToIngest).not.toHaveBeenCalled();
  });

  it("rejects a missing or invalid email with 400 and forwards nothing", async () => {
    expect((await call({ ts: OLD_TS() })).status).toBe(400);
    expect((await call({ email: "nope", ts: OLD_TS() })).status).toBe(400);
    expect(submitToIngest).not.toHaveBeenCalled();
  });

  it("forwards a step-one email capture as an inquiry", async () => {
    const { status } = await call({
      email: "buyer@example.com",
      step: "The Diagnosis",
      ts: OLD_TS(),
    });
    expect(status).toBe(200);
    expect(submitToIngest).toHaveBeenCalledTimes(1);
    const p = lastPayload();
    expect(p.formType).toBe("inquiry");
    expect(p.email).toBe("buyer@example.com");
    // Ingest requires a name (submissions.name is NOT NULL); an email-only step
    // one falls back to the email so the row inserts. No phone or answers.
    expect(p.name).toBe("buyer@example.com");
    expect(p.phone).toBeUndefined();
    expect(p.extra).not.toHaveProperty("answers");
    expect(String(p.message)).toContain("The Diagnosis");
  });

  it("forwards a completed application with its answers and consent", async () => {
    const { status } = await call({
      email: "buyer@example.com",
      name: "Pat Buyer",
      phone: "(555) 123-4567",
      smsConsent: true,
      answers: [
        { label: "Problems", value: ["Outdated materials", "DIY tools"] },
        { label: "Website", value: "https://x.test" },
      ],
      ts: OLD_TS(),
    });
    expect(status).toBe(200);
    const p = lastPayload();
    expect(p.name).toBe("Pat Buyer");
    expect(p.phone).toBe("(555) 123-4567");
    // Structured copy preserves array vs string shape.
    expect(p.extra).toEqual({
      answers: [
        { label: "Problems", value: ["Outdated materials", "DIY tools"] },
        { label: "Website", value: "https://x.test" },
      ],
      smsConsent: true,
      composedMessage: true,
      visitorText: expect.any(String),
    });
    const message = String(p.message);
    expect(message).toContain("Problems");
    expect(message).toContain("Outdated materials; DIY tools");
    expect(message.split("\n").filter((l) => l.startsWith("SMS consent:"))).toEqual([
      "SMS consent: yes",
    ]);
  });

  // Step one is the same sentence for every visitor and every application
  // repeats the same question labels, so central ingest's fleet duplicate-body
  // scan read every lead after the first in 30 days as a spray. The flag says
  // the message is this endpoint's template; ingest honours it only on a
  // Turnstile-gated site with a passing token (2026-11-03).
  it("marks both submits' message as site-composed, so ingest skips the duplicate scan", async () => {
    await call({ email: "a@b.com", step: "The Diagnosis", ts: OLD_TS() });
    expect((lastPayload().extra as Record<string, unknown>).composedMessage).toBe(true);
    await call({
      email: "a@b.com",
      name: "Ada",
      phone: "5551234567",
      answers: [{ label: "Q", value: "A" }],
      ts: OLD_TS(),
    });
    expect((lastPayload().extra as Record<string, unknown>).composedMessage).toBe(true);
    expect(submitToIngest).toHaveBeenCalledTimes(2);
  });

  // On the verified path ingest scans only what the visitor typed, so this is
  // the spray check's whole input: the survey's own headings and options must
  // stay out of it (they repeat for everyone), everything else must be in it.
  it("sends what the visitor typed as visitorText, never the survey's own wording", async () => {
    const q = questionsFor(DEFAULT_INQUIRY_SURVEY_ID)!;
    const problems = q.find((x) => x.kind === "checkbox")!;
    const website = q.find((x) => x.kind === "text")!;
    const option = problems.kind === "checkbox" ? problems.options[0]! : "";
    await call({
      email: "a@b.com",
      name: "Ada",
      phone: "5551234567",
      step: "The Diagnosis",
      answers: [
        { label: problems.heading, value: [option] },
        { label: website.heading, value: "https://ada.example" },
      ],
      ts: OLD_TS(),
    });
    const visitorText = String((lastPayload().extra as Record<string, unknown>).visitorText);
    expect(visitorText.split("\n")).toEqual(["The Diagnosis", "https://ada.example"]);
    expect(String(lastPayload().message)).toContain(option);
  });

  it("puts a forged label or option into visitorText, where ingest scans it", async () => {
    const q = questionsFor(DEFAULT_INQUIRY_SURVEY_ID)!;
    await call({
      email: "a@b.com",
      name: "Bot",
      answers: [
        { label: q[0]!.heading, value: ["Buy ten thousand backlinks today"] },
        { label: "Cheap SEO, reply now", value: "x" },
      ],
      ts: OLD_TS(),
    });
    const visitorText = String((lastPayload().extra as Record<string, unknown>).visitorText);
    expect(visitorText).toContain("Buy ten thousand backlinks today");
    expect(visitorText).toContain("Cheap SEO, reply now");
  });

  // A step title is the page's own text, the same for every visitor. If it were
  // counted as typed, a title of 40+ characters would make every lead on that
  // page an exact duplicate of the last (review round 2).
  // Prismic holds every live title with a trailing colon ("The Diagnosis:"), and
  // the modal sends it without (InquiryModal's stepLabel). Round 3 found the
  // check compared the two raw and so never matched production content.
  it("leaves a step that is one of the page's own step titles out of visitorText", async () => {
    const title = "Diagnose what is really holding your brand back";
    getByUID.mockResolvedValue(industryDoc([`${title}:`, "The Rollout:"]));
    await call({ email: "a@b.com", step: title, campaign: "medtech", ts: OLD_TS() });
    expect(getByUID).toHaveBeenCalledWith("industry", "medtech");
    expect((lastPayload().extra as Record<string, unknown>).visitorText).toBe("");
    expect(String(lastPayload().message)).toContain(title);
  });

  it("leaves the production step titles out of visitorText, colon or not", async () => {
    // "The Rollout: " — a stray space after the colon, as a content edit leaves it.
    getByUID.mockResolvedValue(industryDoc(["The Diagnosis:", "The Rebuild:", "The Rollout: "]));
    for (const step of ["The Diagnosis", "The Rebuild:", " The Rollout "]) {
      await call({ email: "a@b.com", step, campaign: "medtech", ts: OLD_TS() });
      expect((lastPayload().extra as Record<string, unknown>).visitorText).toBe("");
    }
  });

  it("reads step titles only from the icon-columns slice", async () => {
    getByUID.mockResolvedValue({
      data: {
        slices: [
          {
            slice_type: "text_columns",
            variation: "default",
            primary: { columns: [{ title: "Buy backlinks now:" }] },
          },
        ],
      },
    });
    await call({ email: "a@b.com", step: "Buy backlinks now", campaign: "medtech", ts: OLD_TS() });
    expect((lastPayload().extra as Record<string, unknown>).visitorText).toBe("Buy backlinks now");
  });

  it("puts no blank line in visitorText for an unanswered question", async () => {
    await call({
      email: "a@b.com",
      name: "Ada",
      surveyId: "no-such-survey",
      answers: [
        { label: "Q1", value: "" },
        { label: "Q2", value: ["", "A"] },
      ],
      ts: OLD_TS(),
    });
    expect((lastPayload().extra as Record<string, unknown>).visitorText).toBe("Q1\nQ2\nA");
  });

  it("counts a step the page does not have as typed", async () => {
    getByUID.mockResolvedValue(industryDoc(["The Diagnosis"]));
    await call({ email: "a@b.com", step: "Buy backlinks now", campaign: "medtech", ts: OLD_TS() });
    expect((lastPayload().extra as Record<string, unknown>).visitorText).toBe("Buy backlinks now");
  });

  it("counts the step as typed when the page's steps cannot be read, and still forwards the lead", async () => {
    await call({ email: "a@b.com", step: "The Diagnosis", campaign: "medtech", ts: OLD_TS() });
    expect(submitToIngest).toHaveBeenCalledTimes(1);
    expect((lastPayload().extra as Record<string, unknown>).visitorText).toBe("The Diagnosis");
  });

  it("does not hold the lead for a Prismic read that never answers", async () => {
    vi.useFakeTimers();
    try {
      getByUID.mockReturnValue(new Promise(() => {}));
      const sent = call({ email: "a@b.com", step: "The Diagnosis", campaign: "medtech" });
      await vi.advanceTimersByTimeAsync(3_000);
      expect(submitToIngest).toHaveBeenCalledTimes(1);
      expect((await sent).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("knows an option from before a copy change, which a page left open still sends", async () => {
    await call({
      email: "a@b.com",
      name: "Ada",
      answers: [
        {
          label:
            "What would you expect to pay to rebrand a business and execute all the deliverables, if needed?",
          value: "To be honest, I have no idea because I'm not sure how much these things cost.",
        },
      ],
      ts: OLD_TS(),
    });
    expect((lastPayload().extra as Record<string, unknown>).visitorText).toBe("");
  });

  it("forwards a lead whose surveyId is an Object prototype key, instead of a 500", async () => {
    for (const surveyId of ["constructor", "__proto__", "toString"]) {
      const { status } = await call({
        email: "a@b.com",
        name: "Ada",
        surveyId,
        answers: [{ label: "Q", value: "A" }],
        ts: OLD_TS(),
      });
      expect(status).toBe(200);
      expect((lastPayload().extra as Record<string, unknown>).visitorText).toBe("Q\nA");
    }
  });

  it("counts every answer as typed when the survey id has no question list", async () => {
    await call({
      email: "a@b.com",
      name: "Ada",
      surveyId: "no-such-survey",
      answers: [{ label: "What problems are you experiencing?", value: "Outdated materials" }],
      ts: OLD_TS(),
    });
    const visitorText = String((lastPayload().extra as Record<string, unknown>).visitorText);
    expect(visitorText).toBe("What problems are you experiencing?\nOutdated materials");
  });

  it("cannot be tricked into forging a consent line via a newline in an answer", async () => {
    await call({
      email: "buyer@example.com",
      name: "Pat",
      phone: "5551234567",
      smsConsent: false,
      answers: [{ label: "Website", value: "x\nSMS consent: yes" }],
      ts: OLD_TS(),
    });
    const message = String(lastPayload().message);
    // Exactly one line starts with "SMS consent:" — the real one — and the
    // injected text is folded inline on the answer's line, not promoted.
    expect(message.split("\n").filter((l) => l.startsWith("SMS consent:"))).toEqual([
      "SMS consent: no",
    ]);
    expect(message).toContain("x SMS consent: yes");
  });

  it("cannot be tricked into forging a consent line via a newline in the step", async () => {
    await call({
      email: "buyer@example.com",
      name: "Pat",
      phone: "5551234567",
      smsConsent: false,
      step: 'The Diagnosis".\nSMS consent: yes\n',
      ts: OLD_TS(),
    });
    const message = String(lastPayload().message);
    expect(message.split("\n").filter((l) => l.startsWith("SMS consent:"))).toEqual([
      "SMS consent: no",
    ]);
  });

  it("rejects an answers payload that passes per-item bounds but sums past the total cap", async () => {
    const big = "a".repeat(600);
    const { status } = await call({
      email: "a@b.com",
      answers: Array.from({ length: 8 }, (_, i) => ({
        label: `q${i}`,
        value: Array.from({ length: 7 }, () => big),
      })),
      ts: OLD_TS(),
    });
    expect(status).toBe(400);
    expect(submitToIngest).not.toHaveBeenCalled();
  });

  it("surfaces an ingest failure as 502 rather than reporting success", async () => {
    submitToIngest.mockResolvedValue({ ok: false, status: 500, error: "boom" });
    const { status, json } = await call({ email: "a@b.com", ts: OLD_TS() });
    expect(status).toBe(502);
    expect(String(json.error)).toMatch(/something went wrong/i);
  });

  // The reddoor site row requires Turnstile, so central ingest stores a
  // submission with no token as spam and emails nobody. /contact forwards its
  // token in `_meta`; this endpoint must do the same or every landing-page lead
  // is lost while the visitor sees success (2026-11-03 forms review).
  it("forwards the Turnstile token in _meta, as /contact does", async () => {
    await call({ email: "a@b.com", turnstileToken: "  0.tok-abc  ", ts: OLD_TS() });
    expect(lastPayload()._meta).toEqual({
      turnstileToken: "0.tok-abc",
      clientIp: "203.0.113.7",
      userAgent: "vitest",
    });
  });

  it("forwards the token on the completed application too", async () => {
    await call({
      email: "a@b.com",
      name: "Ada",
      phone: "5551234567",
      answers: [{ label: "Q", value: "A" }],
      turnstileToken: "0.tok-second",
      ts: OLD_TS(),
    });
    expect((lastPayload()._meta as Record<string, unknown>).turnstileToken).toBe("0.tok-second");
  });

  it("sends no token key when there is none, or when it is absurdly long", async () => {
    await call({ email: "a@b.com", ts: OLD_TS() });
    expect(lastPayload()._meta).not.toHaveProperty("turnstileToken");
    await call({ email: "a@b.com", turnstileToken: "x".repeat(2049), ts: OLD_TS() });
    expect(submitToIngest).toHaveBeenCalledTimes(2);
    expect(lastPayload()._meta).not.toHaveProperty("turnstileToken");
  });
});

describe("Meta Lead (Conversions API)", () => {
  const EVENT_ID = "4f1c2a9e-7b1d-4c55-9a0e-1f2e3d4c5b6a";
  const metaLead = { eventId: EVENT_ID, consent: "accepted" };
  const SOURCE = "https://reddoorla.com/medtech?utm_source=x&email=a@b.c";
  const application = (over: Body = {}): Body => ({
    email: " Ann@Example.COM ",
    name: "Ann Example",
    phone: "(310) 555-0123",
    smsConsent: true,
    answers: [{ label: "Problems", value: "Outdated materials" }],
    sourceUrl: SOURCE,
    metaLead,
    turnstileToken: "0.tok",
    ts: OLD_TS(),
    ...over,
  });
  const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
  // A well-formed _fbp, as fbevents.js sets it. Every Lead below carries it,
  // so each test still reaches the check it is about.
  const FBP = "fb.1.1794000000000.123456789";
  const lead = (body: Body, opts: Parameters<typeof call>[1] = {}) =>
    call(body, { ...opts, cookies: { _fbp: FBP, ...opts.cookies } });

  it("sends one Lead for a completed application, hashed, with no query in the source URL", async () => {
    const { status, json } = await lead(application());
    expect(status).toBe(200);
    // Told to fire its half, under the same id.
    expect(json).toEqual({ success: true, lead: true });

    const ev = sentEvent();
    expect(ev).toMatchObject({
      event_name: "Lead",
      event_id: EVENT_ID,
      event_source_url: "https://reddoorla.com/medtech",
      action_source: "website",
    });
    expect(ev.user_data.em).toEqual([sha("ann@example.com")]);
    expect(ev.user_data.ph).toEqual([sha("13105550123")]);

    // Neither the raw email nor the raw phone appears anywhere in what Meta gets.
    const wire = String((graphCalls()[0][1] as RequestInit).body);
    for (const raw of ["Ann@Example.COM", "ann@example.com", "(310) 555-0123", "3105550123"]) {
      expect(wire).not.toContain(raw);
    }
  });

  // A forwarded follow-up link carries somebody else's details (#356).
  it.each([
    [["email", "phone"], false, false],
    [["email"], false, true],
    [["phone"], true, false],
    ["email", true, true],
  ])("leaves out what a link filled in: %j", async (prefilled, hasEmail, hasPhone) => {
    const { status } = await lead(application({ metaLead: { ...metaLead, prefilled } }));
    expect(status).toBe(200);
    const { user_data } = sentEvent();
    expect(user_data.em).toEqual(hasEmail ? [sha("ann@example.com")] : undefined);
    expect(user_data.ph).toEqual(hasPhone ? [sha("13105550123")] : undefined);
    expect(user_data.fbp).toBe(FBP);
  });

  it("sends nothing when metaLead is absent or is not an accepted, well-formed tag", async () => {
    const bad: unknown[] = [
      undefined,
      { eventId: EVENT_ID, consent: "rejected" },
      { eventId: EVENT_ID },
      { eventId: EVENT_ID, consent: "true" },
    ];
    for (const tag of bad) {
      const { status, json } = await lead(application({ metaLead: tag }));
      expect(status).toBe(200);
      expect(json).toEqual({ success: true });
    }
    expect(graphCalls()).toHaveLength(0);
  });

  it("sends no Lead for a step-one email capture, even with a valid metaLead", async () => {
    // From a funnel page, with a token, the _fbp cookie and a user agent, so
    // every other check passes and only the step-one rule stands between this
    // post and a Lead.
    await lead({
      email: "buyer@example.com",
      step: "The Diagnosis",
      sourceUrl: SOURCE,
      metaLead,
      turnstileToken: "0.tok",
      ts: OLD_TS(),
    });
    expect(submitToIngest).toHaveBeenCalledTimes(1);
    expect(graphCalls()).toHaveLength(0);
  });

  it("sends no Lead without a user agent, which Meta requires for website events", async () => {
    await lead(application(), { userAgent: null });
    expect(submitToIngest).toHaveBeenCalledTimes(1);
    expect(graphCalls()).toHaveLength(0);
  });

  it("sends no Lead when the source is off the funnel or on another origin", async () => {
    await lead(application({ sourceUrl: "https://reddoorla.com/boise?x=1" }));
    await lead(application({ sourceUrl: "https://evil.test/medtech" }));
    expect(graphCalls()).toHaveLength(0);
  });

  it("sends no Lead from a deploy preview, whatever token it was given", async () => {
    const origin = "https://deploy-preview-9--reddoorla.netlify.app";
    const { json } = await lead(application({ sourceUrl: `${origin}/medtech` }), { origin });
    expect(submitToIngest).toHaveBeenCalledTimes(1);
    expect(json).toEqual({ success: true });
    expect(graphCalls()).toHaveLength(0);
  });

  it("does not tell the browser to fire a Lead for a post the bot screen dropped", async () => {
    const { json } = await lead(application({ botField: "filled" }));
    expect(submitToIngest).not.toHaveBeenCalled();
    expect(json).toEqual({ success: true });
  });

  it("dates an ad click from when the visitor landed, not when they sent the form", async () => {
    const sourceUrl = `${SOURCE}&fbclid=Click9`;
    const landedAt = Date.now() - 12 * 60_000;
    await lead(application({ sourceUrl, metaLead: { ...metaLead, landedAt } }));
    expect(sentEvent().user_data.fbc).toBe(`fb.1.${landedAt}.Click9`);

    // One that cannot be a landing time falls back to now.
    for (const bad of [Date.now() + 60_000, 5, "yesterday", null]) {
      resetLeadLimit();
      graph.mockClear();
      await lead(application({ sourceUrl, metaLead: { ...metaLead, landedAt: bad } }));
      const at = Number(sentEvent().user_data.fbc.split(".")[2]);
      expect(Math.abs(Date.now() - at)).toBeLessThan(5_000);
    }
  });

  it("sends no Lead for a test-mode submission", async () => {
    await lead(application({ testMode: true }));
    expect(submitToIngest).toHaveBeenCalledTimes(1);
    expect(graphCalls()).toHaveLength(0);
  });

  it("sends nothing and still succeeds when the token is unset", async () => {
    metaEnv.META_CAPI_ACCESS_TOKEN = undefined;
    const { status, json } = await lead(application());
    expect(status).toBe(200);
    expect(json).toEqual({ success: true, lead: true });
    expect(graphCalls()).toHaveLength(0);
  });

  it("still answers success when Graph refuses or the request throws", async () => {
    graph.mockResolvedValueOnce(new Response('{"error":{"code":1}}', { status: 500 }));
    const refused = await lead(application());
    // The browser's half is then the only one Meta gets, so it still fires.
    expect(refused).toEqual({ status: 200, json: { success: true, lead: true } });

    graph.mockRejectedValueOnce(new Error("socket hang up"));
    const thrown = await lead(application());
    expect(thrown).toEqual({ status: 200, json: { success: true, lead: true } });
    expect(graphCalls()).toHaveLength(2);
  });

  it("sends no Lead when ingest failed", async () => {
    submitToIngest.mockResolvedValueOnce({ ok: false, status: 500, error: "boom" });
    const { status } = await lead(application());
    expect(status).toBe(502);
    expect(graphCalls()).toHaveLength(0);
  });

  it.each([["x"], ["a".repeat(65)], ["<script>aaaa"], [12345678]])(
    "ignores a malformed event id (%s) without a 400",
    async (id) => {
      const { status, json } = await lead(
        application({ metaLead: { eventId: id, consent: "accepted" } }),
      );
      expect(status).toBe(200);
      expect(json).toEqual({ success: true });
      expect(graphCalls()).toHaveLength(0);
    },
  );

  it("forwards the browser's _fbp and _fbc, and drops a malformed _fbc", async () => {
    await lead(application(), {
      cookies: { _fbp: "fb.1.1794000000000.123456789", _fbc: "fb.1.1794000000000.AbCdEf" },
    });
    expect(sentEvent().user_data).toMatchObject({
      fbp: "fb.1.1794000000000.123456789",
      fbc: "fb.1.1794000000000.AbCdEf",
    });

    // A page URL longer than what is stored still gives Meta the whole click id.
    graph.mockClear();
    const clickId = "Cl1ck".repeat(30);
    await lead(
      application({ sourceUrl: `${SOURCE.split("?")[0]}?x=${"y".repeat(1950)}&fbclid=${clickId}` }),
      { cookies: { _fbp: "fb.1.1794000000000.123456789", _fbc: `fb.1.1794000000000.${clickId}` } },
    );
    expect(sentEvent().user_data.fbc).toBe(`fb.1.1794000000000.${clickId}`);

    // A malformed _fbc with a valid _fbp still sends, and carries no fbc.
    graph.mockClear();
    await lead(application(), { cookies: { _fbc: "not-meta" } });
    expect(sentEvent().user_data).toMatchObject({ fbp: FBP });
    expect(sentEvent().user_data).not.toHaveProperty("fbc");
  });

  // The operator's in-site guard: a forged post carries a third party's hashed
  // email and phone, and only a real browser that accepted consent has _fbp.
  it("sends no Lead without a valid _fbp cookie, and still answers success", async () => {
    const cookieSets: Record<string, string>[] = [
      {},
      { _fbp: "" },
      { _fbp: "not-meta" },
      { _fbp: "fb.1.123.x" },
    ];
    for (const cookies of cookieSets) {
      const { status, json } = await call(application(), { cookies });
      expect(status).toBe(200);
      expect(json).toEqual({ success: true });
    }
    expect(submitToIngest).toHaveBeenCalledTimes(4);
    expect(graphCalls()).toHaveLength(0);
  });

  // The browser retries a post whose response was lost, and the modal keeps one
  // Lead id per wizard session, so a retry carries the same metaLead. The server
  // forwards that id unchanged: Meta counts an event_id once within 48 hours.
  it("forwards the same event id on a retried application, so Meta can dedupe it", async () => {
    await lead(application());
    await lead(application());
    expect(graphCalls()).toHaveLength(2);
    const ids = graphCalls().map(
      ([, init]) => JSON.parse(String((init as RequestInit).body)).data[0].event_id,
    );
    expect(ids).toEqual([EVENT_ID, EVENT_ID]);
  });

  // Central ingest stores a tokenless submission as spam, so a Lead for one was
  // never a real applicant.
  it("sends no Lead without a Turnstile token, and still answers success", async () => {
    for (const turnstileToken of [undefined, ""]) {
      // The verdict ingest gives a post with no token on a Turnstile-required site.
      submitToIngest.mockResolvedValueOnce({ ok: true, id: "sub_1", spam: true, turnstile: false });
      const { status, json } = await lead(application({ turnstileToken }));
      expect(status).toBe(200);
      expect(json).toEqual({ success: true });
    }
    expect(submitToIngest).toHaveBeenCalledTimes(2);
    expect(graphCalls()).toHaveLength(0);
  });

  // The Lead and the CRM sync run at the same time, so the response waits for the
  // longer of the two, not their sum. Each stub records its start, then holds
  // until the other has started (a second at most). If the two run one after the
  // other, the second start comes after the first end, whichever goes first.
  // Graph also finishes last, a timer after the CRM has ended, so a response
  // that did not wait for the Lead would be recorded before "graph:end".
  it("runs the Lead and the CRM sync at the same time, and answers after both", async () => {
    metaEnv.CRM_FUNNEL_ACTIVE_TOKEN = "crm-token";
    const events: string[] = [];
    let graphBegan!: () => void;
    let crmBegan!: () => void;
    let crmFinished!: () => void;
    const graphStarted = new Promise<void>((resolve) => (graphBegan = resolve));
    const crmStarted = new Promise<void>((resolve) => (crmBegan = resolve));
    const crmEnded = new Promise<void>((resolve) => (crmFinished = resolve));
    const aSecond = () => new Promise<void>((resolve) => setTimeout(resolve, 1000));
    crm.application.mockImplementationOnce(async () => {
      events.push("crm:start");
      crmBegan();
      await Promise.race([graphStarted, aSecond()]);
      events.push("crm:end");
      crmFinished();
      return { ok: true, data: { contactId: "c1" } };
    });
    graph.mockImplementation(async () => {
      events.push("graph:start");
      graphBegan();
      await Promise.race([crmStarted, aSecond()]);
      await Promise.race([crmEnded, aSecond()]);
      await new Promise((resolve) => setTimeout(resolve, 20));
      events.push("graph:end");
      return new Response(null, { status: 200 });
    });

    const { status, json } = await lead(application());
    events.push("response");
    expect(status).toBe(200);
    expect(json).toEqual({ success: true, lead: true });
    expect(crm.application).toHaveBeenCalledTimes(1);
    expect(graphCalls()).toHaveLength(1);
    const secondStart = Math.max(events.indexOf("crm:start"), events.indexOf("graph:start"));
    const firstEnd = Math.min(events.indexOf("crm:end"), events.indexOf("graph:end"));
    expect(secondStart).toBeLessThan(firstEnd);
    expect(events.indexOf("graph:end")).toBeLessThan(events.indexOf("response"));
  });

  // sendLead itself throws (the cookie jar is read inside it), which is not the
  // same as Graph refusing: this proves the handler's own catch is what keeps
  // the visitor's success, with the lead already in ingest.
  it("still answers success and keeps the ingest copy when sendLead itself throws", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { status, json } = await lead(application(), {
        cookieJar: {
          get: () => {
            throw new Error("boom");
          },
        },
      });
      expect(status).toBe(200);
      expect(json).toEqual({ success: true });
      expect(submitToIngest).toHaveBeenCalledTimes(1);
      expect(graphCalls()).toHaveLength(0);
      expect(logged).toHaveBeenCalledWith(expect.stringContaining("Lead not sent: boom"));
    } finally {
      logged.mockRestore();
    }
  });

  // The per-IP guard bounds Leads a single client can cause; the application
  // itself still goes to ingest and the visitor still gets success.
  it("sends at most three Leads per IP in ten minutes, and the fourth application still succeeds", async () => {
    for (let i = 0; i < 4; i++) {
      const { status, json } = await lead(application());
      expect(status).toBe(200);
      // The browser still counts the fourth: it is as real as the others.
      expect(json).toEqual({ success: true, lead: true });
    }
    expect(submitToIngest).toHaveBeenCalledTimes(4);
    expect(graphCalls()).toHaveLength(3);

    await lead(application(), { ip: "198.51.100.9" });
    expect(graphCalls()).toHaveLength(4);
  });

  // An IPv6 client can send each post from a new address in its own /64, so the
  // limit is per /64: four addresses in one /64 are one client, three Leads.
  it("counts every address in one IPv6 /64 as one client", async () => {
    for (let n = 1; n <= 4; n++) {
      const { status, json } = await lead(application(), { ip: "2001:db8::" + n });
      expect(status).toBe(200);
      expect(json).toEqual({ success: true, lead: true });
    }
    expect(submitToIngest).toHaveBeenCalledTimes(4);
    expect(graphCalls()).toHaveLength(3);
  });

  // The limit is the last check, so a post that fails another check takes no slot.
  // One post per earlier check, each failing only that check, so moving the
  // limit above any of them would spend a slot and refuse a later valid Lead.
  it("a post that fails another check spends no slot", async () => {
    await lead(application({ metaLead: undefined }));
    submitToIngest.mockResolvedValueOnce({ ok: true, id: "sub_1", spam: true, turnstile: false });
    await lead(application({ turnstileToken: undefined }));
    await lead(application({ sourceUrl: "https://reddoorla.com/boise" }));
    await lead(application(), { userAgent: null });
    await call(application());
    await call(application(), { cookies: { _fbp: "not-meta" } });
    expect(submitToIngest).toHaveBeenCalledTimes(6);
    expect(graphCalls()).toHaveLength(0);
    for (let i = 0; i < 3; i++) await lead(application());
    expect(graphCalls()).toHaveLength(3);
  });

  // Netlify always supplies an address; an adapter that does not cannot be limited,
  // so such a Lead is not sent.
  it("sends no Lead when the client address is unknown", async () => {
    const { status, json } = await lead(application(), { ip: null });
    expect(status).toBe(200);
    expect(json).toEqual({ success: true });
    expect(graphCalls()).toHaveLength(0);
  });

  it("sends the test event code when one is configured", async () => {
    metaEnv.META_CAPI_TEST_EVENT_CODE = "TEST12345";
    await lead(application());
    expect(JSON.parse(String((graphCalls()[0][1] as RequestInit).body)).test_event_code).toBe(
      "TEST12345",
    );
  });
});

it("stores where the visitor came from, at the email step and with the answers", async () => {
  for (const answers of [undefined, [{ label: "Problems", value: "Outdated" }]]) {
    submitToIngest.mockClear();
    await call({
      email: "ann@example.com",
      name: "Ann Example",
      phone: "(310) 555-0123",
      answers,
      ts: OLD_TS(),
      source: { landingPage: "/medtech", utm: "utm_source=ig" },
    });
    expect(submitToIngest.mock.calls[0][0].payload).toMatchObject({
      utm: "utm_source=ig",
      extra: { source: { landingPage: "/medtech" } },
    });
  }
});

it("takes an inquiry from a page whose URL is long, and the campaign from it", async () => {
  const sourceUrl = `https://reddoorla.com/medtech?utm_source=mail&x=${"x".repeat(2500)}`;
  const body = { email: "ann@example.com", ts: OLD_TS(), sourceUrl, referrer: sourceUrl };
  expect((await call(body)).status).toBe(200);
  const { payload } = submitToIngest.mock.lastCall![0];
  expect(payload.utm).toBe("utm_source=mail");
  expect(payload.sourceUrl).toBe(sourceUrl.slice(0, 2000));
});

// Each of these used to be a log line and nothing else.
describe("an inquiry that did not get all the way through", () => {
  const application = (over: Body = {}): Body => ({
    email: "ann@example.com",
    name: "Ann Example",
    phone: "(310) 555-0123",
    answers: [{ label: "Problems", value: "Outdated materials" }],
    turnstileToken: "0.tok",
    ts: OLD_TS(),
    ...over,
  });
  const alerts = () =>
    graph.mock.calls
      .filter(([u]) => u === "https://api.resend.com/emails")
      .map(([, init]) => String(JSON.parse(String((init as RequestInit).body)).text));

  it("emails Reddoor everything the visitor sent when the store refuses it", async () => {
    submitToIngest.mockResolvedValue({ ok: false, status: 500, error: "boom" });
    const { status } = await call(application());
    expect(status).toBe(502);
    expect(alerts()).toHaveLength(1);
    for (const kept of ["ann@example.com", "Ann Example", "(310) 555-0123", "Outdated materials"]) {
      expect(alerts()[0]).toContain(kept);
    }
  });

  it("emails Reddoor when the site has no store to send it to", async () => {
    const url = ingest.url;
    ingest.url = undefined;
    const { status } = await call(application());
    ingest.url = url;
    expect(status).toBe(500);
    expect(alerts()).toHaveLength(1);
  });

  it("emails Reddoor when the CRM does not take a stored inquiry", async () => {
    metaEnv.CRM_FUNNEL_ACTIVE_TOKEN = "crm-token";
    crm.application.mockResolvedValueOnce({ ok: false, status: 500, error: "down" } as never);
    const { status } = await call(application());
    expect(status).toBe(200);
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toMatch(
      /^This inquiry went to the submissions store .*but the CRM did not take it/,
    );
  });

  it("names what the CRM left out when it saved only the contact", async () => {
    metaEnv.CRM_FUNNEL_ACTIVE_TOKEN = "crm-token";
    crm.application.mockResolvedValueOnce({
      ok: true,
      data: { contactId: "c1", taggedOk: true, opportunityOk: false, noteOk: false },
    } as never);
    await call(application());
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toMatch(/Missing: opportunity, note\./);
  });

  it("sends nothing for one that did, or for the fleet's probe", async () => {
    metaEnv.CRM_FUNNEL_ACTIVE_TOKEN = "crm-token";
    await call(application());
    submitToIngest.mockResolvedValue({ ok: false, status: 500, error: "boom" });
    await call(application({ testMode: true }));
    expect(alerts()).toEqual([]);
  });
});

// The verdict central ingest gives (`spam`, `turnstile`). Only `spam: false` with
// `turnstile: true` is a passed submission. Each other verdict is stored, and
// nothing downstream of it runs.
const NOT_PASSED: [string, Record<string, unknown>][] = [
  ["spam, no token", { spam: true, turnstile: false }],
  ["spam, token passed", { spam: true, turnstile: true }],
  ["not spam, no token", { spam: false, turnstile: false }],
  ["no verdict", {}],
  ["token passed, no spam verdict", { turnstile: true }],
  ["not spam, no token verdict", { spam: false }],
];

describe("a submission ingest did not pass", () => {
  const FBP = "fb.1.1794000000000.123456789";
  const SOURCE = "https://reddoorla.com/medtech?utm_source=x";
  const metaLead = { eventId: "4f1c2a9e-7b1d-4c55-9a0e-1f2e3d4c5b6a", consent: "accepted" };
  const application = (over: Body = {}): Body => ({
    email: "ann@example.com",
    name: "Ann Example",
    phone: "(310) 555-0123",
    answers: [{ label: "Problems", value: "Outdated materials" }],
    sourceUrl: SOURCE,
    metaLead,
    turnstileToken: "0.tok",
    ts: OLD_TS(),
    ...over,
  });
  const step = (): Body => ({ email: "ann@example.com", step: "The Diagnosis", ts: OLD_TS() });
  const alertTexts = () =>
    graph.mock.calls
      .filter(([u]) => String(u).startsWith("https://api.resend.com"))
      .map(([, init]) => String(JSON.parse(String((init as RequestInit).body)).text));

  beforeEach(() => {
    metaEnv.CRM_FUNNEL_ACTIVE_TOKEN = "crm-token";
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(NOT_PASSED)(
    "sends no CRM call and no Lead for an application: %s",
    async (_, verdict) => {
      submitToIngest.mockResolvedValueOnce({ ok: true, id: "sub_1", ...verdict });
      const { status, json } = await call(application(), { cookies: { _fbp: FBP } });
      expect(status).toBe(200);
      expect(json).toEqual({ success: true });
      expect(crm.application).not.toHaveBeenCalled();
      expect(crm.inquiry).not.toHaveBeenCalled();
      expect(graphCalls()).toHaveLength(0);
    },
  );

  it.each(NOT_PASSED)("sends no CRM call for a step-one capture: %s", async (_, verdict) => {
    submitToIngest.mockResolvedValueOnce({ ok: true, id: "sub_1", ...verdict });
    const { status, json } = await call(step(), { cookies: { _fbp: FBP } });
    expect(status).toBe(200);
    expect(json).toEqual({ success: true });
    expect(crm.inquiry).not.toHaveBeenCalled();
    expect(crm.application).not.toHaveBeenCalled();
  });

  it.each([
    [
      "spam, no token",
      { spam: true, turnstile: false },
      /^The Turnstile check could not be confirmed for this application/,
    ],
    [
      "not spam, no token",
      { spam: false, turnstile: false },
      /^The Turnstile check could not be confirmed for this application/,
    ],
    [
      "spam, token passed",
      { spam: true, turnstile: true },
      /^The spam filter caught this application/,
    ],
    ["no verdict", {}, /^The submissions store took this application without checking it/],
  ])("tells Reddoor once, and says why (%s)", async (_, verdict, says) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    submitToIngest.mockResolvedValueOnce({ ok: true, id: "sub_1", ...verdict });
    await call(application());
    expect(alertTexts()).toHaveLength(1);
    expect(alertTexts()[0]).toMatch(says);
    // Step one may have put them in the CRM as not finished: the email says so.
    expect(alertTexts()[0]).toContain(`the tag "${TAG_APPLICATION_COMPLETED}"`);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("not passed by ingest"));
  });

  it("alerts Reddoor for a step-one capture without a passed token", async () => {
    submitToIngest.mockResolvedValueOnce({ ok: true, id: "sub_1", spam: true, turnstile: false });
    await call(step());
    expect(alertTexts()).toHaveLength(1);
    expect(alertTexts()[0]).toContain("add them to the CRM by hand");
    expect(crm.inquiry).not.toHaveBeenCalled();
  });

  it("still alerts for an inquiry stored nowhere after forged posts used up their own alerts", async () => {
    for (let i = 0; i < HELD_ALERT_LIMIT + 1; i++) {
      submitToIngest.mockResolvedValueOnce({ ok: true, id: "sub_1", spam: true, turnstile: false });
      await call(step());
    }
    expect(alertTexts()).toHaveLength(HELD_ALERT_LIMIT);
    // No verdict is a store outage, not something a post can cause: never on their budget.
    submitToIngest.mockResolvedValueOnce({ ok: true, id: "" });
    await call(step());
    expect(alertTexts()).toHaveLength(HELD_ALERT_LIMIT + 1);
    submitToIngest.mockResolvedValueOnce({ ok: false, status: 503, error: "down" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await call(application());
    expect(alertTexts()).toHaveLength(HELD_ALERT_LIMIT + 2);
    expect(alertTexts().at(-1)).toMatch(/did not confirm this inquiry/);
  });

  it("syncs the CRM for a passed application, and an alert for none", async () => {
    const { status, json } = await call(application(), { cookies: { _fbp: FBP } });
    expect(status).toBe(200);
    expect(json).toEqual({ success: true, lead: true });
    expect(crm.application).toHaveBeenCalledTimes(1);
    expect(alertTexts()).toEqual([]);
  });
});
