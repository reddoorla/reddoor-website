import { healthRows, type HealthRow } from "./health";
import {
  completeOf,
  inPagesRead,
  inSourceCheckPages,
  numberWord,
  pagesReadPhrase,
  phraseOf,
  readNothing,
  sourceCheckDenominator,
} from "./pages-read";
import {
  GOAL_LABELS,
  goalVerdict,
  nameUnsettled,
  sourceCheckMeasured,
  stageFailed,
  STAGE_LABEL,
  confirmedWithPassage,
  contradictedRows,
  heldBack,
  notSourcedFromSite,
  hasOldRows,
  withheldContradictionKind,
  textWithheld,
  withheldTopicsIn,
  type BuyerQuestion,
  type Fix,
  type ReportView,
  type StageKey,
} from "./model";
import { composed } from "./overrides";
import { displayQuote } from "./quote";

/**
 * The narrative layer: one sentence the page leads with, and one list of
 * everything that passed.
 *
 * Both are pure functions of the view, and both are deterministic on purpose.
 * The headline used to be whichever finding a section happened to print first,
 * which on the first real run led with the AI being right about us — true,
 * reassuring, and the least useful thing on the page. The priority below is
 * fixed and written down, so the headline is always the finding a reader
 * would most regret not knowing, in the order a reader would rank them.
 *
 * Honesty rules carried over from the rest of the report: an unmeasured stage
 * is never a pass, an absent statement is never called wrong (the assistant
 * may be right about something the site never says), and nothing here
 * predicts what an engine will do.
 */
export type HeadlineKind =
  | "crawlers-blocked"
  | "name-collision"
  | "goal-unknown"
  | "goal-missing"
  | "contradicted"
  | "withheld-contradiction"
  | "unanswered"
  | "partial"
  | "site-check"
  | "all-clear"
  | "incomplete"
  | "unmeasured"
  | "accuracy-rerun";

export type Headline = { kind: HeadlineKind; text: string };

/** R8 §2. What the accuracy section prints, instead of its statements, for a report
 *  with a stored row that has no subject. The headline says the same. */
export const RERUN_SENTENCE = "We need to re-run this check for your report. Ask us for it.";
/** R9 §3. The headline's sentence for the same case. Not the section's: the two are
 *  one fact said twice, and the editor offers the headline as its own line. */
const HEADLINE_RERUN =
  "We need to re-run the check of what AI assistants say about you. Ask us for it.";

/** W1. The stages an all-clear stands on: the reading of the site, the AI
 *  answers, and the check of what those answers say. */
// W1 review round 3: `checks` too. When the page checks fail, the producer
// writes analyze as "skipped — the checks stage failed", one of its deliberate
// skips, so without `checks` here a site nobody read still "checked out".
const ALL_CLEAR_NEEDS: StageKey[] = ["checks", "analyze", "probes", "accuracy"];

export { inPagesRead, inSourceCheckPages, numberWord, pagesReadPhrase, readNothing };

/** The line a goal's verdict prints. Over zero pages read it says we could not
 *  look, never that the things it needs are absent. */
export function goalVerdictLine(view: ReportView, missing: number, judged: number): string {
  if (readNothing(view))
    return "We could not read any of your pages, so we could not check what it needs to do that.";
  return goalVerdict(missing, judged, inPagesRead(view));
}

/** The lead of the goal sentence: "As far as we can tell from reading it" claims a
 *  reading, so over zero pages read it drops the claim to "As far as we can tell". */
export function goalInferenceLead(view: ReportView): string {
  return readNothing(view) ? "As far as we can tell" : "As far as we can tell from reading it";
}

/** The tag on a missing goal requirement: where we looked, or that we could not look. */
export function absenceTag(view: ReportView): string {
  return readNothing(view) ? "Could not check" : `Not ${inPagesRead(view) ?? "on the site"}`;
}

/** The lead of the unsourced-claims line: the pages the check read, or, when it
 *  read none, that no page could be read for this check (as its footnote says). */
export function unsourcedLead(view: ReportView): string {
  const clause = inSourceCheckPages(view);
  return clause ? `, ${clause}` : ", though no page could be read for this check";
}

/**
 * The source check's closing line, on the web and in print. It used to end
 * "Nothing above is reported as missing from your site on the strength of
 * pages we did not read", printed beside "absent" verdicts that rested on 20
 * of 95 pages (the audit-system review, BR-07). It states the count the check
 * read, against the site's, the same count the clause above it carries.
 */
export function sourceCheckFootnote(view: ReportView): string | null {
  const acc = view.accuracy;
  const d = sourceCheckDenominator(view);
  if (!acc || !d) return null;
  if (d.read < 1)
    return "No page of your site could be read for this check. A statement listed above may be on a page we did not read.";
  const hedge = "A statement listed above may be on a page we did not read.";
  // The site total is unknown: the count is against the pages the crawl took.
  if (d.site === null)
    return `We read ${numberWord(d.read)} of the ${numberWord(acc.pagesTotal)} pages we crawled for this check. ${hedge}`;
  // Every page of the site was read, by a sitemap that is the whole of it: the
  // hedge would say a page was missed that was not. Anything less keeps it.
  if (completeOf(d)) return `We read ${phraseOf(d)} for this check.`;
  return `We read ${phraseOf(d)} for this check. ${hedge}`;
}

