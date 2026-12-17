import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitForToken, type TokenWidget } from "./token-wait";

const OPTS = { waitMs: 15_000, capMs: 180_000 };
const widget = (over: Partial<TokenWidget> = {}): TokenWidget => ({
  token: "",
  down: false,
  challenged: false,
  generation: 0,
  open: true,
  ...over,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("waitForToken", () => {
  it("takes a minted token at once and spends it", async () => {
    const w = widget({ token: "tok" });
    expect(await waitForToken(w, OPTS)).toBe("tok");
    expect(w.token).toBe("");
  });

  it("waits for a token that arrives", async () => {
    const w = widget();
    const p = waitForToken(w, OPTS);
    await vi.advanceTimersByTimeAsync(1_000);
    w.token = "late";
    await vi.advanceTimersByTimeAsync(400);
    expect(await p).toBe("late");
  });

  it("abandons the submit when the survey closes mid-wait", async () => {
    const w = widget();
    const p = waitForToken(w, OPTS);
    await vi.advanceTimersByTimeAsync(3_000);
    w.open = false;
    await vi.advanceTimersByTimeAsync(400);
    expect(await p).toBeNull();
  });

  it("abandons the submit when the widget is torn down mid-wait", async () => {
    const w = widget();
    const p = waitForToken(w, OPTS);
    await vi.advanceTimersByTimeAsync(1_000);
    w.generation += 1;
    await vi.advanceTimersByTimeAsync(400);
    expect(await p).toBeNull();
  });

  it("is null for a survey already closed", async () => {
    expect(await waitForToken(widget({ open: false, token: "tok" }), OPTS)).toBeNull();
  });

  it("goes tokenless after the wait with no challenge, and latches down", async () => {
    const w = widget();
    const p = waitForToken(w, OPTS);
    await vi.advanceTimersByTimeAsync(15_400);
    expect(await p).toBeUndefined();
    expect(w.down).toBe(true);
    // A retry does not wait again.
    expect(await waitForToken(w, OPTS)).toBeUndefined();
  });

  it("keeps waiting while a challenge is on screen, up to the cap", async () => {
    const w = widget({ challenged: true });
    const p = waitForToken(w, OPTS);
    await vi.advanceTimersByTimeAsync(60_000);
    let settled = false;
    void p.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(121_000);
    expect(await p).toBeNull();
  });
});
