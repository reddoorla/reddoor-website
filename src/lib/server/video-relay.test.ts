import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { handlePrismicWebhook, videoKey } from "@reddoorla/maintenance/video-pipeline";
import type { DocLike } from "@reddoorla/maintenance/video-pipeline";
import { buildRelayConfig } from "./video-relay";
import { VIDEO_RULES } from "../video/pipeline";

const SECRET = "webhook-secret";
const TOKEN = "dispatch-token";
const VIDEO_URL = "https://reddoor-la.cdn.prismic.io/reddoor-la/a1_offer-1080.mp4";

const env = {
  PRISMIC_WEBHOOK_SECRET: SECRET,
  VIDEO_DISPATCH_TOKEN: TOKEN,
};

// A published offer page: one offer_hero slice whose video is a Prismic file.
const offerDoc: DocLike = {
  id: "offer-doc",
  last_publication_date: "2026-11-10T10:00:00Z",
  data: {
    body: [
      {
        slice_type: "offer_hero",
        primary: {
          video_mp4: {
            link_type: "Media",
            url: VIDEO_URL,
            name: "offer-1080.mp4",
            kind: "file",
          },
        },
      },
    ],
  },
};

const webhook = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "api-update",
    secret: SECRET,
    documents: ["offer-doc"],
    ...overrides,
  });

/** A fetch that answers 404 for the manifest (nothing on R2) and 204 for the dispatch. */
function fakeFetch() {
  return vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://api.github.com/")) return new Response(null, { status: 204 });
    return new Response(null, { status: 404 });
  });
}

describe("buildRelayConfig", () => {
  it("reads the secret and the dispatch token from the environment", () => {
    const cfg = buildRelayConfig(env, { fetch: fakeFetch(), getDocuments: async () => [] });
    expect(cfg.secret).toBe(SECRET);
    expect(cfg.dispatchToken).toBe(TOKEN);
  });

  it("carries the site's own constants: site, repo, media base and rules", () => {
    const cfg = buildRelayConfig(env, { fetch: fakeFetch(), getDocuments: async () => [] });
    expect(cfg.site).toBe("reddoor-website");
    expect(cfg.repo).toBe("reddoorla/reddoor-website");
    expect(cfg.mediaBase).toBe("https://media.reddoorla.com");
    expect(cfg.rules).toBe(VIDEO_RULES);
  });

  it("leaves a missing variable unset, so the relay refuses the request", () => {
    const cfg = buildRelayConfig({}, { fetch: fakeFetch(), getDocuments: async () => [] });
    expect(cfg.secret).toBeUndefined();
    expect(cfg.dispatchToken).toBeUndefined();
    expect(cfg.app).toEqual({ appId: undefined, privateKey: undefined });
  });

  it("reads the GitHub App's id and key from the environment", () => {
    const cfg = buildRelayConfig(
      { ...env, VIDEO_DISPATCH_APP_ID: "123", VIDEO_DISPATCH_APP_KEY: "pem" },
      { fetch: fakeFetch(), getDocuments: async () => [] },
    );
    expect(cfg.app).toEqual({ appId: "123", privateKey: "pem" });
  });
});

describe("the relay through a GitHub App", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const PEM = privateKey.export({ type: "pkcs1", format: "pem" }).toString();

  it("mints a token for this repo and dispatches with it, not with the PAT", async () => {
    const fetch = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/installation")) return Response.json({ id: 7 });
      if (url.endsWith("/access_tokens"))
        return Response.json({ token: "ghs_app" }, { status: 201 });
      if (url.startsWith("https://api.github.com/")) return new Response(null, { status: 204 });
      return new Response(null, { status: 404 });
    });
    const cfg = buildRelayConfig(
      { ...env, VIDEO_DISPATCH_APP_ID: "123", VIDEO_DISPATCH_APP_KEY: PEM },
      { fetch, getDocuments: async () => [offerDoc] },
    );
    const r = await handlePrismicWebhook({ method: "POST", body: webhook() }, cfg);
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body).dispatched).toEqual([videoKey("reddoor-website", VIDEO_URL)]);
    const calls = fetch.mock.calls.map(([u, init]) => ({
      url: String(u),
      auth: new Headers(init?.headers).get("authorization"),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }));
    const mint = calls.find((c) => c.url.endsWith("/access_tokens"));
    expect(calls.find((c) => c.url.endsWith("/installation"))?.url).toBe(
      "https://api.github.com/repos/reddoorla/reddoor-website/installation",
    );
    expect(mint?.body).toEqual({
      repositories: ["reddoor-website"],
      permissions: { actions: "write" },
    });
    const dispatch = calls.find((c) => c.url.endsWith("/dispatches"));
    expect(dispatch?.auth).toBe("Bearer ghs_app");
  });

  it("a half-set App is a 500 naming the missing variable, even with the PAT set", async () => {
    const cfg = buildRelayConfig(
      { ...env, VIDEO_DISPATCH_APP_ID: "123" },
      { fetch: fakeFetch(), getDocuments: async () => [offerDoc] },
    );
    const r = await handlePrismicWebhook({ method: "POST", body: webhook() }, cfg);
    expect(r).toEqual({ status: 500, body: "VIDEO_DISPATCH_APP_KEY is not set" });
  });
});

