import { describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ building: false }));
vi.mock("$app/env", () => env);

import { handle } from "./hooks.server";

const answer = (url: URL) =>
  handle({
    event: { url } as Parameters<typeof handle>[0]["event"],
    resolve: async () => new Response("", { headers: { "content-type": "text/html" } }),
  });

describe("the server hook", () => {
  it("sends a paid order's address to nobody", async () => {
    const paid = new URL("https://reddoorla.com/shop/checkout/thank-you?session_id=cs_1");
    expect((await answer(paid)).headers.get("referrer-policy")).toBe("no-referrer");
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
