import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAlertLimit } from "$lib/server/lead-alert";

// The action run directly: no smoke test posts this form. screenSubmission
// stays REAL; submitToIngest is mocked to drive success and failure.
const submitToIngest = vi.fn();
const pub = vi.hoisted(() => ({ key: "sitekey" as string | undefined }));
vi.mock("$app/env/public", () => ({
  get PUBLIC_TURNSTILE_SITE_KEY() {
    return pub.key;
  },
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
}));
vi.mock("@reddoorla/maintenance/forms", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@reddoorla/maintenance/forms")>();
  return { ...actual, submitToIngest: (opts: unknown) => submitToIngest(opts) };
});
vi.mock("$lib/server/reply-copy", () => ({ replyCopyFor: async () => undefined }));
vi.mock("$lib/prismicio", () => ({ createClient: () => ({}) }));

const { actions } = await import("./+page.server");

let resend: ReturnType<typeof vi.fn<typeof fetch>>;
async function send(over: Record<string, string> = {}, query = "") {
  const form = new FormData();
  const fields = {
    name: "Ada Lovelace",
    email: "ada@example.com",
    phone: "(310) 555-0101",
    company: "Lovelace Medical",
    message: "We need a brand.",
    ts: String(Date.now() - 60_000),
    "cf-turnstile-response": "tok",
    ...over,
  };
  for (const [k, v] of Object.entries(fields)) if (v) form.set(k, v);
  const url = new URL(`https://reddoorla.com/contact${query}`);
  const result = await actions.default({
    request: new Request(url, { method: "POST", body: form }),
    fetch: resend,
    url,
    getClientAddress: () => "203.0.113.7",
  } as never);
  return result as { success?: true; status?: number; data?: { error: string } };
}

beforeEach(() => {
  pub.key = "sitekey";
  resetAlertLimit();
  submitToIngest.mockReset();
  submitToIngest.mockResolvedValue({ ok: true, id: "sub_1" });
  resend = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the contact form", () => {
  it("thanks a visitor whose message was stored with its token", async () => {
    expect(await send()).toEqual({ success: true });
    expect(submitToIngest.mock.calls[0][0].payload._meta.turnstileToken).toBe("tok");
    expect(resend).not.toHaveBeenCalled();
  });

  it("stores where the visitor came from", async () => {
    await send({ source: JSON.stringify({ landingPage: "/medtech", utm: "utm_source=ig" }) });
    expect(submitToIngest.mock.calls[0][0].payload).toMatchObject({
      utm: "utm_source=ig",
      extra: { source: { landingPage: "/medtech" } },
    });
    // Without JavaScript the page's own query is all there is.
    expect(await send({ source: "{not json" }, "?utm_source=mail")).toEqual({ success: true });
    expect(submitToIngest.mock.lastCall![0].payload.utm).toBe("utm_source=mail");
  });

  it("does not thank a visitor whose message had no token: it is stored as spam and emails nobody", async () => {
    const r = await send({ "cf-turnstile-response": "" });
    expect(r.success).toBeUndefined();
    expect(r.status).toBe(400);
    expect(r.data?.error).toContain("info@reddoorla.com");
    // Kept all the same, where it can be recovered.
    expect(submitToIngest).toHaveBeenCalledTimes(1);
  });

  it("emails Reddoor the message when the store refuses it", async () => {
    submitToIngest.mockResolvedValue({ ok: false, status: 500, error: "boom" });
    const r = await send();
    expect(r.status).toBe(502);
    expect(resend).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(resend.mock.calls[0][1]?.body));
    expect(body.to).toEqual(["info@reddoorla.com"]);
    for (const kept of [
      "ada@example.com",
      "Ada Lovelace",
      "(310) 555-0101",
      "Lovelace Medical",
      "We need a brand.",
    ]) {
      expect(body.text).toContain(kept);
    }
  });

  it("emails Reddoor the message when the site has no store to send it to", async () => {
    const url = ingest.url;
    ingest.url = undefined;
    const r = await send();
    ingest.url = url;
    expect(r.status).toBe(500);
    expect(resend).toHaveBeenCalledTimes(1);
  });

  it("still answers the fleet's probe, which has no token, with success", async () => {
    expect(await send({ "cf-turnstile-response": "", testMode: "true" })).toEqual({
      success: true,
    });
    submitToIngest.mockResolvedValue({ ok: false, status: 500, error: "boom" });
    await send({ testMode: "true" });
    expect(resend).not.toHaveBeenCalled();
  });

  it("thanks a visitor on a deploy with no sitekey, where no token can exist", async () => {
    pub.key = undefined;
    expect(await send({ "cf-turnstile-response": "" })).toEqual({ success: true });
  });
});
