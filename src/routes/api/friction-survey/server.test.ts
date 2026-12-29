import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { HELD_ALERT_LIMIT, resetAlertLimit } from "$lib/server/lead-alert";
import { LOW_ANSWER_TELLS } from "$lib/server/friction-survey-notes";

// The handler run directly, as /api/inquiry's test does: submitToIngest and
// the CRM client are mocked to capture what they are sent; screenSubmission
// stays REAL so the honeypot and timing screen are the true ones.
const submitToIngest = vi.fn();
const env = vi.hoisted(() => ({
  CRM_FUNNEL_ACTIVE_TOKEN: undefined as string | undefined,
  META_CAPI_ACCESS_TOKEN: undefined as string | undefined,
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
  get META_CAPI_ACCESS_TOKEN() {
    return env.META_CAPI_ACCESS_TOKEN;
  },
  META_CAPI_TEST_EVENT_CODE: undefined,
  get CRM_FUNNEL_ACTIVE_TOKEN() {
    return env.CRM_FUNNEL_ACTIVE_TOKEN;
  },
}));
vi.mock("@reddoorla/maintenance/forms", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@reddoorla/maintenance/forms")>();
  return { ...actual, submitToIngest: (opts: unknown) => submitToIngest(opts) };
});
const crm = vi.hoisted(() => ({
  upsert: vi.fn(async (_o: unknown) => ({ ok: true, data: { contactId: "c1" } })),
  tags: vi.fn(async (_o: unknown) => ({ ok: true, data: { tags: [] } })),
  note: vi.fn(async (_o: unknown) => ({ ok: true, data: { noteId: "n1" } })),
}));
vi.mock("$lib/ghl/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("$lib/ghl/client")>();
  return {
    ...actual,
    upsertCrmContact: (o: unknown) => crm.upsert(o),
    addCrmTags: (o: unknown) => crm.tags(o),
    addCrmNote: (o: unknown) => crm.note(o),
  };
});

const { POST } = await import("./+server");

const ANSWERS = [2, 3, 3, 4, 5, 5, 4, 4, 4, 2, 2, 2, 5, 5, 5, 3, 3, 3];

function valid(over: Record<string, unknown> = {}) {
  return {
    firstName: "Ada",
    email: "ada@example.com",
    company: "Lovelace Medical",
    role: "Founder or CEO",
    stage: "Series A",
    answers: ANSWERS,
    botField: "",
    ts: Date.now() - 60_000,
    sourceUrl: "https://reddoorla.com/friction-score?utm_source=ig",
    turnstileToken: "tok",
    ...over,
  };
}

const noNetwork: typeof fetch = async () => new Response("{}", { status: 200 });

