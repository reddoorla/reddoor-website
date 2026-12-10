import { beforeEach, describe, expect, it, vi } from "vitest";

// The staging-only gate. What decides "staging" is content-visibility's own
// rule (dev, PRISMIC_HIDDEN_CONTENT=show, or a preview cookie), tested there;
// this pins that the page follows it, and is a 404 where it says no.
const shows = vi.hoisted(() => ({ value: false }));
vi.mock("$lib/server/content-visibility", () => ({
  PREVIEW_COOKIE: "io.prismic.preview",
  currentlyShowsHidden: () => shows.value,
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
  beforeEach(() => {
    shows.value = false;
  });

  it("is a 404 where hidden content is not shown, as on production", () => {
    const { run } = call();
    expect(run).toThrow(expect.objectContaining({ status: 404 }));
  });

  it("renders on staging, noindexed by header and by meta", () => {
    shows.value = true;
    const { run, headers } = call();
    const data = run();
    expect(headers["x-robots-tag"]).toContain("noindex");
    expect(data.meta_robots).toContain("noindex");
    expect(data.siteChrome).toBe(false);
  });
});
