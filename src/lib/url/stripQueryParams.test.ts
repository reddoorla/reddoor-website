import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ replaceState: vi.fn() }));
vi.mock("$app/navigation", () => ({
  replaceState: (...args: unknown[]) => nav.replaceState(...args),
}));

import { stripQueryParams } from "./stripQueryParams";

const START = "https://reddoorla.com/schedule?email=ada%40example.com&name=Ada&keep=1#top";
const CLEAN = "https://reddoorla.com/schedule?keep=1#top";
const NOT_READY = () => new Error("Cannot call replaceState(...) before router is initialized");

// The browser is faked just far enough for the function: `location.href` reads
// the address, and the native history call moves it, as the browser does.
let page: { href: string };
let nativeCalls: string[];

beforeEach(() => {
  vi.useFakeTimers();
  page = { href: START };
  nativeCalls = [];
  vi.stubGlobal("window", {});
  vi.stubGlobal("location", page);
  vi.stubGlobal("history", {
    state: null,
    replaceState: (_state: unknown, _title: string, url: string) => {
      nativeCalls.push(url);
      page.href = new URL(url, page.href).href;
    },
  });
  nav.replaceState.mockReset();
  nav.replaceState.mockImplementation(() => {
    throw NOT_READY();
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("stripQueryParams", () => {
  it("takes the params out of the address at once when the router is not ready", () => {
    stripQueryParams(["email", "name"]);
    vi.advanceTimersByTime(1);
    expect(page.href).toBe(CLEAN);
    expect(nativeCalls).toEqual(["/schedule?keep=1#top"]);
  });

  it("changes nothing once the visitor has moved on", () => {
    stripQueryParams(["email", "name"]);
    vi.advanceTimersByTime(1);
    const routerCalls = nav.replaceState.mock.calls.length;
    page.href = "https://reddoorla.com/medtech";
    vi.runAllTimers();
    expect(nav.replaceState.mock.calls.length).toBe(routerCalls);
    expect(nativeCalls.length).toBe(1);
    expect(page.href).toBe("https://reddoorla.com/medtech");
  });

  it("lets the router catch up on the attempt it accepts, with the clean path", () => {
    let calls = 0;
    nav.replaceState.mockImplementation(() => {
      calls += 1;
      if (calls < 3) throw NOT_READY();
    });
    stripQueryParams(["email", "name"]);
    vi.runAllTimers();
    expect(nav.replaceState).toHaveBeenCalledTimes(3);
    expect(nav.replaceState).toHaveBeenLastCalledWith("/schedule?keep=1#top", {});
    expect(page.href).toBe(CLEAN);
  });

  it("does not touch the address when the router accepts at once", () => {
    nav.replaceState.mockImplementation(() => undefined);
    stripQueryParams(["email", "name"]);
    vi.runAllTimers();
    expect(nav.replaceState).toHaveBeenCalledTimes(1);
    expect(nav.replaceState).toHaveBeenCalledWith("/schedule?keep=1#top", {});
    expect(nativeCalls).toEqual([]);
  });

  it("respects a second caller's keys and removes both callers' params", () => {
    stripQueryParams(["email"]);
    stripQueryParams(["name"]);
    vi.runAllTimers();
    expect(page.href).toBe(CLEAN);
  });
});
