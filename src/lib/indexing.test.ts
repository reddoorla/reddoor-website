import { describe, expect, it } from "vitest";
import { canonicalUrl, noindexBuild } from "./indexing";

const netlify = (CONTEXT: string | undefined, URL: string | undefined) => ({
  NETLIFY: "true",
  CONTEXT,
  URL,
});

describe("noindexBuild", () => {
  it.each([
    ["production", netlify("production", "https://reddoorla.com")],
    ["production, were www primary", netlify("production", "https://www.reddoorla.com")],
    ["production, had it lost its domain", netlify("production", "https://reddoorla.netlify.app")],
    [
      "production on a domain this file has not heard of",
      netlify("production", "https://new.test"),
    ],
    ["production with no URL set", netlify("production", undefined)],
    ["Netlify telling us nothing", netlify(undefined, undefined)],
    ["a laptop or CI", {}],
  ])("lets search engines index %s", (_, env) => {
    expect(noindexBuild(env)).toBe(false);
  });

  it.each([
    ["staging", netlify("production", "https://staging.reddoorla.com")],
    ["staging's netlify.app address", netlify("production", "https://reddoor-staging.netlify.app")],
    ["a deploy preview", netlify("deploy-preview", "https://reddoorla.com")],
    ["a branch deploy", netlify("branch-deploy", "https://reddoorla.com")],
  ])("keeps them out of %s", (_, env) => {
    expect(noindexBuild(env)).toBe(true);
  });
});

describe("canonicalUrl", () => {
  it.each([
    ["/", "https://reddoorla.com/"],
    ["/portfolio/rubrik", "https://reddoorla.com/portfolio/rubrik"],
    ["/preview", "https://reddoorla.com/"],
    ["/preview/about", "https://reddoorla.com/about"],
    ["/home", "https://reddoorla.com/"],
    ["/preview/home", "https://reddoorla.com/"],
    ["/previewed", "https://reddoorla.com/previewed"],
  ])("%s", (path, url) => {
    expect(canonicalUrl("https://reddoorla.com", path)).toBe(url);
  });
});