/** The third column of the buyer-question table: the receipt for a verdict,
 *  and for an absence, where we looked. Shared by the web and print reports. */
export function questionReceipt(view: ReportView, q: BuyerQuestion): string {
  if (q.evidence) return `“${q.evidence}”`;
  const where = inPagesRead(view);
  if (q.answered === "unknown" && q.notFound) {
    let path = q.notFound.page;
    let pathname: string | null = null;
    try {
      pathname = new URL(q.notFound.page).pathname;
    } catch {
      // Not a URL: keep the address as stored.
    }
    if (pathname === "/") path = "your home page";
    else if (pathname !== null) {
      // A malformed escape ("%-off") cannot decode: the raw path is still the page.
      try {
        path = decodeURIComponent(pathname);
      } catch {
        path = pathname;
      }
    }
    return `no direct answer found${where ? ` ${where}` : ""}, though “${q.notFound.term}” appears on ${path}`;
  }
  if (q.answered === "unknown") return "not judged on this audit";
  if (q.answered === "no" && readNothing(view))
    return "we could not read any of your pages, so we could not check";
  if (q.answered === "no" && where) return `not found ${where}`;
  return "no passage an assistant could quote";
}

/** The "On your site" label, shared by the web and print question tables.
 *  "Unclear" is a found-but-unread answer, not a measured one. */
export const ANSWERED_LABEL = {
  yes: "Yes",
  partial: "Partial",
  no: "No",
  unknown: "Not measured",
} as const;

export function answerLabel(q: BuyerQuestion, view?: ReportView): string {
  // Over zero pages read a "no" is not a finding: we never looked.
  if (q.answered === "no" && view && readNothing(view)) return ANSWERED_LABEL.unknown;
  return q.answered === "unknown" && q.notFound ? "Unclear" : ANSWERED_LABEL[q.answered];
}

/** "a, b and c" — a list a sentence can carry. */
function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/**
 * First letter down, trailing full stop or question mark off, so a label or a
 * question can sit inside a sentence of ours.
 *
 * TWO LEADING CAPITALS ARE LEFT ALONE. The labels and questions this repo
 * generates are curated to survive that lowercasing. An operator's override is
 * not, and arbitrary operator wording is the whole point of the override
 * layer — an edited health-row label reaches here through the headline's
 * `site-check` branch, where "HTTPS is not enforced" came out as "hTTPS is not
 * enforced". Two capitals in a row is an acronym (HTTPS, SSL, DNS, URL) rather
 * than an ordinary word, so leaving it alone is safe, and it reads better on
 * the generated labels too.
 *
 * What this does NOT fix, deliberately: a SINGLE leading capital is genuinely
 * ambiguous. "Acme Co pages are broken" still becomes "acme Co pages are
 * broken" — correct for an ordinary sentence-initial word, wrong for a proper
 * noun. This function cannot tell the two apart and should not pretend to.
 */
function inline(text: string): string {
  const t = text.trim().replace(/[.?]$/, "");
  if (/^\p{Lu}\p{Lu}/u.test(t)) return t;
  return t.charAt(0).toLowerCase() + t.slice(1);
}

