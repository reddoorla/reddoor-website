import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { campaignFields, sourceOf, storablePath } from "./attribution";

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
      referrer: "https://news.example",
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
    for (const p of ["/Audit/TOK", "/%61udit/TOK", "//audit/TOK"]) {
      expect(storablePath(p)).toBe("/audit");
    }
    for (const p of [
      "/x/ada@example.com",
      "/x/ada%40example.com",
      "/x/ada%2540example.com",
      "/%",
    ]) {
      expect(storablePath(p)).toBeUndefined();
    }
  });
});

describe("campaignFields", () => {
  it("drops an address pasted into a campaign field, and cuts a long value", () => {
    expect(campaignFields("?utm_content=ada%40example.com&utm_source=x")).toBe("utm_source=x");
    expect(campaignFields("?utm_content=ada%2540example.com")).toBe("");
    expect(campaignFields(`?utm_source=${"a".repeat(900)}`)).toBe(`utm_source=${"a".repeat(200)}`);
  });
});

describe("a long ad URL", () => {
  it("keeps the named fields, and gives up a click id first", () => {
    const named = `utm_source=facebook&utm_campaign=${"c".repeat(190)}&utm_content=${"d".repeat(190)}`;
    const long = `${named}&utm_term=${"e".repeat(190)}&utm_id=${"1".repeat(190)}`;
    expect(campaignFields(`?fbclid=${"f".repeat(180)}&${named}`)).toBe(
      `${named}&fbclid=${"f".repeat(180)}`,
    );
    expect(campaignFields(`?fbclid=${"f".repeat(180)}&${long}`)).toBe(long);
  });

  it("counts what was typed, not its encoding", () => {
    const name = "秋".repeat(150);
    expect(new URLSearchParams(campaignFields(`?utm_campaign=${name}`)).get("utm_campaign")).toBe(
      name,
    );
  });

  it("knows every click id, and only real field names", () => {
    const ids = "gclid=1&gbraid=2&wbraid=3&fbclid=4";
    expect(campaignFields(`?${ids}&msclkid=5&utm_=6&utm_x9=7&utm_id=&gclid=8`)).toBe(ids);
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
      referrer: "https://instagram.com",
      utm: "utm_source=ig",
    });
  });

  it("keeps an untagged first page too", async () => {
    (await load()).rememberSource(url("/"), "https://google.com/");
    const { rememberSource, readSource } = await load();
    rememberSource(url("/contact"), "https://reddoorla.com/");
    expect(readSource()).toEqual({ landingPage: "/", referrer: "https://google.com" });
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
