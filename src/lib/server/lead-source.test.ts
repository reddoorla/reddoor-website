import { describe, expect, it } from "vitest";
import { leadSource } from "./lead-source";

const PAGE = "https://reddoorla.com/contact";
const good = {
  landingPage: "/medtech",
  referrer: "https://instagram.com/reddoor",
  utm: "utm_source=ig&utm_campaign=fall",
};

describe("leadSource", () => {
  it("fills the utm column and nests the rest, where ingest does not score it as typed text", () => {
    expect(leadSource(good, PAGE)).toEqual({
      utm: "utm_source=ig&utm_campaign=fall",
      extra: { source: { landingPage: "/medtech", referrer: "https://instagram.com" } },
    });
  });

  it("keeps a long campaign the browser kept, and bounds one it did not send", () => {
    const utm = `utm_source=fb&utm_campaign=${"c".repeat(190)}&utm_content=${"d".repeat(190)}&utm_term=${"e".repeat(190)}`;
    expect(leadSource({ utm }, PAGE).utm).toBe(utm);
    const many = Array.from({ length: 26 }, (_, i) => {
      return `utm_${String.fromCharCode(97 + i)}=${"x".repeat(190)}`;
    }).join("&");
    expect(leadSource({}, `${PAGE}?${many}`).utm!.length).toBeLessThanOrEqual(1000);
  });

  it("trusts no path or host a direct post makes up", () => {
    const { extra } = leadSource(
      { landingPage: "/audit/TOK", referrer: "https://reddoorla.com@evil.example/pay" },
      PAGE,
    );
    expect(extra.source).toEqual({ landingPage: "/audit", referrer: "https://evil.example" });
  });

  it("falls back to the form page's own campaign fields, and only then", () => {
    expect(leadSource(undefined, `${PAGE}?utm_source=mail&email=a@b.co`)).toEqual({
      utm: "utm_source=mail",
      extra: {},
    });
    expect(leadSource(good, `${PAGE}?utm_source=mail`).utm).toBe(good.utm);
  });

  it.each([
    null,
    "text",
    [],
    { landingPage: 5, referrer: {}, utm: ["x"] },
    { landingPage: "//evil?x=1", referrer: "javascript:alert(1)", utm: "email=ada@example.com" },
    { landingPage: `/${"a".repeat(600)}`, referrer: `https://a.example/${"b".repeat(600)}` },
    { landingPage: "//evil.example/login", utm: "utm_source=ada%2540example.com" },
  ])("drops a source it cannot use: %j", (raw) => {
    expect(leadSource(raw, "not a url")).toEqual({ extra: {} });
  });
});