function headlineFindingGenerated(view: ReportView): Headline {
  const who = view.businessName ?? "your business";
  const reach = view.crawlerReach;
  const acc = view.accuracy;
  const fit = view.goalFit;
  const rows = healthRows(view);
  const tally = view.questionTally;

  if (reach?.measured && reach.blocked.length > 0) {
    return {
      kind: "crawlers-blocked",
      text:
        `Your robots.txt turns away ${joinList(reach.blocked)}. ` +
        `Nothing else in this report can help until that changes.`,
    };
  }

  if (acc && nameUnsettled(acc)) {
    // What the others are is the answer's to say: a stored one's were a cancer
    // biomarker and a billing credential. So no noun of ours is put on them.
    const n = acc.conflation.otherNames.length;
    const others = n
      ? ` It also described ${numberWord(n)} ${n === 1 ? "other" : "others"} with a similar name.`
      : "";
    return {
      kind: "name-collision",
      text: `Asked about you by name, the assistant is not sure which ${who} you are.${others}`,
    };
  }

  if (fit?.goal === "unknown") {
    return {
      kind: "goal-unknown",
      text: readNothing(view)
        ? `We could not read any of your pages, so we could not tell what ${who} wants a visitor to do.`
        : `We read ${pagesReadPhrase(view) ?? "your pages"} and could not tell what ${who} wants a visitor to do.`,
    };
  }

  if (fit) {
    const judged = fit.requirements.filter((r) => r.status !== "unmeasured");
    const missing = judged.filter((r) => r.status === "missing");
    if (missing.length > 0 && readNothing(view)) {
      return {
        kind: "goal-missing",
        text:
          `We could not read any of your pages, so we could not check whether your site is built to get a visitor ` +
          `to ${GOAL_LABELS[fit.goal] ?? fit.goal}. We could not check these things it needs to do that: ` +
          `${joinList(missing.map((r) => inline(r.label)))}.`,
      };
    }
    if (missing.length > 0) {
      const count =
        missing.length === 1
          ? `one of the ${numberWord(judged.length)} things that needs is`
          : `${numberWord(missing.length)} of the ${numberWord(judged.length)} things that needs are`;
      return {
        kind: "goal-missing",
        text:
          `Your site is built to get a visitor to ${GOAL_LABELS[fit.goal] ?? fit.goal}, and ${count} ` +
          `not in place${inPagesRead(view) ? ` ${inPagesRead(view)}` : ""}: ${joinList(missing.map((r) => inline(r.label)))}.`,
      };
    }
  }

  // The assistant's own words, never our paraphrase of them, and only a
  // statement about this business on a topic we print (W2).
  const contradicted = contradictedRows(view)[0];
  if (contradicted) {
    return {
      kind: "contradicted",
      text: `The assistant says “${displayQuote(contradicted.engineQuote)}”, and your own site says otherwise.`,
    };
  }

  const judgedQuestions = tally.yes + tally.partial + tally.no;
  if (tally.no > 0) {
    const missing = view.buyerQuestions
      .filter((q) => q.answered === "no")
      .map((q) => inline(q.question));
    if (readNothing(view))
      return {
        kind: "unanswered",
        text:
          "We could not read any of your pages, so we could not check whether your site answers the questions " +
          `buyers ask first: ${joinList(missing)}.`,
      };
    return {
      kind: "unanswered",
      text:
        `Your site does not answer ${numberWord(tally.no)} of the ${numberWord(judgedQuestions)} questions ` +
        `buyers ask first${inPagesRead(view) ? `, ${inPagesRead(view)}` : ""}: ${joinList(missing)}.`,
    };
  }

  if (tally.partial > 0) {
    const partial = view.buyerQuestions
      .filter((q) => q.answered === "partial")
      .map((q) => inline(q.question));
    return {
      kind: "partial",
      text:
        `Your site answers all ${numberWord(judgedQuestions)} questions buyers ask first, but ` +
        `${numberWord(tally.partial)} of them only in passing: ${joinList(partial)}.`,
    };
  }

  // A statement the site does not make is deliberately NOT a finding. The
  // engine may be right about something the site never says — a Texas
  // registration, a revenue figure — and "your site does not say this" about a
  // true fact reads as an accusation. The page shows who was read instead.

  const problems = rows.filter((r) => r.alert);
  if (problems.length > 0) {
    return {
      kind: "site-check",
      text:
        `${numberWord(problems.length).replace(/^./, (c) => c.toUpperCase())} of the ${rows.length} checks on ` +
        `whether your site works ${problems.length === 1 ? "is" : "are"} worth your attention: ` +
        `${joinList(problems.map((r) => inline(r.label)))}.`,
    };
  }

  // All clear is a claim, so it needs something to have been measured. A
  // report where every stage failed has nothing to be clear about.
  const measuredAnything = Boolean(acc) || Boolean(fit) || rows.length > 0 || judgedQuestions > 0;
  if (!measuredAnything) {
    return {
      kind: "unmeasured",
      text:
        "Most of this audit could not run, so there is little here to report. " +
        "That is a gap in our measurement, not a finding about your site.",
    };
  }

  // W1 (B-03): "checks out" is a claim about the whole audit, so it needs the
  // parts that read the site and the AI answers to have run. Eight stored
  // reports led with it while their analysis had failed (an API usage limit),
  // five with no AI answers behind them at all. Say which parts failed
  // instead: "ran and failed", never "did not run" (the distinction #893 drew).
  const missingParts = ALL_CLEAR_NEEDS.filter((k) => stageFailed(view, k));
  if (missingParts.length > 0) {
    const failed = `Part of this audit failed before it finished: ${joinList(missingParts.map((k) => STAGE_LABEL[k]))}.`;
    // R9 §3: an old-row report has no all-clear to give, so the clause that says
    // nothing measured needs attention is dropped with it.
    // R10 §2: nor does a report holding a contradiction about the prospect, withheld
    // or printed. "Nothing we measured" would say the contradiction is fine.
    const contradictionHeld =
      withheldContradictionKind(view) !== null || contradictedRows(view).length > 0;
    return {
      kind: "incomplete",
      text:
        hasOldRows(view) || contradictionHeld
          ? `${failed} Without those parts this is not a clean bill of health.`
          : `${failed} Nothing we measured needs your attention, but without those parts this is not a clean bill of health.`,
    };
  }

  // R1 fix 6: a contradiction about this business that the page withholds is
  // not a clean bill of health, and the all-clear below would say it is.
  // R3 fix 7: a contradiction we could not quote has its own wording, not the
  // topic's: there is no topic we have not checked, only words we could not
  // quote exactly.
  // R8 §2: a report with an old row draws nothing from its accuracy rows, not even
  // the all-clear below; it says the check must be run again. R9 §3 nit 5: only
  // when the check was measured, so an unread check falls through as it always did.
  if (hasOldRows(view) && sourceCheckMeasured(view)) {
    return { kind: "accuracy-rerun", text: HEADLINE_RERUN };
  }
  const withheld = withheldContradictionKind(view);
  if (withheld === "unquoted") {
    return {
      kind: "withheld-contradiction",
      text:
        "The assistant said something about you that your own site contradicts, in words we could not quote exactly. " +
        "Ask us for it.",
    };
  }
  if (withheld === "withheld") {
    return {
      kind: "withheld-contradiction",
      text:
        "The assistant said something about you that your own site contradicts, on a topic we have not checked here. " +
        "Ask us for it.",
    };
  }
  // R4 fix 3: a statement that also describes another business is not a topic
  // we have not checked; it is a sentence we will not repeat in full.
  if (withheld === "mixed") {
    return {
      kind: "withheld-contradiction",
      text:
        "The assistant said something about you that your own site contradicts, in a sentence that also describes another business, " +
        "so we have not repeated it here. Ask us for it.",
    };
  }

  return {
    kind: "all-clear",
    text:
      "Everything we can measure on your site checks out. " +
      "What follows is where you stand in AI answers, and a few things worth knowing.",
  };
}

