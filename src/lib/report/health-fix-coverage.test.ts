import { describe, it, expect } from "vitest";
import { ssr, renderText } from "./ssr-test-harness";
import { ALL_PASS_REPORT } from "./fixtures/all-pass";
import type { AuditReport, OverrideMap } from "./fetch";
import { healthRows } from "./health";
import { fixLinkSentence } from "./health-fix-coverage";
import { toReportView, type Fix, type ReportView } from "./model";
import { allFixes } from "./narrative";

const fix = (over: Partial<Fix>): Fix => ({
  title: "Rewrite the services page",
  why: "",
  impact: "low",
  effort: "low",
  tier: "content",
  origin: "recommendation",
  ...over,
});
const EACH = { before: "Each of these has a matching item in ", after: "." };
const FIRST = { before: "The ones we would act on first are in ", after: "." };

describe("fixLinkSentence", () => {
  it("every problem row has a fix in the list: each one matches", () => {
    const fixes = [
      fix({ rowKey: "https" }),
      // The audit's own fixes: matched by what they say, or by what they address.
      fix({ title: "Update the copyright year" }),
      fix({ addresses: "headings-h1" }),
    ];
    expect(fixLinkSentence(["https", "copyright", "h1-present"], fixes)).toEqual(EACH);
  });

  it("some rows have none: no 'each'", () => {
    expect(fixLinkSentence(["https", "phones"], [fix({ rowKey: "https" })])).toEqual(FIRST);
  });

  it("no row has one, though the report has other fixes: no sentence", () => {
    expect(fixLinkSentence(["https", "phones"], [fix({})])).toBeNull();
    expect(fixLinkSentence(["https"], [])).toBeNull();
    expect(fixLinkSentence([], [fix({ rowKey: "https" })])).toBeNull();
    expect(fixLinkSentence(["constructor"], [fix({})])).toBeNull();
  });

  it("a recommendation that only shares a word with a row is not its fix", () => {
    const form = fix({ title: "Compress the booking form into one step" });
    expect(fixLinkSentence(["weight"], [form])).toBeNull();
    expect(fixLinkSentence(["template"], [fix({ title: "Simplify your navigation" })])).toBeNull();
    expect(fixLinkSentence(["weight"], [fix({ title: "Compress your images" })])).toEqual(EACH);
    expect(fixLinkSentence(["weight"], [fix({ title: "Shrink the script files" })])).toBeNull();
  });

  it.each([
    ["weight", "Your images need compressing"],
    ["weight", "Serve images resized for phones"],
    ["template", "Put the shared navigation back on three pages"],
    ["template", "Move the old pages onto the site's templates"],
  ])("%s is covered by: %s", (row, title) => {
    expect(fixLinkSentence([row], [fix({ title })])).toEqual(EACH);
  });

  it("a fix written here answers for its own row only, whatever its title says", () => {
    const one = fix({ title: "Make title.example land on your site", rowKey: "host" });
    expect(fixLinkSentence(["titles"], [one])).toBeNull();
  });
});

const siteHealth = await ssr<{ view: ReportView; fixes: Fix[] }>(
  "src/lib/report/SiteHealth.svelte",
);
const reportPage = await ssr<{ view: ReportView }>("src/lib/report/Report.svelte");
const printSheet = await ssr<{ data: { report: AuditReport; overrides: OverrideMap } }>(
  "src/routes/audit/[token]/print/+page.svelte",
);

/** The all-pass report with one broken link, and these written fixes. */
function withBrokenLink(titles: string[]): AuditReport {
  const raw = structuredClone(ALL_PASS_REPORT) as unknown as {
    assets: { data: Record<string, unknown> };
    analyze: { data: { fixes: Fix[] } };
  };
  raw.assets.data.brokenLinks = [
    { url: "https://example.test/gone", status: 404, bytes: null, referencedBy: ["/"] },
  ];
  raw.analyze.data.fixes = titles.map((title) =>
    fix({ title, why: "Because.", origin: "measured" }),
  );
  return raw as unknown as AuditReport;
}

describe("the sentence and the fix list, on one report", () => {
  it("the health section points at the list the page prints", () => {
    const view = toReportView(withBrokenLink([]));
    expect(
      healthRows(view)
        .filter((r) => r.alert)
        .map((r) => r.key),
    ).toEqual(["broken"]);
    const page = renderText(reportPage, { view });
    expect(page).toContain("Each of these has a matching item in");
    expect(page).toContain("Repair 1 broken link");
    // It reads the list it is given, not one of its own.
    expect(renderText(siteHealth, { view, fixes: [] })).not.toContain("what to fix");
    expect(renderText(siteHealth, { view, fixes: allFixes(view) })).toContain("what to fix");
  });

  it("nor does one the operator reworded, then hid", () => {
    const report = withBrokenLink(["Check every outbound address"]);
    const overrides: OverrideMap = {
      "analyze.data.fixes[0].title": {
        original: "Check every outbound address",
        text: "Mend the broken links on your blog",
      },
      "analyze.data.fixes[0]": {
        original: "Check every outbound address",
        text: "",
        hidden: true,
      },
    };
    const html = renderText(reportPage, { view: toReportView(report, overrides) });
    expect(html).not.toContain("Repair 1 broken link");
  });

  it("a written fix the operator hid does not come back as ours (#382)", () => {
    const report = withBrokenLink(["Mend the broken links on your blog"]);
    const shown = renderText(reportPage, { view: toReportView(report) });
    expect(shown).toContain("Mend the broken links on your blog");
    expect(shown).not.toContain("Repair 1 broken link");

    const overrides: OverrideMap = {
      "analyze.data.fixes[0]": {
        original: "Mend the broken links on your blog",
        text: "",
        hidden: true,
      },
    };
    for (const html of [
      renderText(reportPage, { view: toReportView(report, overrides) }),
      renderText(printSheet, { data: { report, overrides } }),
    ]) {
      expect(html).not.toContain("Mend the broken links");
      expect(html).not.toContain("Repair 1 broken link");
      expect(html).not.toContain("a matching item in");
      // The finding itself was not hidden.
      expect(html).toContain("Broken links and images");
    }
  });
});
