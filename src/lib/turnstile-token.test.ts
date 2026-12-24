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
  it("hands over a minted token once, and asks the widget for the next", async () => {
    const { api, opts } = stub();
    const tokens = turnstileTokens(async () => api);
    tokens.mount(el, "key");
    await Promise.resolve();
    opts().callback!("tok-1");
    expect(await tokens.take(WAIT)).toBe("tok-1");
    expect(api.reset).toHaveBeenCalledWith("w1");
    // Spent: with nothing new minted, the next submit has no token to send.
    expect(await tokens.take(WAIT)).toBeUndefined();
  });

  it("does not hold up a submit when Cloudflare's script cannot load", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const tokens = turnstileTokens(() => Promise.reject(new Error("blocked")));
    tokens.mount(el, "key");
    await new Promise((r) => setTimeout(r, 0));
    const started = Date.now();
    expect(await tokens.take({ waitMs: 5_000, capMs: 5_000 })).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(1_000);
    warn.mockRestore();
  });

  it("removes the widget and drops its token when the form goes away", async () => {
    const { api, opts } = stub();
    const tokens = turnstileTokens(async () => api);
    const unmount = tokens.mount(el, "key");
    await Promise.resolve();
    opts().callback!("tok-1");
    unmount();
    expect(api.remove).toHaveBeenCalledWith("w1");
    expect(await tokens.take(WAIT)).toBeNull();
  });
});