/**
 * The headline as the reader sees it: generated, then the operator's wording
 * if they wrote one.
 *
 * The `kind` is deliberately NOT overridable. It is not copy — it decides
 * which branch of the report renders and which section the hero points at. An
 * operator rewording the sentence must not silently move the reader into a
 * different part of the document, so the edit reaches the text and stops
 * there.
 */
export function headlineFinding(view: ReportView): Headline {
  const h = headlineFindingGenerated(view);
  return { ...h, text: composed(view.overrides, "composed:headlineFinding", h.text) };
}

export type PassGroup = { title: string; items: string[] };

/**
 * Everything that passed, grouped the way the page is, one line each.
 *
 * The page prints findings and nothing else; a reader who wants to know what
 * was checked and came back clean opens this. The lines are receipts for
 * breadth, not findings, so they are terse on purpose.
 */
function passesGenerated(view: ReportView): PassGroup[] {
  const acc = view.accuracy;
  const reach = view.crawlerReach;
  const rows = healthRows(view);

  const ai: string[] = [];
  if (acc) {
    // R6 fix 1: only a confirmed statement that prints a site passage is a pass
    // with a passage to name; the verb agrees with the count.
    const withPassage = confirmedWithPassage(view).length;
    if (withPassage > 0) {
      ai.push(
        `${numberWord(withPassage).replace(/^./, (c) => c.toUpperCase())} ` +
          `${withPassage === 1 ? "statement" : "statements"} the assistant made ` +
          `${withPassage === 1 ? "matches" : "match"} a passage on your own site`,
      );
    }
    // Knowing who you are is not a pass when it also thought you were someone else.
    if (view.brandedRecognized === true && !nameUnsettled(acc)) {
      ai.push("Asked about you by name, the assistant knew who you are");
    }
  }

  const works: string[] = [];
  if (reach?.measured && reach.blocked.length === 0) {
    works.push(
      reach.checked > 0
        ? `Your robots.txt turns away none of the ${reach.checked} AI crawlers we checked`
        : "Your robots.txt turns away no AI crawler we checked",
    );
  }
  for (const row of rows) if (!row.alert) works.push(`${row.label}: ${row.value}`);

  const job = (view.goalFit?.requirements ?? [])
    .filter((r) => r.status === "met")
    .map((r) => (r.evidence ? `${r.label} — ${r.evidence}` : r.label));

  const learn = view.buyerQuestions.filter((q) => q.answered === "yes").map((q) => q.question);

  return [
    { title: "What AI is saying about you", items: ai },
    { title: "Does it work", items: works },
    { title: "Does your site do its job", items: job },
    { title: "What buyers can learn from your site", items: learn },
  ].filter((g) => g.items.length > 0);
}

/**
 * The passes, each line offered to the operator by position.
 *
 * Positional keys, for the reason the module doc in `overrides.ts` gives: a
 * stored audit never changes, so the list a key was written against is the
 * list it is read against. Groups with no items are already dropped by the
 * generator, so the indices here are the indices the page renders.
 */
export function passes(view: ReportView): PassGroup[] {
  return passesGenerated(view).map((g, i) => ({
    title: composed(view.overrides, `composed:passes[${i}].title`, g.title),
    items: g.items.map((item, j) =>
      composed(view.overrides, `composed:passes[${i}].items[${j}]`, item),
    ),
  }));
}

export function passCount(view: ReportView): number {
  return passes(view).reduce((n, g) => n + g.items.length, 0);
}

/** The engine's quote as the reader sees it. Defined in `quote.ts`, which
 *  `model.ts` and `overrides.ts` also read; re-exported here for the views. */
export { displayQuote };

/**
 * The remedy for a name collision, as a fix in the list rather than an aside.
 *
 * The collision block used to carry its own three-step "what to do about it",
 * which broke the narrative: the reader was handed a plan in the middle of
 * the findings and then met the real plan a screen later. One fix, first in
 * the list, marked measured because it follows from a check rather than from
 * the model's judgement.
 */
function collisionFixGenerated(view: ReportView): Fix | null {
  const acc = view.accuracy;
  if (!nameUnsettled(acc) && view.namesake === null) return null;
  const who = view.businessName ?? "your business";
  return {
    title: `Say which ${who} you are, in one sentence, on your own pages`,
    why:
      "Put the full name, the place and the work in one sentence at the top of the home page and the " +
      "About page, and in both page titles — that is the sentence an assistant quotes when it has to " +
      "say which one you are. Make the profiles it read instead say the same sentence. Then mark the " +
      "organization up: a schema.org Organization block with the name, the address and links to the " +
      "profiles you own, so the connections are stated rather than guessed.",
    impact: "high",
    effort: "low",
    tier: "content",
    origin: "measured",
  };
}

/** The name-collision block under "What AI is saying about you": its heading,
 *  and, when the branded answer did not settle which one this business is,
 *  one sentence naming what else it described, in the answer's own words. */
export type CollisionBlock = { heading: string; detail: string | null };

