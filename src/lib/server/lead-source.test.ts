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
      extra: { source: { landingPage: "/medtech", referrer: "https://instagram.com/reddoor" } },
    });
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
    { landingPage: `/${"a".repeat(600)}`, referrer: "https://a.example/ b", utm: "u".repeat(600) },
  ])("drops a source it cannot use: %j", (raw) => {
    expect(leadSource(raw, "not a url")).toEqual({ extra: {} });
  });
});
