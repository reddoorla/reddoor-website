import { describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ building: false }));
vi.mock("$app/env", () => env);

import { handle } from "./hooks.server";

const answer = (url: URL) =>
  handle({
    event: { url, locals: {} } as Parameters<typeof handle>[0]["event"],
    resolve: async () => new Response("", { headers: { "content-type": "text/html" } }),
  });

describe("the server hook", () => {
  it("sends a paid order's address to nobody", async () => {
    const paid = new URL("https://reddoorla.com/shop/checkout/thank-you?session_id=cs_1");
    expect((await answer(paid)).headers.get("referrer-policy")).toBe("no-referrer");
  });

  describe("an error on a shop page (#405)", () => {
    const KEEP = "public, durable, s-maxage=300, stale-while-revalidate=86400";
    const cdn = async (pathname: string, status: number, uncached = false) => {
      const locals: { uncached?: boolean } = {};
      const response = await handle({
        event: {
          url: new URL(`https://reddoorla.com${pathname}`),
          locals,
        } as Parameters<typeof handle>[0]["event"],
        resolve: async () => {
          // Set by the load, which runs inside resolve.
          if (uncached) locals.uncached = true;
          return new Response("", { status, headers: { "Netlify-CDN-Cache-Control": KEEP } });
        },
      });
      return response.headers.get("Netlify-CDN-Cache-Control");
    };

    it("is not kept by the CDN", async () => {
      expect(await cdn("/shop/new-deck", 404)).toBe("no-store");
      expect(await cdn("/shop", 503)).toBe("no-store");
    });

    it("is not kept when it travels inside a 200, as a client-side navigation's does", async () => {
      expect(await cdn("/shop/new-deck", 200, true)).toBe("no-store");
    });

    it("leaves every other answer's caching alone", async () => {
      expect(await cdn("/shop/new-deck", 200)).toBe(KEEP);
      expect(await cdn("/shopping", 404)).toBe(KEEP);
      expect(await cdn("/about", 200)).toBe(KEEP);
    });
  });

  it("never reads the query while prerendering, where Kit throws on it", async () => {
    env.building = true;
    const url = new URL("https://reddoorla.com/about");
    Object.defineProperty(url, "search", {
      get: () => {
        throw new Error("url.search is unavailable while prerendering");
      },
    });
    expect((await answer(url)).status).toBe(200);
  });
});
