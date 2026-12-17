import { describe, expect, it } from "vitest";

// Launched with the Brand Friction Survey: the staging-only gate and both
// noindex guards are gone, so the page renders everywhere and may be indexed.
const { load } = await import("./+page.server");

function call() {
  const headers: Record<string, string> = {};
  const event = {
    cookies: { get: () => undefined },
    setHeaders: (h: Record<string, string>) => Object.assign(headers, h),
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { run: () => (load as any)(event), headers };
}

describe("/friction-score", () => {
  it("renders with no gate, as on production", () => {
    const { run, headers } = call();
    const data = run();
    expect(headers["x-robots-tag"]).toBeUndefined();
    expect(data.meta_robots ?? "").not.toContain("noindex");
    // Its own header replaces the site nav; the site footer stays.
    expect(data.siteNav).toBe(false);
    // Its own share card, not the layout's default one.
    expect(data.meta_image).toMatch(/friction-score.*\.jpg$/);
    expect(data).not.toHaveProperty("siteChrome");
  });
});
