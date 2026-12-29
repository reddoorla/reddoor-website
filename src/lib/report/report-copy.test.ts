import { numberWord } from "./pages-read";
import { describe, it, expect, vi } from "vitest";
import { ssr, renderText } from "./ssr-test-harness";
import { ALL_PASS_REPORT } from "./fixtures/all-pass";
import type { AuditReport, OverrideMap } from "./fetch";
import {
  GOAL_LABELS,
  openingSummary,
  ownSiteCitations,
  toReportView,
  type Assertion,
  type ReportView,
} from "./model";
import {
  allFixes,
  auditedOn,
  collisionBlock,
  goalVerdictLine,
  headlineFinding,
  TOC_TARGETS,
} from "./narrative";
import { editableTargets } from "./editable";
import { healthRows } from "./health";
import { scheduleHref } from "./schedule-link";

// One icon, whose package entry otherwise loads some 1,500 components (5s).
vi.mock("@lucide/svelte", () => ({ CircleArrowDown: () => {} }));

/**
 * Sentences the report must and must not contain, asserted on what renders.
 *
 * Every one of these is a sentence a reader saw on the live report. The whole
 * screen report, the print sheet and single sections are rendered here through
 * `ssr-test-harness.ts`.
 *
 * Most assertions are negative, so each surface is rendered from a report that
 * reaches every branch, and a positive control proves it did.
 */
const allPass = ALL_PASS_REPORT as {
  accuracy: { data: Record<string, unknown> & { assertions: Assertion[] } };
  analyze: { data: Record<string, unknown> & { buyerQuestions: { evidence: string }[] } };
  crawl: { data: Record<string, unknown> };
  goalFit: { data: Record<string, unknown> };
};

const row = (over: Partial<Assertion>): Assertion => ({
  claim: "",
  verdict: "absent",
  engineQuote: "",
  siteQuote: null,
  unverifiedReason: null,
  nearbyMention: null,
  sourceDomains: [],
  query: "who is Example Studio",
  engine: "claude",
  subject: "prospect",
  ...over,
});

const CONTRADICTED = row({
  claim: "Example Studio was founded in 2009.",
  verdict: "contradicted",
  engineQuote: "founded in 2009",
  siteQuote: "Founded in 2012, in a garage on East Sixth.",
  sourceDomains: ["yelp.com", "clutch.co"],
});
// Our paraphrase, our reason and the row's sources are sentinels: none of them
// may reach the page under a statement the site does not make. The engine's
// own words are what the row prints (W2).
const ABSENT = row({
  claim: "Example Studio has an office in Denver.",
  engineQuote: "ENGINE-QUOTE-ABSENT",
  sourceDomains: ["row-source.test"],
});
const UNVERIFIED = row({
  claim: "Example Studio is led by Sam Ortiz.",
  verdict: "unverified",
  // R8 §1: a person is withheld by its stored topic, as the producer records it.
  topic: "named_person",
  engineQuote: "ENGINE-QUOTE-UNVERIFIED",
  unverifiedReason: "UNVERIFIED-REASON",
  sourceDomains: ["row-source.test"],
});
// R1 fix 12: UNVERIFIED names a person, so it is withheld and its reason never
// prints. This one is not withheld, so it prints, and its reason must still
// stay off the page: the guard below can only fail on it.
const OPEN = row({
  claim: "Example Studio works mostly for startups.",
  verdict: "unverified",
  engineQuote: "ENGINE-QUOTE-OPEN",
  unverifiedReason: "OPEN-REASON-SENTINEL",
  sourceDomains: ["row-source.test"],
});
const OTHER_NAME = "Example Studios Ltd";
const ELSEWHERE = "reviews-elsewhere.test";
const SITEMAP = 137;
const MODEL_SUMMARY = "MODEL-WRITTEN-SUMMARY";

// One assistant was tested. "Search engines" is a site check's own label in the
// print sheet's passes, and about Google, not the assistant.
const ENGINES = /(?<!search )\bengines\b/i;
const LIVE = /\blive\s+(AI|searches|visibility)\b|of a live/;

/** The all-pass report with one of every kind of statement, a name collision,
 *  a source the business does not own, and a crawl that read part of the site. */