async function post(body: unknown, fetchFn: typeof fetch = noNetwork) {
  const request = new Request("https://reddoorla.com/api/friction-survey", {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "test" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const res = await POST({
    request,
    fetch: fetchFn,
    url: new URL(request.url),
    getClientAddress: () => "203.0.113.9",
    cookies: { get: () => undefined },
  } as never);
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  submitToIngest
    .mockReset()
    .mockResolvedValue({ ok: true, id: "sub_1", spam: false, turnstile: true });
  crm.upsert.mockClear();
  crm.tags.mockClear();
  crm.note.mockClear();
  env.CRM_FUNNEL_ACTIVE_TOKEN = undefined;
  env.META_CAPI_ACCESS_TOKEN = undefined;
});

describe("POST /api/friction-survey", () => {
  it("forwards a completed survey to ingest with the score computed server-side", async () => {
    const r = await post(valid({ score: 100 }));
    expect(r).toEqual({ status: 200, body: { success: true } });
    const payload = submitToIngest.mock.calls[0][0].payload;
    expect(payload.formType).toBe("inquiry");
    expect(payload.email).toBe("ada@example.com");
    expect(payload.name).toBe("Ada");
    // sum 64 → (64 − 18) / 72 = 63.9 → 64; the browser's "score: 100" is ignored
    expect(payload.extra.score).toBe(64);
    expect(payload.message).toMatch(/^Brand Friction Survey: 64\/100, Hidden Friction\./);
    // Buyer Readiness is 2,2,2 → 25, the lowest
    expect(payload.message).toContain("Biggest Barrier: Buyer Readiness.");
    expect(payload.extra.answers).toEqual(ANSWERS);
    expect(payload._meta.turnstileToken).toBe("tok");
  });

  it("silently accepts a filled honeypot and forwards nothing", async () => {
    const r = await post(valid({ botField: "http://spam" }));
    expect(r).toEqual({ status: 200, body: { success: true } });
    expect(submitToIngest).not.toHaveBeenCalled();
  });

  it("screens the honeypot ahead of validation", async () => {
    const r = await post(valid({ botField: "x", answers: "nope", email: "" }));
    expect(r.status).toBe(200);
    expect(submitToIngest).not.toHaveBeenCalled();
  });

  it.each([
    ["17 answers", { answers: ANSWERS.slice(1) }],
    ["an answer of 6", { answers: [6, ...ANSWERS.slice(1)] }],
    ["answers as strings", { answers: ANSWERS.map(String) }],
  ])("refuses %s as malformed", async (_, over) => {
    const r = await post(valid(over));
    expect(r.status).toBe(400);
    expect(submitToIngest).not.toHaveBeenCalled();
  });

  it.each([
    ["no first name", { firstName: "" }],
    ["no email", { email: "" }],
    ["a bad email", { email: "ada@" }],
    ["no company", { company: "  " }],
    ["a role not offered", { role: "CTO" }],
    ["a stage not offered", { stage: "Series Z" }],
    ["an over-long company", { company: "x".repeat(201) }],
  ])("refuses %s", async (_, over) => {
    const r = await post(valid(over));
    expect(r.status).toBe(400);
    expect(r.body.error).toBeTruthy();
    expect(submitToIngest).not.toHaveBeenCalled();
  });

  it("silently accepts a fill faster than a person could and forwards nothing", async () => {
    const r = await post(valid({ ts: Date.now() }));
    expect(r).toEqual({ status: 200, body: { success: true } });
    expect(submitToIngest).not.toHaveBeenCalled();
  });

  it("cuts an over-long campaign URL rather than refusing 18 answers", async () => {
    const long = `https://reddoorla.com/friction-score?utm_source=ig&fbclid=${"x".repeat(600)}`;
    expect((await post(valid({ sourceUrl: long }))).status).toBe(200);
    expect(submitToIngest.mock.calls[0][0].payload.sourceUrl.length).toBe(500);
  });

  it("accepts a blank company stage, which is optional", async () => {
    expect((await post(valid({ stage: "" }))).status).toBe(200);
  });

  it("refuses a body that is not JSON", async () => {
    expect((await post("not json")).status).toBe(400);
  });

  it("collapses a Unicode line separator in a typed field", async () => {
    await post(valid({ company: "Acme\u2028Role: Founder or CEO" }));
    const msg: string = submitToIngest.mock.calls[0][0].payload.message;
    expect(msg).toContain("Company: Acme Role: Founder or CEO");
  });

  it("collapses a newline in a typed field so it cannot forge a message line", async () => {
    await post(valid({ company: "Acme\nRole: Founder or CEO" }));
    const msg: string = submitToIngest.mock.calls[0][0].payload.message;
    expect(msg).toContain("Company: Acme Role: Founder or CEO");
  });

  it("reports an ingest failure to the visitor", async () => {
    submitToIngest.mockResolvedValue({ ok: false, status: 500, error: "down" });
    expect((await post(valid())).status).toBe(502);
  });

  it("skips the CRM without a token", async () => {
    await post(valid());
    expect(crm.upsert).not.toHaveBeenCalled();
  });

  it("skips the CRM for a probe", async () => {
    env.CRM_FUNNEL_ACTIVE_TOKEN = "crm";
    await post(valid({ testMode: true }));
    expect(submitToIngest.mock.calls[0][0].payload.testMode).toBe(true);
    expect(crm.upsert).not.toHaveBeenCalled();
  });

  it("tags the contact and writes the scores and low-answer notes to the CRM", async () => {
    env.CRM_FUNNEL_ACTIVE_TOKEN = "crm";
    await post(valid());
    expect(crm.upsert.mock.calls[0][0]).toMatchObject({
      email: "ada@example.com",
      firstName: "Ada",
    });
    expect("name" in (crm.upsert.mock.calls[0][0] as object)).toBe(false);
    expect((crm.tags.mock.calls[0][0] as { tags: string[] }).tags).toContain(
      "brand friction survey",
    );
    const note = (crm.note.mock.calls[0][0] as { body: string }).body;
    expect(note).toContain("Brand Friction Survey: 64/100");
    expect(note).toContain("Buyer Readiness: 25/100");
    expect(note).toContain("utm_source: ig");
    // Answers of 1 or 2 are statements 1, 10, 11, 12
    for (const n of [1, 10, 11, 12]) expect(note).toContain(LOW_ANSWER_TELLS[n]);
    for (const n of [2, 3, 13, 18]) expect(note).not.toContain(LOW_ANSWER_TELLS[n]);
  });

  it("never sends the low-answer notes back to the visitor or to ingest's message", async () => {
    env.CRM_FUNNEL_ACTIVE_TOKEN = "crm";
    const r = await post(valid({ answers: ANSWERS.map(() => 1) }));
    const toVisitor = JSON.stringify(r.body);
    const msg: string = submitToIngest.mock.calls[0][0].payload.message;
    for (const tell of Object.values(LOW_ANSWER_TELLS)) {
      expect(toVisitor).not.toContain(tell);
      expect(msg).not.toContain(tell);
    }
  });

  it("records the lead source but never touches the contact's funnel", async () => {
    env.CRM_FUNNEL_ACTIVE_TOKEN = "crm";
    await post(valid());
    const fields = (crm.upsert.mock.calls[0][0] as { customFields: { value: string }[] })
      .customFields;
    expect(fields.map((f) => f.value)).toEqual(["reddoorla.com"]);
  });

  it("still tells the visitor success when a tag or the note fails", async () => {
    env.CRM_FUNNEL_ACTIVE_TOKEN = "crm";
    crm.tags.mockResolvedValueOnce({ ok: false, status: 500, error: "x" } as never);
    crm.note.mockResolvedValueOnce({ ok: false, status: 500, error: "x" } as never);
    expect((await post(valid())).status).toBe(200);
  });

  it("writes no tags or note when the upsert names no contact", async () => {
    env.CRM_FUNNEL_ACTIVE_TOKEN = "crm";
    crm.upsert.mockResolvedValueOnce({ ok: true, data: { contactId: "" } } as never);
    expect((await post(valid())).status).toBe(200);
    expect(crm.tags).not.toHaveBeenCalled();
    expect(crm.note).not.toHaveBeenCalled();
  });

  it("still tells the visitor success when the CRM fails", async () => {
    env.CRM_FUNNEL_ACTIVE_TOKEN = "crm";
    crm.upsert.mockResolvedValueOnce({ ok: false, status: 0, error: "x" } as never);
    expect((await post(valid())).status).toBe(200);
  });
});

// /friction-score is a funnel page (FUNNEL_PATHS, the operator 2026-12-17), so
// the survey's Lead has a server copy, deduplicated by the browser's event id.
describe("Meta Lead (Conversions API)", () => {
  const EVENT_ID = "4f1c2a9e-7b1d-4c55-9a0e-1f2e3d4c5b6a";
  const metaLead = { eventId: EVENT_ID, consent: "accepted" };
  const FBP = "fb.1.1794000000000.123456789";
  let ip = 1;

  async function lead(over: Record<string, unknown>) {
    env.META_CAPI_ACCESS_TOKEN = "capi-token";
    const fetchMock = vi.fn(
      async (_u: unknown, _i?: RequestInit) => new Response("{}", { status: 200 }),
    );
    const request = new Request("https://reddoorla.com/api/friction-survey", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0" },
      body: JSON.stringify(valid({ metaLead, ...over })),
    });
    const res = await POST({
      request,
      fetch: fetchMock,
      url: new URL(request.url),
      // A fresh address each time, so the per-IP Lead budget never decides.
      getClientAddress: () => `198.51.100.${ip++}`,
      cookies: { get: (n: string) => (n === "_fbp" ? FBP : undefined) },
    } as never);
    expect(res.status).toBe(200);
    const sent = fetchMock.mock.calls.filter(([u]) =>
      String(u).startsWith("https://graph.facebook.com/"),
    );
    // The browser fires its half only when the server counted one.
    expect(await res.json()).toEqual({ success: true, ...(sent.length ? { lead: true } : {}) });
    return sent;
  }

  it("sends one Lead carrying the browser's event id", async () => {
    const calls = await lead({});
    expect(calls).toHaveLength(1);
    const ev = JSON.parse(String(calls[0][1]?.body)).data[0];
    expect(ev).toMatchObject({ event_name: "Lead", event_id: EVENT_ID });
  });

  it("gives Meta the whole click id from a page URL too long to store", async () => {
    const clickId = "Cl1ck".repeat(30);
    const calls = await lead({
      sourceUrl: `https://reddoorla.com/friction-score?x=${"y".repeat(450)}&fbclid=${clickId}`,
    });
    const { user_data } = JSON.parse(String(calls[0][1]?.body)).data[0];
    expect(user_data.fbc.endsWith(`.${clickId}`)).toBe(true);
  });

  it("sends nothing without an accepted consent tag", async () => {
    expect(await lead({ metaLead: undefined })).toHaveLength(0);
    expect(await lead({ metaLead: { eventId: EVENT_ID, consent: "rejected" } })).toHaveLength(0);
  });

  it("sends nothing in test mode", async () => {
    expect(await lead({ testMode: true })).toHaveLength(0);
  });

  it("sends nothing from a page off the funnel", async () => {
    expect(await lead({ sourceUrl: "https://reddoorla.com/" })).toHaveLength(0);
  });
});

