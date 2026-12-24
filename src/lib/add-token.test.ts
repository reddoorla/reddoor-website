import { describe, expect, it, vi } from "vitest";
import { addToken } from "./add-token";

const form = (over: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ message: "Hello", ...over })) f.set(k, v);
  return f;
};

describe("addToken", () => {
  it("waits for the token and sends it, with what the visitor typed meanwhile", async () => {
    const data = form();
    const edited = form({ message: "Hello again", "cf-turnstile-response": "stale" });
    expect(
      await addToken(
        data,
        () => edited,
        async () => "tok",
        false,
      ),
    ).toBeUndefined();
    expect(data.getAll("cf-turnstile-response")).toEqual(["tok"]);
    expect(data.get("message")).toBe("Hello again");
  });

  it("goes ahead without one when the widget cannot mint", async () => {
    const data = form();
    expect(await addToken(data, form, async () => undefined, false)).toBeUndefined();
    expect(data.has("cf-turnstile-response")).toBe(false);
  });

  it("holds the form at once while Cloudflare is asking for a click, and offers another way", async () => {
    const take = vi.fn(async () => "tok");
    expect(await addToken(form(), form, take, true)).toContain("info@reddoorla.com");
    expect(take).not.toHaveBeenCalled();
    expect(await addToken(form(), form, async () => null, false)).toContain("info@reddoorla.com");
  });

  it("does not hold the fleet's probe, which never gets a token", async () => {
    const take = vi.fn(async () => null);
    expect(await addToken(form({ testMode: "true" }), form, take, true)).toBeUndefined();
    expect(take).not.toHaveBeenCalled();
  });
});