const RICH: AuditReport = {
  ...ALL_PASS_REPORT,
  crawl: {
    ok: true,
    data: { ...allPass.crawl.data, sitemap: { present: true, urlCount: SITEMAP } },
  },
  analyze: {
    ok: true,
    data: {
      ...allPass.analyze.data,
      narrative: { findability: MODEL_SUMMARY, readability: MODEL_SUMMARY, answers: MODEL_SUMMARY },
    },
  },
  accuracy: {
    ok: true,
    data: {
      ...allPass.accuracy.data,
      assertions: [...allPass.accuracy.data.assertions, CONTRADICTED, ABSENT, UNVERIFIED, OPEN],
      sources: [
        ...(allPass.accuracy.data.sources as unknown[]),
        { domain: ELSEWHERE, owner: "theirs", because: "a review site" },
      ],
      siteFullyRead: false,
      pagesRead: 3,
      pagesTotal: 5,
      conflation: {
        detected: true,
        settled: false,
        otherNames: [OTHER_NAME],
        engineQuote: "There are two studios by that name.",
      },
    },
  },
};
const VIEW = toReportView(RICH);

type ViewProps = { view: ReportView };
const reportPage = await ssr<ViewProps & { reference?: string }>("src/lib/report/Report.svelte");
const sourceCheck = await ssr<ViewProps>("src/lib/report/SourceCheck.svelte");
const lede = await ssr<ViewProps>("src/lib/report/SourceCheckLede.svelte");
const goalFit = await ssr<ViewProps>("src/lib/report/GoalFit.svelte");
const printSheet = await ssr<{ data: { report: AuditReport; overrides: OverrideMap } }>(
  "src/routes/audit/[token]/print/+page.svelte",
);

const printed = (report: AuditReport): string =>
  renderText(printSheet, { data: { report, overrides: {} } });

/** What a reader sees: the markup and its attributes gone. */
const seen = (html: string): string => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

const SCREEN = renderText(reportPage, { view: VIEW });

const surfaces: Array<[string, string]> = [
  ["the screen report", SCREEN],
  ["the source-check section", renderText(sourceCheck, { view: VIEW })],
  ["the print sheet", printed(RICH)],
];

describe.each(surfaces)("%s", (_label, html) => {
  it("reaches every branch on the rich report, so the negatives below test something", () => {
    for (const shown of [
      CONTRADICTED.engineQuote,
      CONTRADICTED.siteQuote!,
      ABSENT.engineQuote,
      OPEN.engineQuote,
      // UNVERIFIED names a person, so it is withheld and counted (W2).
      "named people",
      OTHER_NAME,
      ELSEWHERE,
      String(SITEMAP),
    ]) {
      expect(seen(html)).toContain(shown);
    }
  });

  it("never accuses the site of not saying something, and shows who the assistant read instead", () => {
    expect(html).not.toMatch(/does not say this/i);
    expect(seen(html)).toContain(ELSEWHERE);
  });

  it("prints each unsourced statement in the assistant's words, with nothing of ours under it", () => {
    expect(html).not.toMatch(/not on your site/i);
    expect(html).not.toMatch(/did not find these on your site|What we could not check/i);
    // W2: never our paraphrase of a statement the site does not make, and a
    // withheld statement in neither form.
    for (const sentinel of [
      ABSENT.claim,
      CONTRADICTED.claim,
      UNVERIFIED.claim,
      UNVERIFIED.engineQuote,
      UNVERIFIED.unverifiedReason!,
      OPEN.unverifiedReason!,
      "row-source.test",
    ]) {
      expect(html).not.toContain(sentinel);
    }
  });

  // W3 (the audit-system review, BR-07 and LG-12). This read "counts the pages
  // we crawled, never the pages the site has" and forbade "of your N pages",
  // because N was once the crawl's own count, our cap presented as their site.
  // The brief now asks for exactly "N of your M pages", with M the site's
  // count (its sitemap, or every page the crawl knew of), so that is pinned
  // instead, with the crawl's count still kept out of "your". The fixture's
  // sitemap carries no `truncated` flag, and absent means unknown: a floor, so
  // "at least 137", never "your 137" (review round 6).
  it("states what we read against the site's page count, never the crawl's", () => {
    expect(seen(html)).toMatch(new RegExp(`at least ${SITEMAP} pages on your site`));
    expect(seen(html)).not.toMatch(new RegExp(`of your ${SITEMAP} pages`));
    expect(html).not.toMatch(new RegExp(`of your ${VIEW.accuracy!.pagesTotal} pages`));
    expect(html).not.toMatch(new RegExp(`of your ${numberWord(VIEW.accuracy!.pagesTotal)} pages`));
  });

  it("never says what was 'cited on that answer', or who it was cited 'instead of'", () => {
    expect(html).not.toMatch(/Cited on that answer/i);
    expect(html).not.toMatch(/instead of you/);
    expect(html).not.toMatch(/previous owner/);
  });

  it("speaks of one assistant, and never calls it live", () => {
    expect(html).not.toMatch(ENGINES);
    expect(html).not.toMatch(LIVE);
  });
});