/**
 * The other names the collision block may print. R3 fix 5: a name whose text
 * carries a withheld topic (another firm's rating, in its own words) keeps only
 * the part before " (", which is the name.
 */
export function collisionNames(view: ReportView): string[] {
  return (view.accuracy?.conflation.otherNames ?? [])
    .map((n) => bareOtherName(n))
    .filter((n) => n !== "");
}

/** The name alone, for a name that carries a withheld topic. R4 fix 4: cut at
 *  " (" first; if the rest still carries one, cut at the first ",", " —", " - "
 *  or " which "; if that still does, the block names no firm at all. */
function bareOtherName(n: string): string {
  if (!textWithheld(n)) return n;
  const head = (n.split(" (")[0] ?? "").trim();
  if (!carriesTopic(head)) return head;
  for (const cut of [",", " —", " - ", " which "]) {
    const part = (head.split(cut)[0] ?? "").trim();
    if (part !== "" && part !== head && !carriesTopic(part)) return part;
  }
  return "another business";
}

/** A withheld topic that is more than a legal form. "Ltd", "Inc" and "LLC" are
 *  part of a firm's name, not a claim about it, so a name whose only topic is a
 *  legal form still prints (R3 fix 5's name-only rule). R5 fix 4: every topic the
 *  text carries is checked, not the first, so "Inc., owned by Dana Reyes" counts. */
function carriesTopic(s: string): boolean {
  return withheldTopicsIn(s).some((topic) => topic !== "legal_entity");
}

/**
 * The assistant's quote for the collision block, or null. Withheld when it
 * carries a withheld topic (R3 fix 5): the block then prints no quote line.
 * Withheld too when it names nobody, or asks: "so you can tell me if one of
 * these is the one you mean" is a piece of a question, not a statement (#399).
 */
export function collisionQuote(view: ReportView): string | null {
  if (!nameUnsettled(view.accuracy)) return null;
  const quote = view.accuracy?.conflation.engineQuote;
  if (typeof quote !== "string" || quote.trim() === "" || textWithheld(quote)) return null;
  const said = displayQuote(quote);
  if (said.includes("?") || !namesSomeone(view, said)) return null;
  return quote;
}

/** Does this text hold one of the names, or the first word of this business's
 *  own ("Reddoor" of "Reddoor Creative")? The first word alone counts only as
 *  the name writes it: "One Medical" is not named by "one of these". */
function namesSomeone(view: ReportView, text: string): boolean {
  const words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== "");
  const own = view.businessName ?? "";
  const first = words(own).find((w) => !["the", "a", "an"].includes(w.toLowerCase()));
  if (first !== undefined && words(text).includes(first)) return true;
  const said = ` ${words(text).join(" ").toLowerCase()} `;
  return [own, ...(view.accuracy?.conflation.otherNames ?? [])]
    .map((n) => words(n.split(" (")[0]!).join(" ").toLowerCase())
    .some((n) => n !== "" && said.includes(` ${n} `));
}

function collisionBlockGenerated(view: ReportView): CollisionBlock | null {
  const unsure = nameUnsettled(view.accuracy);
  if (!unsure && view.namesake === null) return null;
  if (!unsure) return { heading: "Someone else is answering to your name", detail: null };
  // With no name on record, "which your business you are" is not a sentence,
  // and "business" is the one word this block must not supply.
  const name = view.businessName;
  const names = collisionNames(view);
  // R6 fix 8: a name that already ends in a full stop ("Inc.") takes no second one.
  const listed = joinList(names);
  const described = names.length
    ? `Asked about you by name, it also described ${listed}${listed.endsWith(".") ? "" : "."}`
    : "Asked about you by name, it could not say which one you are.";
  return {
    heading: name
      ? `The assistant is not sure which ${name} you are`
      : "The assistant is not sure which one you are",
    detail:
      `${described} Until your own pages make the name, the place and the work unambiguous, ` +
      `anything it says about ${name ? `“${name}”` : "you"} may be about someone else.`,
  };
}

/** The collision block, with the operator's wording where they wrote one. The
 *  screen report and the print sheet both read it here, so they cannot word
 *  it differently. */
export function collisionBlock(view: ReportView): CollisionBlock | null {
  const b = collisionBlockGenerated(view);
  if (!b) return null;
  return {
    heading: composed(view.overrides, "composed:collision.heading", b.heading),
    detail:
      b.detail === null ? null : composed(view.overrides, "composed:collision.detail", b.detail),
  };
}

/** The collision fix, with the operator's wording where they wrote one. Only
 *  the two strings a reader sees are editable; impact, effort and tier drive
 *  the ordering of the list rather than its copy. */
export function collisionFix(view: ReportView): Fix | null {
  const f = collisionFixGenerated(view);
  if (!f) return null;
  return {
    ...f,
    title: composed(view.overrides, "composed:collisionFix.title", f.title),
    why: composed(view.overrides, "composed:collisionFix.why", f.why),
  };
}

/**
 * A fix for every check under "Does it work" that came back with a finding.
 *
 * The audit writes measured fixes for some of these (a plain-text phone, a
 * broken link) and not others (a stale year, a page outside the template), and
 * it suppresses its own phone fix whenever the goal checklist judged the phone
 * — a row that reads "met" when any one number is tappable. So a finding could
 * alert two sections above the list and never reach it, which is exactly what
 * the first real report did. The rule now lives here, on the rendered rows:
 * alert → fix, one for one, unless the audit's own list already carries it.
 * Renderer-side, so every stored report gets it without a re-run.
 *
 * The reasoning on each fix is the row's own detail, after one sentence on
 * what to do — so the finding and its fix cannot drift apart.
 */