describe("the relay through buildRelayConfig", () => {
  it("dispatches one encode for a player video that is not on R2", async () => {
    const fetchFn = fakeFetch();
    const getDocuments = vi.fn(async () => [offerDoc]);
    const cfg = buildRelayConfig(env, { fetch: fetchFn as unknown as typeof fetch, getDocuments });

    const result = await handlePrismicWebhook({ method: "POST", body: webhook() }, cfg);

    expect(result.status).toBe(200);
    expect(getDocuments).toHaveBeenCalledWith(["offer-doc"]);
    const dispatches = fetchFn.mock.calls.filter(([input]) =>
      String(input).startsWith("https://api.github.com/"),
    );
    expect(dispatches).toHaveLength(1);
    const [dispatchUrl, init] = dispatches[0]!;
    expect(String(dispatchUrl)).toBe(
      "https://api.github.com/repos/reddoorla/reddoor-website/actions/workflows/video-encode.yml/dispatches",
    );
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      ref: "main",
      inputs: { url: VIDEO_URL, class: "player", key: videoKey("reddoor-website", VIDEO_URL) },
    });
  });

  it("answers 401 and touches nothing when the secret is wrong", async () => {
    const fetchFn = fakeFetch();
    const getDocuments = vi.fn(async () => [offerDoc]);
    const cfg = buildRelayConfig(env, { fetch: fetchFn as unknown as typeof fetch, getDocuments });

    const result = await handlePrismicWebhook(
      { method: "POST", body: webhook({ secret: "not-the-secret" }) },
      cfg,
    );

    expect(result.status).toBe(401);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(getDocuments).not.toHaveBeenCalled();
  });

  it("still answers and dispatches when the manifest read never settles", async () => {
    // A read that only ends when its signal aborts, as a stalled connection does.
    const seen: (AbortSignal | undefined)[] = [];
    const stalledFetch = vi.fn((input: string | URL | Request, init?: RequestInit) => {
      if (String(input).startsWith("https://api.github.com/")) {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      seen.push(init?.signal ?? undefined);
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    }) as unknown as typeof fetch;
    const getDocuments = vi.fn(async () => [offerDoc]);
    const cfg = buildRelayConfig(env, {
      fetch: stalledFetch,
      getDocuments,
      fetchTimeoutMs: 20,
    });

    const result = await handlePrismicWebhook({ method: "POST", body: webhook() }, cfg);

    expect(result.status).toBe(200);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((signal) => signal instanceof AbortSignal)).toBe(true);
    const dispatches = vi
      .mocked(stalledFetch)
      .mock.calls.filter(([input]) => String(input).startsWith("https://api.github.com/"));
    expect(dispatches).toHaveLength(1);
  });
});

describe("the relay's overall deadline", () => {
  it("answers within its overall budget when every fetch of several videos never settles", async () => {
    const urls = [
      "https://reddoor-la.cdn.prismic.io/reddoor-la/a1_offer-1080.mp4",
      "https://reddoor-la.cdn.prismic.io/reddoor-la/b2_offer-1080.mp4",
      "https://reddoor-la.cdn.prismic.io/reddoor-la/c3_offer-1080.mp4",
    ];
    const docs: DocLike[] = urls.map((url, i) => ({
      id: `offer-doc-${i}`,
      last_publication_date: "2026-11-10T10:00:00Z",
      data: {
        body: [
          {
            slice_type: "offer_hero",
            primary: {
              video_mp4: { link_type: "Media", url, name: `video-${i}.mp4`, kind: "file" },
            },
          },
        ],
      },
    }));
    // Nothing settles unless its signal aborts, for manifest reads and dispatches alike.
    // An already-aborted signal rejects at once, as a real fetch does.
    const neverSettles = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal?.aborted) return reject(new Error("aborted"));
          signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    ) as unknown as typeof fetch;
    const cfg = buildRelayConfig(env, {
      fetch: neverSettles,
      getDocuments: async () => docs,
      fetchTimeoutMs: 80,
      overallTimeoutMs: 100,
    });

    const started = Date.now();
    const result = await handlePrismicWebhook(
      { method: "POST", body: webhook({ documents: docs.map((d) => d.id) }) },
      cfg,
    );
    const elapsed = Date.now() - started;

    // The status is not asserted: the dispatches never settle, so the webhook answers a failure.
    expect(result).toBeDefined();
    // Three videos at 80 ms per read and dispatch would take about 480 ms; the overall budget caps it.
    expect(elapsed).toBeLessThan(300);
  });

  it("answers within the overall budget when Prismic's getDocuments never settles", async () => {
    const cfg = buildRelayConfig(env, {
      fetch: fakeFetch(),
      // Prismic's own fetch has no timeout here: it only ends if something aborts it.
      getDocuments: () => new Promise<DocLike[]>(() => {}),
      fetchTimeoutMs: 50,
      overallTimeoutMs: 100,
    });

    const started = Date.now();
    // The library does not catch a getDocuments rejection, so the webhook rejects with the abort.
    await expect(handlePrismicWebhook({ method: "POST", body: webhook() }, cfg)).rejects.toThrow();
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(300);
  });

  it("gives each config its own overall budget, so a later config's fetch is not aborted by an earlier one", async () => {
    buildRelayConfig(env, {
      fetch: fakeFetch(),
      getDocuments: async () => [],
      overallTimeoutMs: 50,
    });
    // Wait past the first config's budget before building the second.
    await new Promise((resolve) => setTimeout(resolve, 150));

    // Like a real fetch, rejects when handed a signal that has already aborted.
    const fetchFn = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      if (init?.signal?.aborted) throw new Error("aborted");
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;
    const second = buildRelayConfig(env, { fetch: fetchFn, getDocuments: async () => [] });

    const res = await second.fetch("https://media.reddoorla.com/reddoor-website/x/manifest.json");
    expect(res.status).toBe(200);
  });
});