describe("the source-check section's links", () => {
  it("points a name collision at its remedy in the fix list", () => {
    const html = renderText(sourceCheck, {
      view: { ...VIEW, namesake: { domain: "examplestudios.com", count: 4 } },
    });
    expect(seen(html)).toContain("examplestudios.com");
    expect(html).toContain(`href="#${TOC_TARGETS.fixes}"`);
  });

  // W2 (BR-09): listed in the section itself with both quotes, so the reader
  // can judge them, rather than pointed at a count in the passes.
  it("lists the statements the site confirms, with both quotes", () => {
    const html = seen(renderText(sourceCheck, { view: VIEW }));
    expect(html).toContain("What your site backs up");
    expect(html).toContain("based in Austin, Texas");
    expect(html).toContain("Example Studio, Austin, Texas");
  });
});

/** The all-pass report as another business, whose category answers cited
 *  exactly these domains, one list per answer, and whose branded answer
 *  described only itself. */
const citing = (businessName: string, url: string, perAnswer: string[][]): AuditReport => {
  const probes = (ALL_PASS_REPORT as { probes: { data: Record<string, unknown> } }).probes;
  return {
    ...ALL_PASS_REPORT,
    url,
    businessName,
    probes: {
      ok: true,
      data: {
        ...probes.data,
        answers: perAnswer.map((citedDomains, i) => ({
          engine: "claude",
          query: `category question ${i}`,
          kind: "category",
          domainCited: false,
          brandMentioned: false,
          countedAsVisible: false,
          citedDomains,
          snippet: "",
          truncated: false,
          askedAt: "2026-10-19T20:00:00.000Z",
        })),
      },
    },
    accuracy: {
      ok: true,
      data: {
        ...allPass.accuracy.data,
        conflation: { detected: false, otherNames: [], engineQuote: null },
      },
    },
  } as AuditReport;
};

const COLLISION_HEADING = "Someone else is answering to your name";
const MORE_THAN_ANY = "more than any other source";

// P1-77. A live report said someone else was answering to its
// name because "ca.linkedin.com" was read as "ca", and made "Say which ABCA
// Screening you are" its first fix. The most-cited sources had 4 citations
// each; the "namesake" had 1 and was printed as "more than any other source".
describe("a name collision is claimed only when there is one", () => {
  const abca = citing("ABCA Screening", "https://abcascreening.example/", [
    ["ca.linkedin.com", "shrm.org", "backgroundchecks.com"],
    ["shrm.org", "backgroundchecks.com"],
    ["shrm.org", "backgroundchecks.com"],
    ["shrm.org", "backgroundchecks.com"],
  ]);
  // The positive control: Reddoor's own situation, the one the block was
  // written for. A Virginia agency on the same name, cited most of all.
  const reddoor = citing("Reddoor Creative", "https://reddoorla.com/", [
    ["reddoorcreative.com", "clutch.co"],
    ["reddoorcreative.com", "linkedin.com"],
    ["reddoorcreative.com"],
  ]);
  // A real namesake that is NOT the most-cited source.
  const outcited = citing("Reddoor Creative", "https://reddoorla.com/", [
    ["reddoorcreative.com", "clutch.co"],
    ["clutch.co"],
    ["clutch.co"],
  ]);
  // A real namesake that out-cites every other source but the prospect's own
  // site, which the field leaves out.
  const ownMore = citing("Reddoor Creative", "https://reddoorla.com/", [
    ["reddoorcreative.com", "reddoorla.com"],
    ["reddoorla.com"],
    ["reddoorla.com"],
  ]);
  // Round 5's input: the namesake split across two hosts, and the host the
  // sentence prints (blog., 3) cited less than clutch.co (4).
  const split = citing("Reddoor Creative", "https://reddoorla.com/", [
    ["reddoorcreative.com", "blog.reddoorcreative.com", "clutch.co"],
    ["reddoorcreative.com", "blog.reddoorcreative.com", "clutch.co"],
    ["blog.reddoorcreative.com", "clutch.co"],
    ["clutch.co"],
  ]);
  // A tie with the prospect's own site is not "more than any other" either.
  const ownTie = citing("Reddoor Creative", "https://reddoorla.com/", [
    ["reddoorcreative.com", "reddoorla.com"],
  ]);

  it.each([
    [
      "the source-check section",
      (r: AuditReport) => renderText(sourceCheck, { view: toReportView(r) }),
    ],
    ["the print sheet", printed],
  ])("%s: says nothing about a namesake on ABCA's report", (_label, render) => {
    expect(seen(render(abca))).not.toContain(COLLISION_HEADING);
    expect(seen(render(abca))).not.toContain("ca.linkedin.com was cited");
  });

  it.each([
    [
      "the source-check section",
      (r: AuditReport) => renderText(sourceCheck, { view: toReportView(r) }),
    ],
    ["the print sheet", printed],
  ])("%s: still names Reddoor's namesake, and says it leads", (_label, render) => {
    const text = seen(render(reddoor));
    expect(text).toContain(COLLISION_HEADING);
    expect(text).toContain("reddoorcreative.com");
    expect(text).toContain(MORE_THAN_ANY);
  });

  it.each([
    [
      "the source-check section",
      (r: AuditReport) => renderText(sourceCheck, { view: toReportView(r) }),
    ],
    ["the print sheet", printed],
  ])("%s: never says a namesake leads when another source was cited more", (_label, render) => {
    for (const report of [outcited, ownMore, ownTie, split]) {
      const text = seen(render(report));
      expect(text).toContain("reddoorcreative.com");
      expect(text).not.toContain(MORE_THAN_ANY);
    }
  });

  it("makes the collision the first fix only where there is one", () => {
    expect(allFixes(toReportView(abca)).map((f) => f.title)).not.toContainEqual(
      expect.stringContaining("Say which"),
    );
    expect(allFixes(toReportView(reddoor))[0]?.title).toContain("Say which Reddoor Creative");
  });
});

