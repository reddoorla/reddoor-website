import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stripQueryParams } from "./stripQueryParams";

const START = "https://reddoorla.com/schedule?email=ada%40example.com&name=Ada&keep=1#top";
const CLEAN = "https://reddoorla.com/schedule?keep=1#top";
// What SvelteKit's router keeps in an entry.
const ENTRY = { "sveltekit:history": { historyIndex: 7 } };

// The browser is faked just far enough for the function: `location.href` reads
// the address, and the native history call moves it, as the browser does.
let page: { href: string };
let entry: { state: unknown; replaceState: (s: unknown, t: string, url: string) => void };

beforeEach(() => {
  page = { href: START };
  entry = {
    state: ENTRY,
    replaceState: vi.fn((state: unknown, _title: string, url: string) => {
      entry.state = state;
      page.href = new URL(url, page.href).href;
    }),
  };
  vi.stubGlobal("window", {});
  vi.stubGlobal("location", page);
  vi.stubGlobal("history", entry);
});

afterEach(() => vi.unstubAllGlobals());

describe("stripQueryParams", () => {
  // Before anything else can run: a click in the next moment must not find the
  // params in the entry it leaves behind (#421).
  it("takes the params out of the address before it returns", () => {
    stripQueryParams(["email", "name"]);
    expect(page.href).toBe(CLEAN);
  });

  it("keeps the router's own state in the entry", () => {
    stripQueryParams(["email", "name"]);
    expect(entry.state).toEqual(ENTRY);
  });

  it("leaves an address with none of the params alone", () => {
    page.href = CLEAN;
    stripQueryParams(["email", "name"]);
    expect(entry.replaceState).not.toHaveBeenCalled();
  });

  it("takes out each caller's own params", () => {
    stripQueryParams(["email"]);
    stripQueryParams(["name"]);
    expect(page.href).toBe(CLEAN);
  });
});
