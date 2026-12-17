import { describe, it, expect, vi, beforeEach } from "vitest";
import { LOW_ANSWER_TELLS } from "$lib/server/friction-survey-notes";

// The handler run directly, as /api/inquiry's test does: submitToIngest and
// the CRM client are mocked to capture what they are sent; screenSubmission
// stays REAL so the honeypot and timing screen are the true ones.
const submitToIngest = vi.fn();
const env = vi.hoisted(() => ({ CRM_FUNNEL_ACTIVE_TOKEN: undefined as string | undefined }));
vi.mock("$app/env/private", () => ({
  FORMS_INGEST_URL: "https://ingest.test/api/forms/reddoor",
  FORMS_INGEST_TOKEN: "test-token",
  META_CAPI_ACCESS_TOKEN: undefined,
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

async function post(body: unknown) {
  const request = new Request("https://reddoorla.com/api/friction-survey", {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "test" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const res = await POST({
    request,
    fetch,
    url: new URL(request.url),
    getClientAddress: () => "203.0.113.9",
    cookies: { get: () => undefined },
  } as never);
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  submitToIngest.mockReset().mockResolvedValue({ ok: true });
  crm.upsert.mockClear();
  crm.tags.mockClear();
  crm.note.mockClear();
  env.CRM_FUNNEL_ACTIVE_TOKEN = undefined;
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
    expect(crm.upsert.mock.calls[0][0]).toMatchObject({ email: "ada@example.com", name: "Ada" });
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
