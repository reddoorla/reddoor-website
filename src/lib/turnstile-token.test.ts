import { describe, expect, it, vi } from "vitest";
import type { TurnstileApi } from "$lib/turnstile";
import { turnstileTokens } from "./turnstile-token";

type Opts = Parameters<TurnstileApi["render"]>[1];
const el = { clientWidth: 400, scrollIntoView: () => {} } as unknown as HTMLElement;
const WAIT = { waitMs: 50, capMs: 500 };

function stub() {
  let opts: Opts | undefined;
  const api = {
    render: vi.fn((_: HTMLElement, o: Opts) => {
      opts = o;
      return "w1";
    }),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  return { api, opts: () => opts! };
}

describe("turnstileTokens", () => {
  it("lets a submit through again after a challenge that failed", async () => {
    const { api, opts } = stub();
    const asked: boolean[] = [];
    const tokens = turnstileTokens(
      (asking) => asked.push(asking),
      async () => api,
    );
    tokens.mount(el, "key");
    await Promise.resolve();
    opts()["before-interactive-callback"]!();
    opts()["error-callback"]!("600010");
    expect(asked).toEqual([true, false]);
    expect(await tokens.take(WAIT)).toBeUndefined();
  });

  it("hands over a minted token once, and asks the widget for the next", async () => {
    const { api, opts } = stub();
    const tokens = turnstileTokens(undefined, async () => api);
    tokens.mount(el, "key");
    await Promise.resolve();
    opts().callback!("tok-1");
    expect(await tokens.take(WAIT)).toBe("tok-1");
    expect(api.reset).toHaveBeenCalledWith("w1");
    // Spent: with nothing new minted, the next submit has no token to send.
    expect(await tokens.take(WAIT)).toBeUndefined();
  });

  // Offline, the widget mints nothing, so the wait gives it up as down.
  it("waits for a token again after a send that got no answer", async () => {
    const { api, opts } = stub();
    const tokens = turnstileTokens(undefined, async () => api);
    tokens.mount(el, "key");
    await Promise.resolve();
    expect(await tokens.take(WAIT)).toBeUndefined();
    tokens.retry();
    expect(api.reset).toHaveBeenCalledOnce();
    const next = tokens.take(WAIT);
    opts().callback!("tok-2");
    expect(await next).toBe("tok-2");
  });

  it("does not hold up a submit when Cloudflare's script cannot load", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const tokens = turnstileTokens(undefined, () => Promise.reject(new Error("blocked")));
    tokens.mount(el, "key");
    await new Promise((r) => setTimeout(r, 0));
    const started = Date.now();
    expect(await tokens.take({ waitMs: 5_000, capMs: 5_000 })).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(1_000);
    warn.mockRestore();
  });

  it("brings a challenge into view only when a submit is waiting on it", async () => {
    const { api, opts } = stub();
    const scrollIntoView = vi.fn();
    const heard: boolean[] = [];
    const tokens = turnstileTokens(
      (asking) => heard.push(asking),
      async () => api,
    );
    tokens.mount({ clientWidth: 400, scrollIntoView } as unknown as HTMLElement, "key");
    await Promise.resolve();
    opts()["before-interactive-callback"]!();
    expect(heard).toEqual([true]);
    expect(scrollIntoView).not.toHaveBeenCalled();
    const taken = tokens.take({ waitMs: 50, capMs: 2_000 });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    // Longer than waitMs: a challenge on screen is the visitor's to answer.
    await new Promise((r) => setTimeout(r, 300));
    opts().callback!("tok-1");
    expect(await taken).toBe("tok-1");
    expect(heard).toEqual([true, false]);
  });

  it("asks again when a challenge times out unanswered", async () => {
    const { api, opts } = stub();
    turnstileTokens(undefined, async () => api).mount(el, "key");
    await Promise.resolve();
    opts()["timeout-callback"]!();
    expect(api.reset).toHaveBeenCalledWith("w1");
  });

  it("renders nothing for a form that went away before the script loaded", async () => {
    const { api } = stub();
    turnstileTokens(undefined, async () => api).mount(el, "key")();
    await Promise.resolve();
    expect(api.render).not.toHaveBeenCalled();
  });

  it("removes the widget and drops its token when the form goes away", async () => {
    const { api, opts } = stub();
    const tokens = turnstileTokens(undefined, async () => api);
    const unmount = tokens.mount(el, "key");
    await Promise.resolve();
    opts().callback!("tok-1");
    unmount();
    expect(api.remove).toHaveBeenCalledWith("w1");
    expect(await tokens.take(WAIT)).toBeNull();
  });
});
