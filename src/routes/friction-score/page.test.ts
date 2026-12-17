import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { ssr } from "$lib/report/ssr-test-harness";

// Every "Get My Friction Score" button follows the one setting in
// $lib/friction-score/config. Pointed at a URL no code would ever hard-code,
// a button that took its destination from anywhere else shows up here.
const SENTINEL = "https://quiz.example.test/friction?from=config";

vi.mock("$lib/friction-score/config", () => ({
  FALLBACK_ANCHOR: "what-youll-learn",
  SURVEY_ANCHOR: "brand-friction-survey",
  FRICTION_SCORE_CTA_HREF: SENTINEL,
}));
// The survey pop-up renders nothing until opened; its own spec covers it.
vi.mock("$lib/components/friction-score/FrictionSurvey.svelte", () => ({ default: () => {} }));
vi.mock("$lib/components/Buttons/DefaultButton.svelte", async () => ({
  default: await ssr("src/lib/components/Buttons/DefaultButton.svelte"),
}));
vi.mock("$lib/components/friction-score/FrictionScorecard.svelte", async () => ({
  default: await ssr("src/lib/components/friction-score/FrictionScorecard.svelte"),
}));
vi.mock("$lib/components/friction-score/FrictionScorecardSheet.svelte", async () => ({
  default: await ssr("src/lib/components/friction-score/FrictionScorecardSheet.svelte"),
}));

const Page = await ssr<Record<string, never>>("src/routes/friction-score/+page.svelte");
const body = render(Page, { props: {} }).body;

/** Every <a> whose text is the CTA, with its href. */
function ctas(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*?href="([^"]*)"[^>]*>\s*Get My Friction Score/g)].map(
    (m) => m[1],
  );
}

describe("/friction-score CTAs", () => {
  it("has a CTA in the header, the hero and the red band", () => {
    expect(ctas(body).length).toBeGreaterThanOrEqual(3);
  });

  it("points every CTA at the configured target", () => {
    for (const href of ctas(body)) expect(href).toBe(SENTINEL.replaceAll("&", "&amp;"));
  });

  it("has no Get My Friction Score control that is not a link", () => {
    const all = body.match(/Get My Friction Score/g) ?? [];
    expect(all).toHaveLength(ctas(body).length);
  });
});