describe("the source-check section's own-site count", () => {
  it("says how often the assistant cited the site itself", () => {
    const view = {
      ...VIEW,
      brandedProbes: VIEW.brandedProbes.map((p) => ({
        ...p,
        citedDomains: [
          ...p.citedDomains,
          "www.example-studio.test",
          "blog.example-studio.test",
          "example-studio.test",
          "example-studio.test",
          "example-studio.test",
        ],
      })),
    };
    expect(seen(renderText(sourceCheck, { view }))).toContain(`${ownSiteCitations(view)} times`);
  });
});

describe("the accuracy lede", () => {
  it("never calls the assistant live", () => {
    const html = renderText(lede, { view: VIEW });
    expect(seen(html)).toContain("Example Studio");
    expect(html).not.toMatch(LIVE);
    expect(html).not.toMatch(ENGINES);
  });
});

describe("GoalFit", () => {
  const withSource = (source: string): string =>
    renderText(goalFit, {
      view: toReportView({
        ...ALL_PASS_REPORT,
        goalFit: { ok: true, data: { ...allPass.goalFit.data, source } },
      }),
    });

  it("states an operator's goal as their choice, not as our inference", () => {
    const operator = withSource("operator");
    const inferred = withSource("inferred");
    // Each framing is marked with the source it speaks for, so this fails when
    // the two are swapped and not when either sentence is reworded.
    const framedAs = (html: string) =>
      [...html.matchAll(/data-goal-framing="([^"]*)"/g)].map((m) => m[1]);
    expect(framedAs(operator)).toEqual(["operator"]);
    expect(framedAs(inferred)).toEqual(["inferred"]);
    expect(seen(operator)).toContain(GOAL_LABELS.enquire);
    expect(seen(inferred)).toContain(GOAL_LABELS.enquire);
    expect(seen(inferred)).toContain("rather than asking you");
    expect(seen(operator)).not.toContain("rather than asking you");
  });

  it("prints the operator's rewording of the verdict, and only over the verdict it was written for", () => {
    const view = toReportView(ALL_PASS_REPORT);
    const judged = view.goalFit!.requirements.filter((r) => r.status !== "unmeasured");
    const generated = goalVerdictLine(
      view,
      judged.filter((r) => r.status === "missing").length,
      judged.length,
    );
    const withVerdict = (original: string) =>
      seen(
        renderText(goalFit, {
          view: toReportView(ALL_PASS_REPORT, {
            "composed:goalVerdict": { original, text: "EDITED-VERDICT" },
          }),
        }),
      );
    expect(seen(renderText(goalFit, { view }))).toContain(generated);
    expect(withVerdict(generated)).toContain("EDITED-VERDICT");
    expect(withVerdict(generated)).not.toContain(generated);
    // Recorded against other words: withheld, and the generated verdict stands.
    expect(withVerdict("SOMETHING ELSE")).not.toContain("EDITED-VERDICT");
    expect(withVerdict("SOMETHING ELSE")).toContain(generated);
  });

  it("points a clean checklist at the section that lists the passes", () => {
    expect(renderText(goalFit, { view: toReportView(ALL_PASS_REPORT) })).toContain(
      `href="#${TOC_TARGETS.passes}"`,
    );
  });
});

