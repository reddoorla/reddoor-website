import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { campaignFields, sourceOf } from "./attribution";

const url = (path: string) => new URL(path, "https://reddoorla.com");

describe("sourceOf", () => {
  it("keeps the page, the site that linked here and the campaign fields, and no other query", () => {
    expect(
      sourceOf(
        url("/medtech?utm_source=ig&utm_campaign=fall&gclid=abc&email=ada@example.com&phone=310"),
        "https://news.example/story?reader=ada#top",
      ),
    ).toEqual({
      landingPage: "/medtech",
      referrer: "https://news.example/story",
      utm: "utm_source=ig&utm_campaign=fall&gclid=abc",
    });
  });

  it("leaves out what is missing, and our own pages as a referrer", () => {
    expect(sourceOf(url("/"), "")).toEqual({ landingPage: "/" });
    expect(sourceOf(url("/"), "https://reddoorla.com/about")).toEqual({ landingPage: "/" });
    expect(sourceOf(url("/"), "android-app://com.example")).toEqual({ landingPage: "/" });
  });

  it("drops the part of a path that is a secret or a booking's id", () => {
    for (const p of ["audit", "reschedule", "cancel", "calendar"]) {
      expect(sourceOf(url(`/${p}/secret-id/print`), "").landingPage).toBe(`/${p}`);
    }
  });
});

describe("campaignFields", () => {
  it("drops an address pasted into a campaign field, and cuts a long value", () => {
    expect(campaignFields("?utm_content=ada%40example.com&utm_source=x")).toBe("utm_source=x");
    expect(campaignFields(`?utm_source=${"a".repeat(900)}`)).toBe(`utm_source=${"a".repeat(200)}`);
  });
});

describe("rememberSource", () => {
  let store: Map<string, string>;
  /** A full page load: the module starts again, and only storage survives. */
  const load = async () => {
    vi.resetModules();
    return await import("./attribution");
  };
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the first page through later loads", async () => {
    (await load()).rememberSource(url("/medtech?utm_source=ig"), "https://instagram.com/");
    (await load()).rememberSource(url("/contact"), "https://reddoorla.com/medtech");
    const { rememberSource, readSource } = await load();
    rememberSource(url("/?utm_source=other"), "");
    expect(readSource()).toEqual({
      landingPage: "/medtech",
      referrer: "https://instagram.com/",
      utm: "utm_source=ig",
    });
  });

  it("lets a campaign replace a first visit that had none", async () => {
    (await load()).rememberSource(url("/"), "https://google.com/");
    const { rememberSource, readSource } = await load();
    rememberSource(url("/medtech?gclid=abc"), "");
    expect(readSource()).toEqual({ landingPage: "/medtech", utm: "gclid=abc" });
  });

  it("works for the page's life when the browser refuses storage", async () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    });
    const { rememberSource, readSource } = await load();
    rememberSource(url("/boise?utm_source=mail"), "");
    expect(readSource()).toEqual({ landingPage: "/boise", utm: "utm_source=mail" });
  });
});
