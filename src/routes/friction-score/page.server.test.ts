import { describe, expect, it, vi } from "vitest";

// Launched with the Brand Friction Survey: the staging-only gate and both
// noindex guards are gone, so the page renders everywhere and may be indexed.
// The visibility rule is mocked to say what it says on production ("hidden
// content is not shown"), so a gate put back fails here on a 404, not on an
// import (review round 1).
vi.mock("$lib/server/content-visibility", () => ({
  PREVIEW_COOKIE: "io.prismic.preview",
  currentlyShowsHidden: () => false,
}));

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
    expect(run).not.toThrow();
    const data = run();
    expect(headers["x-robots-tag"]).toBeUndefined();
    expect(data.meta_robots ?? "").not.toContain("noindex");
    // Its own header replaces the site nav; the site footer stays.
    expect(data.siteNav).toBe(false);
    expect(data.siteFooter).toBe(true);
    // Its own share card, not the layout's default one.
    expect(data.meta_image).toMatch(/friction-score.*\.jpg$/);
    expect(data).not.toHaveProperty("siteChrome");
  });
});