describe.each([
  ["the screen report", SCREEN],
  ["the print sheet", printed(RICH)],
])("%s tells the one story", (_label, html) => {
  const text = seen(html);

  it("leads with the deterministic headline and opener, never the model's own summary", () => {
    expect(text).toContain(headlineFinding(VIEW).text);
    expect(text).toContain(openingSummary(VIEW)!);
    expect(text).toContain(auditedOn(VIEW)!);
    expect(text).not.toContain(MODEL_SUMMARY);
  });

  it("lists every fix, in the order allFixes ranks them", () => {
    const at = allFixes(VIEW).map((fix) => text.indexOf(fix.title));
    expect(at.length).toBeGreaterThan(1);
    for (const i of at) expect(i).toBeGreaterThan(-1);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("shows the passage behind every question, and the site's words behind a contradiction", () => {
    for (const q of allPass.analyze.data.buyerQuestions) expect(text).toContain(q.evidence);
    expect(text).toContain(CONTRADICTED.siteQuote!);
  });

  it("promises no score it does not print, and no finding a reader could always repeat", () => {
    expect(text).not.toMatch(/score above/i);
    expect(text).not.toMatch(/you can reproduce/i);
  });

  it("asserts nothing about what crawlers do with JavaScript", () => {
    expect(text).not.toMatch(/Most AI crawlers/);
    expect(text).not.toMatch(/crawlers (run|execute) no/i);
    expect(text).not.toMatch(/assumption/);
  });
});

describe("the screen report's links", () => {
  const NO_FIXES: AuditReport = {
    ...ALL_PASS_REPORT,
    analyze: { ok: true, data: { ...allPass.analyze.data, fixes: [] } },
  };
  const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!);
  const inPage = (html: string) =>
    hrefs(html)
      .filter((href) => href.startsWith("#"))
      .map((href) => href.slice(1));
  const ids = (html: string) => new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!));
  const screen = (report: AuditReport) => renderText(reportPage, { view: toReportView(report) });

  it("reaches the fixes, the passes and the buyer questions", () => {
    expect(inPage(screen(ALL_PASS_REPORT))).toEqual(
      expect.arrayContaining([TOC_TARGETS.fixes, TOC_TARGETS.passes, "buyer-questions"]),
    );
  });

  it.each([
    ["a report with every kind of finding", RICH],
    ["a clean report", ALL_PASS_REPORT],
    ["a report with nothing to fix", NO_FIXES],
    ["a report whose stages never ran", { url: "https://acme.example/", scores: {} }],
  ])("never points at a section that is not on the page: %s", (_label, report) => {
    const html = screen(report as AuditReport);
    expect(inPage(html).length).toBeGreaterThan(0);
    expect(inPage(html).filter((id) => !ids(html).has(id))).toEqual([]);
  });

  it("offers the conversation in the closing band, and not over the first screen", () => {
    const html = renderText(reportPage, { view: VIEW, reference: "rpt-1" });
    const closing = html.indexOf(`id="${TOC_TARGETS.talk}"`);
    expect(html.indexOf("Start a conversation")).toBeGreaterThan(closing);
    expect(hrefs(html.slice(closing))).toContain(scheduleHref("rpt-1").replaceAll("&", "&amp;"));
  });

  it("lists what passed in the passes section and nowhere above it", () => {
    const passed = healthRows(VIEW).filter((row) => !row.alert);
    const html = SCREEN;
    const at = html.indexOf(`id="${TOC_TARGETS.passes}"`);
    expect(passed.length).toBeGreaterThan(3);
    for (const row of passed) {
      expect(seen(html.slice(at))).toContain(row.label);
      expect(seen(html.slice(0, at))).not.toContain(row.label);
    }
  });
});

/**
 * The "not sure which you are" finding is the branded answer's to make, not
 * ours. It was written around our own audit, where the answer could not tell
 * which of several same-named studios was meant, and it fired on a report
 * whose answer named the business first — city, work, site — and then said a
 * cancer biomarker and a billing credential share its initials. The lead
 * finding called those two "businesses".
 */
