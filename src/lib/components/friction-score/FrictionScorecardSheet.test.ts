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

// The sheet's width, for a transform written in px: any value works, since
// the sheet's own placements are in cqw.
const SHEET_PX = 1000;

type Affine = [number, number, number, number, number, number];

/** CSS matrix(a, b, c, d, e, f) as a map of a point: x' = a·x + c·y + e,
    y' = b·x + d·y + f. `m` then `n` applies n first. */
const then = (m: Affine, n: Affine): Affine => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** A length as cqw (% of the sheet's width). `%` is the sheet's width too, so
    it reads only on the horizontal axis. */
function lengthCqw(v: string, unit: string, axis: "x" | "y"): number {
  const n = parseFloat(v);
  if (unit === "cqw" || (unit === "%" && axis === "x")) return n;
  if (unit === "px") return (n * 100) / SHEET_PX;
  if (unit === "" && n === 0) return 0;
  throw new Error(`a ${axis} length in ${unit || "no unit"}`);
}

function angleRad(v: string, unit: string): number {
  const n = parseFloat(v);
  if (unit === "rad") return n;
  if (unit === "deg") return (n * Math.PI) / 180;
  if (unit === "turn") return n * 2 * Math.PI;
  if (unit === "" && n === 0) return 0;
  throw new Error(`an angle in ${unit || "no unit"}`);
}

const LENGTH = /^\s*([\d.+-]+)\s*([a-z%]*)\s*$/;

/** A transform list read to the sheet's drop: how far down (cqw) and how
    steeply (tan of the skew) it moves the line through the origin's x, taking
    translate, translateX, translateY, skewY and matrix, in px, %, cqw and
    rad, deg, turn. Any other function throws. */
export function readTransform(list: string): { down: number; slope: number; bent: boolean } {
  let m: Affine = [1, 0, 0, 1, 0, 0];
  let rest = list.trim();
  while (rest) {
    const call = /^([a-zA-Z]+)\(([^)]*)\)\s*/.exec(rest);
    if (!call) throw new Error(`cannot read the transform at: ${rest}`);
    rest = rest.slice(call[0].length);
    const args = call[2].split(",").map((a) => a.trim());
    const len = (i: number, axis: "x" | "y") => {
      const [, n, unit] = LENGTH.exec(args[i] ?? "") ?? [];
      if (n === undefined) throw new Error(`${call[1]} takes a length: ${args[i]}`);
      return lengthCqw(n, unit, axis);
    };
    const ang = (i: number) => {
      const [, n, unit] = /^\s*([\d.+-]+)\s*([a-z]*)\s*$/.exec(args[i] ?? "") ?? [];
      if (n === undefined) throw new Error(`${call[1]} takes an angle: ${args[i]}`);
      return angleRad(n, unit);
    };
    let t: Affine;
    switch (call[1]) {
      case "translate":
        t = [1, 0, 0, 1, len(0, "x"), args[1] === undefined ? 0 : len(1, "y")];
        break;
      case "translateX":
        t = [1, 0, 0, 1, len(0, "x"), 0];
        break;
      case "translateY":
        t = [1, 0, 0, 1, 0, len(0, "y")];
        break;
      case "skewY":
        t = [1, Math.tan(ang(0)), 0, 1, 0, 0];
        break;
      case "matrix": {
        // Unitless numbers only: a browser drops the whole declaration otherwise.
        const n = args.map((a) => (a.trim() ? Number(a) : NaN));
        if (n.length !== 6 || n.some(Number.isNaN)) throw new Error(`not a matrix: ${call[2]}`);
        t = [n[0], n[1], n[2], n[3], lengthCqw(args[4], "px", "x"), lengthCqw(args[5], "px", "y")];
        break;
      }
      default:
        throw new Error(`${call[1]} is not read`);
    }
    m = then(m, t);
  }
  // Only a drop and a slope: a strip that also slides sideways, narrows or
  // flattens is not the certificate bent.
  const near = (x: number, to: number) => Math.abs(x - to) < 1e-9;
  const bent = near(m[0], 1) && near(m[2], 0) && near(m[3], 1) && near(m[4], 0);
  return { down: m[5], slope: m[1], bent };
}

/** Each strip's placement, read off its rendered style: its clip (% of the
    width, from each side), and the drop at its origin (cqw) and its slope,
    about its origin's x. */
const strips: Strip[] = [...out.matchAll(/<div class="strip[^"]*"([^>]*)>/g)].map(([, attrs]) => {
  const clip = /clip-path:\s*inset\(\S+ ([\d.-]+)% \S+ ([\d.-]+)%\)/.exec(attrs);
  const origin = /transform-origin:\s*([\d.-]+)%/.exec(attrs);
  const t = /(?:^|[\s;"])transform:\s*([^;"]+)/.exec(attrs);
  if (!clip || !origin || !t) throw new Error(`a strip without a placement: ${attrs}`);
  const { down, slope, bent } = readTransform(t[1]);
  if (!bent) throw new Error(`a strip that is not only bent: ${attrs}`);
  return {
    inert: /\binert\b/.test(attrs),
    clipRight: Number(clip[1]),
    clipLeft: Number(clip[2]),
    originX: Number(origin[1]),
    y0: down,
    slope,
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

describe("reading a strip's transform", () => {
  // The same bow, as a browser might serialise it: in cqw and rad, in px and
  // deg, in turns, and as a matrix() with the translation in px.
  const tan = Math.tan(0.1);
  const bow = [
    "translateY(3cqw) skewY(0.1rad)",
    "translateY(30px) skewY(5.729577951deg)",
    `matrix(1, ${tan}, 0, 1, 0, 30)`,
    `translateY(3cqw) skewY(${0.1 / (2 * Math.PI)}turn)`,
  ];

  it("reads the same placement however the same bow is written", () => {
    for (const form of bow) {
      const { down, slope } = readTransform(form);
      expect(down, form).toBeCloseTo(3, 9);
      expect(slope, form).toBeCloseTo(tan, 9);
    }
  });

  it("composes a list in order: a shift after the skew drops the sheet by its slope", () => {
    // Translated along x after the skew, the strip's points move down by the slope.
    expect(readTransform("skewY(0.1rad) translateX(2cqw)").down).toBeCloseTo(2 * tan, 9);
    // Before it, the skew sees the shift as a sideways move and nothing falls.
    expect(readTransform("translateX(2cqw) skewY(0.1rad)").down).toBeCloseTo(0, 9);
  });

  it("tells a strip that slides, narrows or flattens from one that is only bent", () => {
    expect(readTransform("translateY(3cqw) skewY(0.1rad)").bent).toBe(true);
    expect(readTransform("translateX(10cqw) skewY(0.1rad)").bent).toBe(false);
    expect(readTransform("matrix(0.2, 0.1, 0, 1, 0, 30)").bent).toBe(false);
    expect(readTransform("matrix(1, 0.1, 0, 0, 0, 30)").bent).toBe(false);
  });

  it("refuses a matrix() with a unit, as a browser does", () => {
    expect(() => readTransform("matrix(1, 0, 0, 1, 0, 30px)")).toThrow(/not a matrix/);
  });

  it("refuses a function it does not read, rather than reading it as no bow", () => {
    expect(() => readTransform("rotate(0.1rad)")).toThrow(/rotate/);
  });
});
