import { beforeEach, describe, expect, it, vi } from "vitest";

// The staging-only gate. What decides "staging" is content-visibility's own
// rule (dev or PRISMIC_HIDDEN_CONTENT=show), tested there; this pins that the
// page follows it, is a 404 where it says no, and that a preview cookie, which
// opens hidden Prismic documents, does not open this page. The mock behaves
// like the real rule: any cookie handed to it says "show".
const shows = vi.hoisted(() => ({ value: false }));
vi.mock("$lib/server/content-visibility", () => ({
  PREVIEW_COOKIE: "io.prismic.preview",
  currentlyShowsHidden: (cookie: string | undefined) => shows.value || Boolean(cookie),
}));

const { load } = await import("./+page.server");

function call(cookie?: string) {
  const headers: Record<string, string> = {};
  const event = {
    cookies: { get: () => cookie },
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

  it("is still a 404 on production for a visitor holding a preview cookie", () => {
    const { run } = call("forged-or-stale");
    expect(run).toThrow(expect.objectContaining({ status: 404 }));
  });

  it("renders on staging, noindexed by header and by meta", () => {
    shows.value = true;
    const { run, headers } = call();
    const data = run();
    expect(headers["x-robots-tag"]).toContain("noindex");
    expect(data.meta_robots).toContain("noindex");
    // Its own header replaces the site nav; the site footer stays.
    expect(data.siteNav).toBe(false);
    // Its own share card, not the layout's default one.
    expect(data.meta_image).toMatch(/friction-score.*\.jpg$/);
    expect(data).not.toHaveProperty("siteChrome");
  });
});
