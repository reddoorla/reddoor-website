import { test, expect, type Page } from "@playwright/test";
import { BUILT_SERVER } from "./built-server";

const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com/";

// SSR responses used to ship with NO custom headers, because Netlify attaches
// [[headers]] only to statically served files. That left the 404 page and
// /contact — the site's only form, and the one page embedding a Turnstile
// widget — as the two least protected pages on the site. hooks.server.ts fixes
// it; these tests are the proof, and the reason we could enforce rather than
// ship a Report-Only policy to a collector nobody reads.
//
// Note on scope: under `vite dev` nothing is prerendered, so the hook runs for
// every route here. In production the prerendered pages get the identical
// values from netlify.toml instead — headers.test.ts pins the two together.

const EXPECTED: Record<string, string | RegExp> = {
  "x-frame-options": "SAMEORIGIN",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": /max-age=31536000/,
  "permissions-policy": /geolocation=\(\)/,
};

/** Collect CSP violations the way the browser reports them, not from console text. */
async function watchCsp(page: Page) {
  const violations: string[] = [];
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __csp: string[] }).__csp.push(
        `${e.violatedDirective} blocked ${e.blockedURI}`,
      );
    });
  });
  return {
    async read() {
      const found = await page.evaluate(
        () => (window as unknown as { __csp: string[] }).__csp ?? [],
      );
      violations.push(...found);
      return violations;
    },
  };
}

test("the SSR form page carries the full header set", { tag: "@smoke" }, async ({ page }) => {
  const res = await page.goto("/contact");
  expect(res?.status()).toBe(200);
  const headers = res!.headers();
  for (const [name, want] of Object.entries(EXPECTED)) {
    if (want instanceof RegExp) expect(headers[name], name).toMatch(want);
    else expect(headers[name], name).toBe(want);
  }
  expect(headers["content-security-policy"], "CSP").toContain("default-src 'self'");
});

test(
  "the enforced policy lets Turnstile and the type load, on the built site",
  { tag: "@smoke" },
  async ({ page }) => {
    // The reason the policy can be enforced instead of report-only: too tight
    // for the bot screen or the Typekit stylesheet, it would show as a form
    // nobody can submit, or a page in system sans-serif.
    //
    // CI builds the site before it runs this suite. Locally the server is there
    // only when a build is (built-server.ts).
    test.skip(!BUILT_SERVER.enabled, "no build to serve: run `pnpm build` first");
    // Positive evidence rather than a quiet console: a blocked style-src or
    // font-src means no font file is ever requested from Typekit, and a blocked
    // script-src or frame-src means no Cloudflare frame.
    const csp = await watchCsp(page);
    const typekitFont = page.waitForResponse(
      (r) => r.request().resourceType() === "font" && r.url().includes(".typekit.net/") && r.ok(),
    );
    const res = await page.goto(`${BUILT_SERVER.url}/contact`, { waitUntil: "domcontentloaded" });
    expect(res!.headers()["content-security-policy"]).toContain("default-src 'self'");
    await expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });
    await typekitFont;
    await expect
      .poll(() => page.frames().some((f) => f.url().startsWith(TURNSTILE_ORIGIN)), {
        timeout: 20_000,
      })
      .toBe(true);
    expect(await csp.read()).toEqual([]);
  },
);

test("the 404 page is protected too", { tag: "@smoke" }, async ({ page }) => {
  // Also SSR, also previously bare. A 404 is the page an attacker reaches most
  // easily, by definition.
  const res = await page.goto("/definitely-not-a-real-page-xyz");
  expect(res?.status()).toBe(404);
  const headers = res!.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'self'");
});

test("API responses are hardened but carry no CSP", { tag: "@smoke" }, async ({ request }) => {
  const res = await request.get("/api/slots");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["content-security-policy"]).toBeUndefined();
});

test(
  "a credential-bearing page keeps its own stricter referrer policy",
  { tag: "@smoke" },
  async ({ page }) => {
    // These URLs carry an appointment id, which is a bearer token — the site
    // default would leak it in the Referer of everything they link to. The
    // header covers the error page too, which renders no such meta tag.
    const res = await page.goto("/reschedule/AAAAAAAAAAAA");
    expect(res?.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  },
);

test(
  "the slice simulator can be framed by Slice Machine and the Page Builder",
  { tag: "@smoke" },
  async ({ request }) => {
    // Both load this one route in an iframe from another origin (localhost:9999
    // and prismic.io). Every other route stays SAMEORIGIN; this one carries no
    // X-Frame-Options at all, since that header has no multi-origin form, and
    // names its framers in frame-ancestors instead.
    const res = await request.get("/slice-simulator");
    expect(res.status()).toBe(200);
    const headers = res.headers();
    expect(headers["x-frame-options"]).toBeUndefined();
    expect(headers["content-security-policy"]).toContain(
      "frame-ancestors 'self' http://localhost:* https://*.prismic.io https://prismic.io",
    );
    expect(headers["x-content-type-options"]).toBe("nosniff");
  },
);
