import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { ssr } from "$lib/report/ssr-test-harness";

// The sheet as rendered: its strips are copies of one certificate, each moved
// onto the bow. What a reader or a screen reader meets is one certificate; what
// the eye meets is one unbroken sheet, so neighbouring strips must agree where
// they meet.
// The harness compiles one component; the certificate it copies is compiled
// the same way.
vi.mock("$lib/components/friction-score/FrictionScorecard.svelte", async () => ({
  default: await ssr("src/lib/components/friction-score/FrictionScorecard.svelte"),
}));

type Props = {
  name: string;
  title: string;
  date: string;
  logo?: { src: string; alt: string } | null;
  score: number;
  label?: string;
};

const Sheet = await ssr<Props>("src/lib/components/friction-score/FrictionScorecardSheet.svelte");

const out = render(Sheet, {
  props: {
    name: "Ada Lovelace",
    title: "Chief Analyst",
    date: "2026-12-12",
    logo: { src: "/logo.webp", alt: "Analytical" },
    score: 41,
  },
}).body;

type Strip = {
  inert: boolean;
  clipLeft: number;
  clipRight: number;
  originX: number;
  y0: number;
  slope: number;
};

/** Each strip's placement, read off its rendered style: its clip (% of the
    width, from each side), and the drop at its left edge (cqw, % of the
    sheet's width) and its slope, about its origin. */
const strips: Strip[] = [...out.matchAll(/<div class="strip[^"]*"([^>]*)>/g)].map(([, attrs]) => {
  const clip = /clip-path:\s*inset\(\S+ ([\d.-]+)% \S+ ([\d.-]+)%\)/.exec(attrs);
  const origin = /transform-origin:\s*([\d.-]+)%/.exec(attrs);
  const t = /transform:\s*translateY\(([\d.-]+)cqw\)\s*skewY\(([\d.-]+)rad\)/.exec(attrs);
  if (!clip || !origin || !t) throw new Error(`a strip without a placement: ${attrs}`);
  return {
    inert: /\binert\b/.test(attrs),
    clipRight: Number(clip[1]),
    clipLeft: Number(clip[2]),
    originX: Number(origin[1]),
    y0: Number(t[1]),
    slope: Math.tan(Number(t[2])),
  };
});

/** The drop (cqw) a strip puts at x (% of the width). */
const dropAt = (s: Strip, x: number) => s.y0 + s.slope * (x - s.originX);

describe("FrictionScorecardSheet", () => {
  it("is cut into strips that each carry the certificate", () => {
    expect(strips.length).toBeGreaterThan(1);
    expect(out.match(/<p class="name[^"]*"[^>]*data-text="Ada Lovelace"/g)).toHaveLength(
      strips.length,
    );
  });

  it("is one labelled image: no copy is read out, found or focused", () => {
    expect(strips.every((s) => s.inert)).toBe(true);
    // The words are drawn, not written: none is in the HTML's text, where
    // find-in-page (WebKit's included) and crawlers would meet it 8 times.
    const text = out.replace(/<[^>]*>/g, " ");
    expect(text).not.toContain("Ada Lovelace");
    expect(text).not.toContain("Brand Friction Scorecard");
    expect(out).toMatch(
      /<div class="sheet[^"]*" role="img" aria-label="A Brand Friction Scorecard: 41 out of 100, Hidden Friction, prepared for Ada Lovelace, Chief Analyst"/,
    );
  });

  it("takes a caller's label in place of its own", () => {
    const labelled = render(Sheet, {
      props: { name: "A", title: "B", date: "2026-12-12", score: 140, label: "Sample" } as Props,
    }).body;
    expect(labelled).toContain('aria-label="Sample"');
  });

  it("reads a score out of range as the certificate prints it", () => {
    const high = render(Sheet, {
      props: { name: "A", title: "B", date: "2026-12-12", score: 140 },
    }).body;
    expect(high).toContain('aria-label="A Brand Friction Scorecard: 100 out of 100');
  });

  it("emits the ink filter once, so the document holds one #scorecard-ink", () => {
    expect(out.match(/id="scorecard-ink"/g)).toHaveLength(1);
  });

  it("is one unbroken sheet: each strip's right edge meets the next strip's left edge", () => {
    for (let i = 0; i < strips.length - 1; i++) {
      const edge = strips[i + 1].originX;
      // The slices cover the sheet: this strip is cut where the next begins,
      // and the next reaches back to (or over) that line.
      expect(100 - strips[i].clipRight).toBeCloseTo(edge, 3);
      expect(strips[i + 1].clipLeft).toBeLessThanOrEqual(edge);
      expect(dropAt(strips[i], edge), `between strips ${i} and ${i + 1}`).toBeCloseTo(
        dropAt(strips[i + 1], edge),
        3,
      );
    }
  });

  it("bows: the short edges stay put and the middle drops furthest", () => {
    const first = strips[0];
    const last = strips[strips.length - 1];
    expect(dropAt(first, 0)).toBeCloseTo(0, 3);
    expect(dropAt(last, 100)).toBeCloseTo(0, 3);
    const drops = strips.map((s) => dropAt(s, s.originX));
    const middle = drops[Math.floor(strips.length / 2)];
    expect(middle).toBeGreaterThan(0);
    for (const d of drops) expect(d).toBeLessThanOrEqual(middle + 1e-9);
  });
});