it("stores where the visitor came from", async () => {
  await post(valid({ source: { landingPage: "/", utm: "gclid=abc" } }));
  expect(submitToIngest.mock.calls[0][0].payload).toMatchObject({
    utm: "gclid=abc",
    extra: { survey: "brand-friction", source: { landingPage: "/" } },
  });
  await post(valid());
  expect(submitToIngest.mock.lastCall![0].payload.utm).toBe("utm_source=ig");
});

describe("a survey that did not get all the way through", () => {
  const resend = () => vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
  const texts = (f: ReturnType<typeof resend>) =>
    f.mock.calls.map(([, init]) => String(JSON.parse(String(init?.body)).text));
  beforeEach(() => resetAlertLimit());

  it("emails Reddoor the survey when the store refuses it", async () => {
    submitToIngest.mockResolvedValueOnce({ ok: false, status: 500, error: "boom" });
    const f = resend();
    expect((await post(valid(), f)).status).toBe(502);
    expect(texts(f)).toHaveLength(1);
    expect(texts(f)[0]).toMatch(/ada@example\.com[^]*Lovelace Medical/);
  });

  it("emails Reddoor when the site has no store to send it to", async () => {
    const url = ingest.url;
    ingest.url = undefined;
    const f = resend();
    const { status } = await post(valid(), f);
    ingest.url = url;
    expect(status).toBe(500);
    expect(texts(f)).toHaveLength(1);
  });

  it("emails Reddoor when the CRM does not take it", async () => {
    env.CRM_FUNNEL_ACTIVE_TOKEN = "crm-token";
    crm.upsert.mockResolvedValueOnce({ ok: false, status: 500, error: "down" } as never);
    const f = resend();
    expect((await post(valid(), f)).status).toBe(200);
    expect(texts(f)).toHaveLength(1);
    expect(texts(f)[0]).toMatch(/the CRM did not take it/);

    crm.upsert.mockResolvedValueOnce({ ok: true, data: { contactId: "" } } as never);
    await post(valid(), f);
    expect(texts(f)).toHaveLength(2);
  });

  it("names what the CRM left out when it saved only the contact", async () => {
    env.CRM_FUNNEL_ACTIVE_TOKEN = "crm-token";
    crm.note.mockResolvedValueOnce({ ok: false, status: 500, error: "x" } as never);
    const f = resend();
    await post(valid(), f);
    expect(texts(f)).toHaveLength(1);
    expect(texts(f)[0]).toMatch(/Missing: note\./);
  });

  it("sends nothing for the fleet's probe", async () => {
    submitToIngest.mockResolvedValueOnce({ ok: false, status: 500, error: "boom" });
    const f = resend();
    await post(valid({ testMode: true }), f);
    expect(f).not.toHaveBeenCalled();
  });
});