describe("the name-collision finding follows the branded answer's own verdict", () => {
  const WHO = "Example Studio";
  const HEADING = `The assistant is not sure which ${WHO} you are`;
  const withConflation = (conflation: Record<string, unknown>): AuditReport => ({
    ...ALL_PASS_REPORT,
    businessName: WHO,
    accuracy: {
      ok: true,
      data: { ...allPass.accuracy.data, conflation },
    },
  });
  const surfaces: Array<[string, (r: AuditReport) => string]> = [
    ["the source-check section", (r) => seen(renderText(sourceCheck, { view: toReportView(r) }))],
    ["the print sheet", (r) => seen(printed(r))],
  ];
  const fixTitles = (r: AuditReport) => allFixes(toReportView(r)).map((f) => f.title);

  // An answer that described only the business itself.
  const onlyItself = withConflation({
    detected: false,
    settled: true,
    otherNames: [],
    engineQuote: null,
  });
  // An answer that named the business and set an unrelated namesake apart.
  const setApart = withConflation({
    detected: true,
    settled: true,
    otherNames: ["EXST-1 (a protein marker)"],
    engineQuote: "It is unrelated to EXST-1, a protein marker that shares the initials.",
  });
  // Stored before the audit asked whether the answer settled it.
  const legacy = withConflation({
    detected: true,
    otherNames: ["EXST-1 (a protein marker)"],
    engineQuote: "It is unrelated to EXST-1, a protein marker that shares the initials.",
  });
  // An answer that could not tell, whose one other is a credential.
  const CREDENTIAL = "Example Studio Certified (a design credential offered by a trade body)";
  const unsureCredential = withConflation({
    detected: true,
    settled: false,
    otherNames: [CREDENTIAL],
    engineQuote: "I can't tell which Example Studio you mean.",
  });

  it.each(surfaces)(
    "%s: shows no collision block when the answer described only itself",
    (_l, render) => {
      expect(render(onlyItself)).not.toContain(HEADING);
      expect(render(onlyItself)).not.toContain(COLLISION_HEADING);
    },
  );

  it.each(surfaces)(
    "%s: shows no collision block when the answer settled which one",
    (_l, render) => {
      for (const r of [setApart, legacy]) {
        expect(render(r)).not.toContain(HEADING);
        expect(render(r)).not.toContain("EXST-1");
      }
    },
  );

  it("neither leads on it nor makes it Fix 1 unless the answer was unsure", () => {
    for (const r of [onlyItself, setApart, legacy]) {
      expect(headlineFinding(toReportView(r)).kind).not.toBe("name-collision");
      expect(fixTitles(r)).not.toContainEqual(expect.stringContaining("Say which"));
    }
    expect(headlineFinding(toReportView(unsureCredential)).kind).toBe("name-collision");
    expect(fixTitles(unsureCredential)[0]).toContain(`Say which ${WHO}`);
  });

  it.each(surfaces)(
    "%s: names a credential as the answer did, and never calls it a business",
    (_l, render) => {
      const text = render(unsureCredential);
      // The block alone: the rest of the page has its own uses of the word
      // ("your business details in structured data").
      const block = text.slice(text.indexOf(HEADING), text.indexOf("The remedy is"));
      expect(block).toContain(HEADING);
      expect(block).toContain(CREDENTIAL);
      expect(block).not.toMatch(/\bbusiness(es)?\b/i);
    },
  );

  it("never calls the others businesses in the lead finding", () => {
    const h = headlineFinding(toReportView(unsureCredential)).text;
    expect(h).toContain(`not sure which ${WHO} you are`);
    expect(h).not.toMatch(/\bbusiness(es)?\b/i);
  });

  it("lists the block's two lines for the editor, and honours both on screen and in print", () => {
    const view = toReportView(unsureCredential);
    const targets = editableTargets(view, unsureCredential);
    const heading = targets.find((t) => t.key === "composed:collision.heading");
    const detail = targets.find((t) => t.key === "composed:collision.detail");
    expect(heading?.text).toBe(HEADING);
    expect(detail?.text).toContain(CREDENTIAL);
    const overrides = {
      "composed:collision.heading": { original: HEADING, text: "EDITED-HEADING" },
      "composed:collision.detail": { original: detail!.text, text: "EDITED-DETAIL" },
    };
    const screen = seen(renderText(sourceCheck, { view: { ...view, overrides } }));
    const print = seen(renderText(printSheet, { data: { report: unsureCredential, overrides } }));
    for (const text of [screen, print]) {
      expect(text).toContain("EDITED-HEADING");
      expect(text).toContain("EDITED-DETAIL");
      expect(text).not.toContain(CREDENTIAL);
    }
    // An override recorded against other generated words is withheld.
    const stale = {
      "composed:collision.heading": { original: "SOMETHING ELSE", text: "STALE-EDIT" },
    };
    expect(seen(renderText(sourceCheck, { view: { ...view, overrides: stale } }))).not.toContain(
      "STALE-EDIT",
    );
  });

  it("does not put 'business' in the block when the report has no name on record", () => {
    const anon = { ...unsureCredential, businessName: null } as AuditReport;
    const b = collisionBlock(toReportView(anon))!;
    expect(b.heading).toBe("The assistant is not sure which one you are");
    expect(`${b.heading} ${b.detail}`).not.toMatch(/\bbusiness(es)?\b/i);
  });

  it("lets the report's editor reword the block, per report", () => {
    const view = toReportView(unsureCredential);
    const generated = renderText(sourceCheck, { view });
    expect(seen(generated)).toContain(HEADING);
    const edited = {
      ...view,
      overrides: {
        "composed:collision.heading": { original: HEADING, text: "EDITED-HEADING" },
      },
    };
    expect(seen(renderText(sourceCheck, { view: edited }))).toContain("EDITED-HEADING");
  });
});

