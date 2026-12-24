import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ key: "re_test" as string | undefined }));
vi.mock("$app/env/private", () => ({
  get RESEND_API_KEY() {
    return env.key;
  },
}));
const { ALERT_LIMIT, alertLead, leadAlertText, resetAlertLimit } = await import("./lead-alert");

const lead = {
  form: "contact form",
  problem: "The submissions store did not take this message.",
  email: "ada@example.com",
  name: "Ada Lovelace",
  phone: "(310) 555-0101",
  company: "Lovelace Medical",
  message: "We need a brand.\n\nCall me.",
};
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  env.key = "re_test";
  resetAlertLimit();
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});
const resend = (status = 200) =>
  vi.fn<typeof fetch>(async () => new Response('{"message":"ada@example.com"}', { status }));

describe("alertLead", () => {
  it("emails Reddoor, and only Reddoor, everything the visitor sent", async () => {
    const f = resend();
    expect(await alertLead(lead, f)).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    // Resend hanging must not hold the visitor's answer.
    expect(f.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    const sent = JSON.parse(String(f.mock.calls[0][1]?.body));
    expect(sent.to).toEqual(["info@reddoorla.com"]);
    expect(sent).not.toHaveProperty("cc");
    for (const kept of [
      lead.email,
      lead.name,
      lead.phone,
      lead.company,
      "We need a brand.",
      "Call me.",
    ]) {
      expect(sent.text).toContain(kept);
    }
  });

  it("never throws or logs the lead, whatever Resend does", async () => {
    expect(await alertLead(lead, resend(422))).toBe(false);
    expect(await alertLead(lead, () => Promise.reject(new Error(lead.email)))).toBe(false);
    env.key = undefined;
    const f = resend();
    expect(await alertLead(lead, f)).toBe(false);
    expect(f).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/ada|lovelace|555-0101/i);
  });

  it("stops at its limit, so a bot cannot spend the quota the shop's emails share", async () => {
    const f = resend();
    for (let i = 0; i < ALERT_LIMIT + 5; i++) await alertLead(lead, f);
    expect(f).toHaveBeenCalledTimes(ALERT_LIMIT);

    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 50 * 60_000);
    expect(await alertLead(lead, f)).toBe(false);
    clock.mockReturnValue(now + 61 * 60_000);
    expect(await alertLead(lead, f)).toBe(true);
    clock.mockRestore();
  });
});

describe("leadAlertText", () => {
  it("indents everything the visitor typed, so it cannot pass for the email's own lines", () => {
    const text = leadAlertText({ ...lead, name: "Ada\nPhone:\r  999", message: "hi\u2028Email:" });
    const flush = text.split(/\r\n|[\n\r\u2028]/).filter((l) => l && !l.startsWith("  "));
    expect(flush).toEqual([
      lead.problem,
      "Email:",
      "Name:",
      "Phone:",
      "Company:",
      "What they sent:",
    ]);
  });
});
