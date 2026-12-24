import { afterEach, describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { render } from "svelte/server";
import { loadConfigFromFile } from "vite";
import { ssr } from "$lib/report/ssr-test-harness";

const state = vi.hoisted(() => ({ page: {} as Record<string, unknown> }));
vi.mock("$app/state", () => state);

const SearchTags = await ssr("src/lib/components/SearchTags.svelte");

afterEach(() => vi.unstubAllEnvs());

/** What vite.config.js hands the page for a Netlify build with these variables. */
async function flagFor(env: Record<string, string>): Promise<string> {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const loaded = await loadConfigFromFile(
    { command: "build", mode: "production" },
    join(process.cwd(), "vite.config.js"),
  );
  return String(loaded?.config.define?.["import.meta.env.VITE_NOINDEX"]);
}

function head(
  flag: string,
  page: { status?: number; data?: Record<string, unknown>; url?: URL } = {},
) {
  vi.stubEnv("VITE_NOINDEX", flag === "true" ? "true" : "");
  state.page = { status: 200, data: {}, url: new URL("https://site.test/about?a=1"), ...page };
  const html = render(SearchTags, { props: {} }).head;
  return {
    robots: html.match(/name="robots" content="([^"]*)"/)?.[1],
    canonical: html.match(/rel="canonical" href="([^"]*)"/)?.[1],
  };
}

const PRODUCTION = { NETLIFY: "true", CONTEXT: "production", URL: "https://reddoorla.com" };

describe("search tags, from the build's variables to the page", () => {
  it("says noindex on staging and on a preview", async () => {
    for (const env of [
      { ...PRODUCTION, URL: "https://staging.reddoorla.com" },
      { ...PRODUCTION, CONTEXT: "deploy-preview" },
    ]) {
      expect(head(await flagFor(env)).robots).toBe("noindex");
    }
  });

  it("leaves production indexable, under its own address", async () => {
    expect(head(await flagFor(PRODUCTION))).toEqual({
      robots: undefined,
      canonical: "https://reddoorla.com/about",
    });
  });

  it("keeps a page's own rule on every build, and gives it no address", () => {
    for (const flag of ["true", "false"]) {
      const own = { data: { meta_robots: "noindex, follow" } };
      expect(head(flag, own)).toEqual({ robots: "noindex, follow", canonical: undefined });
    }
  });

  it("gives a private audit report no address", () => {
    const url = new URL("https://site.test/audit/a-token");
    expect(head("false", { url }).canonical).toBeUndefined();
  });

  it("gives an error no address", () => {
    expect(head("false", { status: 404 }).canonical).toBeUndefined();
  });
});
