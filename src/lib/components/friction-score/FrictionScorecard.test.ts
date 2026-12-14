import { describe, expect, it } from "vitest";
import { render } from "svelte/server";
import { ssr } from "$lib/report/ssr-test-harness";

// The certificate as rendered, not as written: which band a score lands in,
// how far the bar fills, and what an absent logo leaves behind.
type Props = {
  name: string;
  title: string;
  date: string;
  logo?: { src: string; alt: string } | null;
  score: number;
};

const Scorecard = await ssr<Props>("src/lib/components/friction-score/FrictionScorecard.svelte");

const base: Props = {
  name: "John Hammersmith",
  title: "VP of Marketing",
  date: "2026-12-12",
  logo: { src: "/logo.webp", alt: "MedTech" },
  score: 62,
};

const html = (props: Partial<Props> = {}) =>
  render(Scorecard, { props: { ...base, ...props } }).body;

describe("FrictionScorecard", () => {
  it("prints the recipient, the date and the score", () => {
    const out = html();
    expect(out).toContain("John Hammersmith");
    expect(out).toContain("VP of Marketing");
    expect(out).toContain("12 December 2026");
    expect(out).toMatch(/<span class="mine[^"]*">62<\/span>/);
  });

  it("prints a date it cannot read as given, never Invalid Date", () => {
    expect(html({ date: "Winter 2026" })).toContain("Winter 2026");
  });

  it("prints an impossible date as given rather than rolling it into another", () => {
    for (const date of ["2026-13-01", "2026-00-10", "2026-02-30"]) {
      const out = html({ date });
      expect(out).toContain(date);
      expect(out).not.toMatch(/(January|March|December) 202[57]/);
    }
  });

  it.each([
    [0, "high", "High Friction"],
    [33, "high", "High Friction"],
    [34, "hidden", "Hidden Friction"],
    [62, "hidden", "Hidden Friction"],
    [66, "hidden", "Hidden Friction"],
    [67, "low", "Low Friction"],
    [100, "low", "Low Friction"],
  ])("a score of %i renders in the %s band", (score, band, label) => {
    const out = html({ score });
    expect(out).toContain(`data-band="${band}"`);
    expect(out).toContain(`aria-label="Score ${score} out of 100: ${label}"`);
  });

  it("fills the bar to the score", () => {
    // The track is 735.6 wide in the comp's own units.
    const fillWidth = (out: string) =>
      Number(/class="fill[^"]*"[^>]*width="([\d.]+)"/.exec(out)?.[1]);
    expect(fillWidth(html({ score: 62 }))).toBeCloseTo(456.07, 1);
    expect(fillWidth(html({ score: 0 }))).toBe(0);
    expect(fillWidth(html({ score: 140 }))).toBeCloseTo(735.6, 1);
  });

  it.each([
    ["no logo", { logo: undefined }],
    ["a null logo", { logo: null }],
    ["a logo with no image", { logo: { src: "", alt: "" } }],
  ])("with %s, keeps the logo slot and draws no broken image", (_label, props) => {
    const out = html(props);
    expect(out).toContain('data-logo="empty"');
    // The paper is the only image left: no <img> with an empty or missing src.
    expect(out.match(/<img\b/g)).toHaveLength(1);
    expect(out).not.toMatch(/src="(undefined|null)?"/);
    // The rest of the certificate is all still there.
    expect(out).toContain("John Hammersmith");
    expect(out).toContain('data-band="hidden"');
  });

  it("emits its ink filter unless told not to", () => {
    expect(html().match(/id="scorecard-ink"/g)).toHaveLength(1);
    const bare = render(Scorecard, { props: { ...base, inkFilter: false } as Props }).body;
    expect(bare).not.toContain('id="scorecard-ink"');
    expect(bare).toContain("John Hammersmith");
  });

  it("in ghost mode draws its words without writing them as text", () => {
    const ghost = render(Scorecard, { props: { ...base, ghost: true } as Props }).body;
    const text = ghost.replace(/<[^>]*>/g, " ");
    for (const words of [
      "John Hammersmith",
      "VP of Marketing",
      "12 December 2026",
      "Prepared by",
    ]) {
      expect(text).not.toContain(words);
      expect(ghost).toContain(`data-text="${words}`);
    }
    expect(ghost).toMatch(/class="mine[^"]*"[^>]*data-text="62"/);
    expect(text).not.toContain("Saving MedTech");
    expect(ghost).toContain('data-after=" Saving MedTech');
    // Written as text by default.
    expect(html().replace(/<[^>]*>/g, " ")).toContain("John Hammersmith");
  });
});