// The verdict central ingest gives (`spam`, `turnstile`). Only `spam: false` with
// `turnstile: true` is a passed survey; every other verdict is stored and nothing
// downstream of it runs.
const NOT_PASSED: [string, Record<string, unknown>][] = [
  ["spam, no token", { spam: true, turnstile: false }],
  ["spam, token passed", { spam: true, turnstile: true }],
  ["not spam, no token", { spam: false, turnstile: false }],
  ["no verdict", {}],
  ["token passed, no spam verdict", { turnstile: true }],
  ["not spam, no token verdict", { spam: false }],
];

describe("a survey ingest did not pass", () => {
  const FBP = "fb.1.1794000000000.123456789";
  const EVENT_ID = "4f1c2a9e-7b1d-4c55-9a0e-1f2e3d4c5b6a";
  const mailTexts = (f: ReturnType<typeof vi.fn>) =>
    f.mock.calls
      .filter(([u]) => String(u).startsWith("https://api.resend.com"))
      .map(([, init]) => String(JSON.parse(String(init?.body)).text));
  const graphCalls = (f: ReturnType<typeof vi.fn>) =>
    f.mock.calls.filter(([u]) => String(u).startsWith("https://graph.facebook.com/"));

  // A fresh address each time, so the per-IP Lead budget never decides.
  let ip = 1;
  /** A survey that would earn a Lead if ingest had passed it. */
  async function submit(over: Record<string, unknown> = {}) {
    const f = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
    const request = new Request("https://reddoorla.com/api/friction-survey", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0" },
      body: JSON.stringify(
        valid({ metaLead: { eventId: EVENT_ID, consent: "accepted" }, ...over }),
      ),
    });
    const res = await POST({
      request,
      fetch: f,
      url: new URL(request.url),
      getClientAddress: () => `203.0.113.${100 + ip++}`,
      cookies: { get: (n: string) => (n === "_fbp" ? FBP : undefined) },
    } as never);
    return { status: res.status, body: await res.json(), f };
  }

  beforeEach(() => {
    resetAlertLimit();
    env.CRM_FUNNEL_ACTIVE_TOKEN = "crm";
    env.META_CAPI_ACCESS_TOKEN = "capi-token";
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(NOT_PASSED)("sends no CRM call, no Lead, and the same answer: %s", async (_, verdict) => {
    submitToIngest.mockResolvedValueOnce({ ok: true, id: "sub_1", ...verdict });
    const { status, body, f } = await submit();
    expect(status).toBe(200);
    expect(body).toEqual({ success: true });
    expect(crm.upsert).not.toHaveBeenCalled();
    expect(crm.tags).not.toHaveBeenCalled();
    expect(crm.note).not.toHaveBeenCalled();
    expect(graphCalls(f)).toHaveLength(0);
  });

  it.each([
    [
      "spam, no token",
      { spam: true, turnstile: false },
      /^The Turnstile check could not be confirmed for this survey/,
    ],
    [
      "not spam, no token",
      { spam: false, turnstile: false },
      /^The Turnstile check could not be confirmed for this survey/,
    ],
    ["spam, token passed", { spam: true, turnstile: true }, /^The spam filter caught this survey/],
    ["no verdict", {}, /^The submissions store took this survey without checking it/],
  ])("emails Reddoor once, and says why (%s)", async (_, verdict, says) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    submitToIngest.mockResolvedValueOnce({ ok: true, id: "sub_1", ...verdict });
    const { f } = await submit();
    expect(mailTexts(f)).toHaveLength(1);
    expect(mailTexts(f)[0]).toMatch(says);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("[friction-survey] not passed"));
  });

  it("still emails for a survey stored nowhere after forged ones used up their own emails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let sent = 0;
    for (let i = 0; i < HELD_ALERT_LIMIT + 1; i++) {
      submitToIngest.mockResolvedValueOnce({ ok: true, id: "sub_1", spam: true, turnstile: false });
      sent += mailTexts((await submit()).f).length;
    }
    expect(sent).toBe(HELD_ALERT_LIMIT);
    submitToIngest.mockResolvedValueOnce({ ok: false, status: 503, error: "down" });
    expect(mailTexts((await submit()).f)).toHaveLength(1);
  });

  it("syncs a passed survey to the CRM and sends its Lead", async () => {
    const { body, f } = await submit();
    expect(body).toEqual({ success: true, lead: true });
    expect(crm.upsert).toHaveBeenCalledTimes(1);
    expect(graphCalls(f)).toHaveLength(1);
    expect(mailTexts(f)).toEqual([]);
  });
});