// W3 review round 1. A crawl with pages and a selection (the shape the new
// crawl stores), one of them failed (neither extract), so the count is read
// from the pages and the site's count from its sitemap.
const READ_CRAWL = {
  ok: true,
  data: {
    ...allPass.crawl.data,
    pages: [
      { url: "https://example.test/", raw: {}, rendered: null },
      { url: "https://example.test/services", raw: {}, rendered: null },
      { url: "https://example.test/about", raw: null, rendered: {} },
      { url: "https://example.test/gone", raw: null, rendered: null },
    ],
    sitemap: { present: true, urlCount: 95, truncated: false },
    selection: { pagesConsidered: 40 },
  },
};
const READ: AuditReport = { ...RICH, crawl: READ_CRAWL as AuditReport["crawl"] };
const UNKNOWN_GOAL: AuditReport = {
  ...READ,
  goalFit: {
    ok: true,
    data: { goal: "unknown", source: "operator", requirements: [] },
  } as AuditReport["goalFit"],
};

describe("the print sheet carries the denominator", () => {
  it("a goal-unknown report says what it read, never 'every page'", () => {
    const text = seen(printed(UNKNOWN_GOAL));
    expect(text).toContain("We read three of your 95 pages and could not tell what");
    expect(text).not.toContain("We read every page");
  });

  it("a goal-unknown report with no crawl says 'your pages', never 'every page'", () => {
    const text = seen(printed({ ...RICH, goalFit: UNKNOWN_GOAL.goalFit }));
    expect(text).toContain("We read your pages and could not tell what");
    expect(text).not.toContain("We read every page");
  });

  it("a missing goal requirement says where it looked, not 'Not on the site' alone", () => {
    const goalFit = (
      ALL_PASS_REPORT as unknown as { goalFit: { data: { requirements: { status: string }[] } } }
    ).goalFit.data;
    const missing: AuditReport = {
      ...READ,
      goalFit: {
        ok: true,
        data: {
          ...goalFit,
          requirements: goalFit.requirements.map((r, i) =>
            i === 0 ? { ...r, status: "missing" } : r,
          ),
        },
      } as AuditReport["goalFit"],
    };
    const text = seen(printed(missing));
    expect(text).toContain("Not in the three of your 95 pages we read");
    expect(text).not.toContain("Not on the site");
  });

  it("a row whose page was unread is labelled unclear, not 'not measured', once it has a notFound", () => {
    const withNotFound = {
      ...READ,
      analyze: {
        ok: true,
        data: {
          ...allPass.analyze.data,
          buyerQuestions: allPass.analyze.data.buyerQuestions.map((q, i) =>
            i === 0
              ? {
                  ...q,
                  answered: "unknown",
                  evidence: null,
                  notFound: { term: "pricing", page: "https://example.test/services" },
                }
              : q,
          ),
        },
      },
    } as unknown as AuditReport;
    const text = seen(printed(withNotFound));
    expect(text).toContain("Unclear");
    expect(text).toContain("though “pricing” appears on /services");
  });
});