type HealthFixSpec = {
  title: (row: HealthRow, view: ReportView) => string;
  /** What to do, in a sentence. The row's detail follows it as the why. */
  what: string;
  impact: Fix["impact"];
  effort: Fix["effort"];
  tier: Fix["tier"];
  /** The title of a fix the audit may already have written for the same
   *  finding — one match and this row writes nothing. */
  covers: RegExp;
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const HEALTH_FIXES: Record<string, HealthFixSpec> = {
  https: {
    title: () => "Redirect plain http to your secure site",
    what: "One redirect rule at the host: every http:// address should land on its https:// twin.",
    impact: "high",
    effort: "low",
    tier: "technical",
    covers: /plain http|https/i,
  },
  host: {
    title: (_, view) =>
      `Make ${view.basics?.hostVariant.host ?? "the other spelling of your address"} land on your site`,
    what:
      "Point the other spelling of your address at this one with a redirect, so both end up in the " +
      "same place.",
    impact: "high",
    effort: "low",
    tier: "technical",
    covers: /\bwww\b/i,
  },
  notfound: {
    title: () => "Answer a missing page with a real error page",
    what:
      "A page that does not exist should answer 404, on a page with your own navigation — not a " +
      "quiet redirect, and not an empty page that claims to be found.",
    impact: "medium",
    effort: "low",
    tier: "technical",
    covers: /\b404\b|missing page|error page/i,
  },
  viewport: {
    title: () => "Tell phones how wide the page is",
    what: "One viewport meta tag in the head of every page.",
    impact: "high",
    effort: "low",
    tier: "technical",
    covers: /viewport|phone screen/i,
  },
  tappable: {
    title: () => "Make your phone number tappable",
    what: "Wrap every number on the site in a tel: link.",
    impact: "medium",
    effort: "low",
    tier: "technical",
    covers: /phone number|\btap/i,
  },
  broken: {
    title: (_, view) => {
      const links = view.assets?.brokenLinks.length ?? 0;
      const images = view.assets?.brokenImages.length ?? 0;
      const parts = [
        ...(links > 0 ? [plural(links, "broken link", "broken links")] : []),
        ...(images > 0 ? [plural(images, "broken image", "broken images")] : []),
      ];
      return `Repair ${parts.join(" and ")}`;
    },
    what: "Each one is listed under Does it work with its address: fix the link or put the file back.",
    impact: "medium",
    effort: "low",
    tier: "technical",
    covers: /broken (link|image)/i,
  },
  mixed: {
    title: () => "Serve every image over https",
    what: "Change the image addresses from http:// to https://, or host the files on your own site.",
    impact: "medium",
    effort: "low",
    tier: "technical",
    covers: /insecure|over plain http|image.*https/i,
  },
  weight: {
    title: () => "Shrink your heaviest image",
    what: "Resize it to the size it is shown at and export it as WebP or AVIF — well under a megabyte.",
    impact: "medium",
    effort: "low",
    tier: "technical",
    covers:
      /heaviest|image weight|\b(?:compress|resiz|shrink)\w*\b[^.]*\b(?:images?|photos?|pictures?)\b|\b(?:images?|photos?|pictures?)\b[^.]*\b(?:compress|resiz|shrink)/i,
  },
  contact: {
    title: () => "Give every page a way to reach you",
    what:
      "Put the phone number, the email or a contact link in the header or footer, so it is on every " +
      "page rather than only the contact page.",
    impact: "high",
    effort: "low",
    tier: "technical",
    covers: /reach you|route to you|way to (make )?contact|contact (link|route)/i,
  },
  alt: {
    title: () => "Describe your images",
    what:
      "Give every image that carries meaning an alt text saying what it shows, and an empty alt to " +
      "the decorative ones.",
    impact: "medium",
    effort: "medium",
    tier: "content",
    covers: /alt text|describ\w* (your |the )?images|image descriptions/i,
  },
  titles: {
    title: () => "Give each page its own title",
    what:
      "The title tag is the browser tab, the bookmark and the search result; write one that names " +
      "the page.",
    impact: "medium",
    effort: "low",
    tier: "technical",
    covers: /\btitles?\b/i,
  },
  copyright: {
    title: () => "Update the copyright year",
    what: "Print the current year in the footer, or drop the year altogether.",
    impact: "low",
    effort: "low",
    tier: "technical",
    covers: /copyright|\byear\b/i,
  },
  template: {
    title: (_, view) =>
      `Bring ${plural(view.consistency?.pagesOffTemplate.length ?? 0, "page", "pages")} back into ` +
      "your site's template",
    what:
      "Give them the same header and navigation as the rest of the site, or redirect them to the " +
      "page that replaced them.",
    impact: "medium",
    effort: "medium",
    tier: "technical",
    covers: /\btemplates?\b|\b(?:shared|same|site) navigation\b/i,
  },
};

/**
 * The health fixes, with the operator's wording where they wrote one.
 *
 * Not split into a `…Generated` half and an override wrapper the way the rest
 * of this file is, because the override key comes from the ROW, which only
 * exists inside this loop. Each string is still built whole and named before
 * it is offered — `composed` compares against the text it is handed, so a
 * fragment here would match nothing.
 */
export function healthFixes(view: ReportView): Fix[] {
  return healthFixEntries(view).map((e) => e.fix);
}

/**
 * The health fixes with the row each was written for. The edit list keys its
 * targets by that row (W1 review round 4): it used to key them by position,
 * which this renderer never looks up, so an operator's edit to a health fix
 * saved and then never rendered.
 */
export function healthFixEntries(view: ReportView): { rowKey: string; fix: Fix }[] {
  const written = view.fixes.map((f) => f.title);
  const hidden = view.hiddenFixRows ?? [];
  const out: { rowKey: string; fix: Fix }[] = [];
  for (const row of healthRows(view)) {
    if (!row.alert) continue;
    const spec = HEALTH_FIXES[row.key];
    if (!spec || hidden.includes(row.key) || written.some((t) => spec.covers.test(t))) continue;
    const title = spec.title(row, view);
    const why = `${spec.what} ${row.detail}`.trim();
    out.push({
      rowKey: row.key,
      fix: {
        // Keyed by the ROW's key, not by this fix's position in `out`. The two
        // lists are COMPACTED apart: a row that does not alert, and a row whose
        // fix the audit already wrote, are both skipped — so `healthFix[2]` is
        // not `health[2]`, and the offset shifts with the audit's own content.
        // An editing UI holding a row could not derive the positional key, while
        // `row.key` is stable and is already the join key between a row and its
        // fix spec. (Positional keys stay fine where the list is the list, as
        // `passes` is; see the module doc in `overrides.ts`.)
        title: composed(view.overrides, `composed:healthFix[${row.key}].title`, title),
        why: composed(view.overrides, `composed:healthFix[${row.key}].why`, why),
        impact: spec.impact,
        effort: spec.effort,
        tier: spec.tier,
        origin: "measured",
        rowKey: row.key,
      },
    });
  }
  return out;
}

/**
 * Every fix on the page, in the order the list prints them: the collision fix
 * first when there is one, then the audit's measured fixes, then the fixes
 * written here for whatever else failed under "Does it work", then the
 * audit's recommendations — each group in its own order.
 */
export function allFixes(view: ReportView): Fix[] {
  const collision = collisionFix(view);
  return [
    ...(collision ? [collision] : []),
    ...view.fixes.filter((f) => f.origin === "measured"),
    ...healthFixes(view),
    ...view.fixes.filter((f) => f.origin !== "measured"),
  ];
}

/**
 * The report's top-level sections, keyed by the id their `<section>` carries.
 * One table, used by the contents list, the anchors and the current-section
 * observer, so a renamed id fails a test rather than a jump.
 */
export const TOC_TARGETS = {
  about: "about",
  aiSays: "ai-says",
  control: "control",
  fixes: "fixes",
  passes: "passes",
  talk: "talk",
} as const;

export type TocEntry = {
  id: (typeof TOC_TARGETS)[keyof typeof TOC_TARGETS];
  label: string;
};

/**
 * The table of contents: the sections in page order, the primer first, minus
 * any the report does not render for this view. Labels are the section
 * titles without their dynamic parts — "3 things to fix, in order" lists as
 * "What to fix".
 *
 * The appendix (`passes`) is deliberately not listed. It is two closed
 * disclosures, less than a screen, and as an entry it was current for a
 * moment between "What to fix" and the closing band and then gone — a line in
 * the list that the eye skipped. It keeps its id: three in-page links land
 * there.
 */
export function tocEntries(fixes: Fix[]): TocEntry[] {
  return [
    { id: TOC_TARGETS.about, label: "What this report is" },
    { id: TOC_TARGETS.aiSays, label: "What AI is saying about you" },
    { id: TOC_TARGETS.control, label: "What you control" },
    ...(fixes.length ? [{ id: TOC_TARGETS.fixes, label: "What to fix" }] : []),
    { id: TOC_TARGETS.talk, label: "Talk it through" },
  ];
}

/** "September 3, 2026": the day the audit ran, as the masthead prints it.
 *  Null when the report carries no date; the callers word around it. */
export function auditedOn(view: ReportView): string | null {
  return view.generatedAt
    ? new Date(view.generatedAt).toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : null;
}

export type Primer = {
  /** What the report is: the two routes a buyer takes, and that this is a measurement. */
  what: string;
  /** How it was made: the machinery first, the assistant last. */
  how: string;
  /** How to read it: receipts, what was not measured, where the passes and fixes sit. */
  receipts: string;
};

/**
 * The primer, "What this report is": three paragraphs before the first
 * finding, so the results read as the output of an instrument rather than an
 * assistant's opinion of the site. Composed here rather than in the template
 * because two of the three paragraphs change with what the audit measured,
 * and prose composed in code can be asserted exactly.
 *
 * Every number is the view's own, and every clause that names a measurement
 * is gated on the stage that made it. Where a stage did not run the clause is
 * dropped, not defaulted: a primer that says "we read your robots.txt" over a
 * report whose checks never ran is the exact overstatement the report exists
 * to avoid.
 */
export function primer(view: ReportView, fixes: Fix[]): Primer {
  const who = view.businessName ?? "your business";
  const day = auditedOn(view) ?? "one day";
  const what =
    "Someone checking you out before they call now has two routes: a search, or a question " +
    "to an AI assistant, which answers from whatever it can find. This report is what it " +
    "finds today and what on your own site shapes that. " +
    `It is a measurement taken on ${day}, not a promise about rankings or leads.`;

  // Checks that came back with a verdict, not the size of the battery. Every
  // check in it is named and shipped, but a given site never meets all of
  // them: on the sample fifteen of the seventy-six are "not-applicable" (no
  // form to test, no sitemap to read) or "unmeasured", and counting those as
  // work done is the overstatement this report exists to avoid — the honest
  // number is the forty-eight that passed plus the thirteen that failed.
  // Digits, not words: numberWord spells out only one to ten.
  const ran =
    view.siteChecks?.filter((c) => c.status === "pass" || c.status === "fail").length ?? 0;
  const machinery: string[] = [];
  if (view.accessibility?.measured) machinery.push("ran the accessibility rules");
  const reach = view.crawlerReach;
  if (reach?.measured && reach.checked > 0) {
    machinery.push(`read your robots.txt as ${numberWord(reach.checked)} AI crawlers would`);
  }
  if (view.journey && view.journey.pagesExamined > 0) {
    machinery.push("counted the clicks from any page to reaching you");
  }

  // Whole sentences joined by a single space, rather than splicing a comma or
  // "and" onto `about ${who}` — so no branch (an empty `machinery`, a missing
  // `categoryProbes`) can leave a double space or a stray space before
  // punctuation.
  // With nothing to report the clause goes rather than softening to "its
  // named checks": a count is the whole point of the sentence, and a report
  // whose battery never ran should not imply it did.
  const fetched = readNothing(view)
    ? "Most of it is machinery, not an AI’s opinion. We could not read any of your pages this time."
    : `Most of it is machinery, not an AI’s opinion. It read ${pagesReadPhrase(view) ?? "your pages"}, ${view.pagesRead?.read === 1 ? "twice" : "each one twice"}, plain and ` +
      "in a real browser" +
      (ran
        ? `, then ran ${ran} named checks on what came back, from dead links to structured ` +
          "data to whether a phone can fill in your forms."
        : ".");

  // The assistant, last, and only the parts that ran. The accuracy stage is
  // the "check each statement" claim — SourceCheck.svelte gates its section
  // on the same answersRead — the branded probes are the ask by name, and
  // the category probes are the buyer's questions. A report with none of the
  // three gets no sentence about an assistant, not a sentence about work
  // nobody did.
  const checked = sourceCheckMeasured(view);
  const byName = checked || view.brandedProbes.length > 0;
  const live = view.categoryProbes.length > 0;
  const asked = byName
    ? `Only then did we ask an assistant about ${who}` +
      (checked && live
        ? ", check each statement against your own pages, and put a buyer’s questions to it, " +
          "keeping every source it cited."
        : checked
          ? " and check each statement against your own pages."
          : live
            ? " and put a buyer’s questions to it, keeping every source it cited."
            : ".")
    : live
      ? "Only then did we put a buyer’s questions to an assistant, keeping every source it cited."
      : null;
  const how = [fetched, machinery.length ? `It ${joinList(machinery)}.` : null, asked]
    .filter((s): s is string => s !== null)
    .join(" ");

  const receipts =
    "Every finding carries its receipt. What we could not measure is marked, not scored " +
    "against you. What passed sits in one place near the end, " +
    (fixes.length ? "the fixes are in the order we would do them, " : "") +
    "and because an assistant’s answers move, this is worth taking again.";

  return { what, how, receipts };
}

/**
 * W2. What the accuracy section leaves out, said aloud as counts. A statement
 * on a withheld topic (a rating, a complaint, who owns the business, a named
 * person…) is not repeated, and one about another business is not printed as
 * about this one; leaving them out silently would read as "the assistant said
 * nothing else".
 */
export function heldBackLines(view: ReportView): string[] {
  const h = heldBack(view);
  const lines: string[] = [];
  // "also" only when a statement printed above this line (R1 fix 12).
  const printedAbove = contradictedRows(view).length > 0 || notSourcedFromSite(view).length > 0;
  if (h.withheld > 0) {
    const them = h.withheld === 1 ? "it" : "them";
    lines.push(
      `The assistant ${printedAbove ? "also " : ""}made ${numberWord(h.withheld)} ${h.withheld === 1 ? "statement" : "statements"} ` +
        `about ${joinList(h.topics)} that we have not checked, so we have not repeated ${them} here. ` +
        `Ask us for ${them}.`,
    );
  }
  if (h.unquoted > 0) {
    // R2: a statement with no quote to print is counted, never repeated.
    const them = h.unquoted === 1 ? "it" : "them";
    lines.push(
      `The assistant ${printedAbove ? "also " : ""}made ${numberWord(h.unquoted)} ${h.unquoted === 1 ? "statement" : "statements"} ` +
        `we could not quote exactly, so we have not repeated ${them}.`,
    );
  }
  if (h.aboutOthers > 0) {
    const one = h.aboutOthers === 1;
    lines.push(
      `${numberWord(h.aboutOthers).replace(/^./, (c) => c.toUpperCase())} ${one ? "statement" : "statements"} ` +
        `the assistant made ${one ? "was" : "were"} about another business, or one it could not tell apart from you, ` +
        `so ${one ? "it is" : "they are"} left out.`,
    );
  }
  return lines;
}