// W3 review round 2. The components themselves, rendered: the GoalFit wiring
// (the verdict and row carry the count), its unknown-goal line, and the
// source-check line about unsourced claims, on the web and in print.
describe("the rendered absences carry their denominator", () => {
  const goalData = (
    ALL_PASS_REPORT as unknown as {
      goalFit: { data: { requirements: { status: string }[] } & Record<string, unknown> };
    }
  ).goalFit.data;
  const withMissingFirst: AuditReport = {
    ...READ,
    goalFit: {
      ok: true,
      data: {
        ...goalData,
        requirements: goalData.requirements.map((r, i) =>
          i === 0 ? { ...r, status: "missing" } : r,
        ),
      },
    } as AuditReport["goalFit"],
  };
  const gfText = (report: AuditReport): string =>
    seen(renderText(goalFit, { view: toReportView(report) }));

  it("a missing goal row and the verdict above it both say what was read", () => {
    const text = gfText(withMissingFirst);
    expect(text).toContain("Not in the three of your 95 pages we read");
    expect(text).not.toContain("Not on the site");
    expect(text).toMatch(
      /One of the \w+ things it needs is not in place in the three of your 95 pages we read\./,
    );
  });

  it("a goal-unknown line says how much was read, never 'every page'", () => {
    const text = gfText(UNKNOWN_GOAL);
    expect(text).toContain("We read three of your 95 pages and could not tell what");
    expect(text).not.toContain("every page");
  });

  it("a goal-unknown line over zero pages read claims no reading", () => {
    const text = gfText({
      ...UNKNOWN_GOAL,
      crawl: { ok: true, data: { ...READ_CRAWL.data, pages: [] } } as AuditReport["crawl"],
    });
    expect(text).toContain("could not tell what");
    expect(text).not.toMatch(/\bzero\b|We read/);
  });

  it("the unsourced-claims line says which pages it rests on, web and print", () => {
    const line =
      "These are claims that seem not to be sourced from your site, in the three of your 95 pages we read.";
    expect(seen(renderText(sourceCheck, { view: toReportView(READ) }))).toContain(line);
    expect(seen(printed(READ))).toContain(line);
  });
});

// W3 review round 3. The rendered surfaces, web and print, each red before its fix.
describe("review round 3: the rendered denominators agree and a zero-page read claims no absence", () => {
  // Finding 1: the crawl read three pages of 95, and the source check read two.
  // The clause and the footnote must both say two, never the crawl's three.
  const TWO_CHECKED: AuditReport = {
    ...READ,
    accuracy: {
      ok: true,
      data: {
        ...(READ.accuracy as unknown as { data: object }).data,
        pagesRead: 2,
        pagesTotal: 4,
      },
    } as unknown as AuditReport["accuracy"],
  };
  const twoView = toReportView(TWO_CHECKED);

  it("the web source check says the count it read, in the clause and the footnote alike", () => {
    const text = seen(renderText(sourceCheck, { view: twoView }));
    expect(text).toContain("in the two of your 95 pages we read");
    expect(text).toContain("We read two of your 95 pages for this check.");
    expect(text).not.toContain("in the three of your 95 pages we read");
  });

  it("the print source check says the count it read, in the clause and the footnote alike", () => {
    const text = seen(printed(TWO_CHECKED));
    expect(text).toContain("in the two of your 95 pages we read");
    expect(text).toContain("We read two of your 95 pages for this check.");
    expect(text).not.toContain("in the three of your 95 pages we read");
  });

  // Finding 4: a goal set over zero pages read. Maintenance marks every requirement
  // missing, and no surface may call that absence.
  const ZERO_CRAWL = {
    ok: true,
    data: {
      ...allPass.crawl.data,
      pages: [{ url: "https://example.test/a", raw: null, rendered: null }],
      sitemap: { present: true, urlCount: 95, truncated: false },
      selection: { pagesConsidered: 40 },
    },
  };
  const ALL_MISSING: AuditReport = {
    ...READ,
    crawl: ZERO_CRAWL as AuditReport["crawl"],
    goalFit: {
      ok: true,
      data: {
        ...allPass.goalFit.data,
        requirements: (allPass.goalFit.data.requirements as { status: string }[]).map((r) => ({
          ...r,
          status: "missing",
        })),
      },
    } as AuditReport["goalFit"],
  };
  const ZERO_READ = "We could not read any of your pages";

  it("the web goal verdict and rows say we could not check, not that the things are absent", () => {
    const text = seen(renderText(goalFit, { view: toReportView(ALL_MISSING) }));
    expect(text).toContain(ZERO_READ);
    expect(text).not.toContain("None of what it needs");
    expect(text).not.toContain("Not on the site");
    expect(text).not.toMatch(/not in place/);
    expect(text).toContain("Could not check");
  });

  it("the print sheet's rows and headline say we could not check, not that the things are absent", () => {
    // RICH carries a name collision, which outranks the goal in the headline, so the
    // headline is read from the all-pass report with the zero-page crawl and goal.
    const text = seen(
      printed({
        ...ALL_PASS_REPORT,
        crawl: ZERO_CRAWL,
        goalFit: ALL_MISSING.goalFit,
      } as AuditReport),
    );
    expect(text).toContain(ZERO_READ);
    expect(text).not.toContain("Not on the site");
    expect(text).not.toMatch(/four of the four|not in place/);
    expect(text).toContain("Could not check");
  });
});
