import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BASE_SECURITY_HEADERS, CONTENT_SECURITY_POLICY, applySecurityHeaders } from "./headers";

/** The policy as netlify.toml actually declares it, for static responses. */
function policyFromNetlifyToml(): { csp: string; headers: Record<string, string> } {
  const toml = readFileSync(new URL("../../../netlify.toml", import.meta.url), "utf8");
  const block = toml.slice(toml.indexOf("[headers.values]"));
  const read = (name: string) => {
    const m = block.match(new RegExp(`^\\s*${name}\\s*=\\s*"([^"]*)"`, "m"));
    if (!m) throw new Error(`${name} not found in netlify.toml`);
    return m[1];
  };
  return {
    csp: read("Content-Security-Policy"),
    headers: {
      "X-Frame-Options": read("X-Frame-Options"),
      "X-Content-Type-Options": read("X-Content-Type-Options"),
      "Referrer-Policy": read("Referrer-Policy"),
      "Strict-Transport-Security": read("Strict-Transport-Security"),
      "Permissions-Policy": read("Permissions-Policy"),
    },
  };
}

describe("the SSR policy matches the static one", () => {
  // Two copies of a security policy drift, and the drift is invisible: the
  // static pages keep working while the SSR ones quietly diverge. These pin
  // them together, so changing one fails on the other.
  it("declares the same CSP as netlify.toml, byte for byte", () => {
    expect(CONTENT_SECURITY_POLICY).toBe(policyFromNetlifyToml().csp);
  });

  it("declares the same non-CSP headers", () => {
    expect(BASE_SECURITY_HEADERS).toEqual(policyFromNetlifyToml().headers);
  });

  it("no longer permits the dead CRM host", () => {
    // The widget endpoint it existed for needs a cf_clearance cookie from a
    // Cloudflare zone we do not own, and was replaced by the server-side sync.
    // A connect-src entry for a host we never call is permission without purpose.
    expect(CONTENT_SECURITY_POLICY).not.toContain("leadconnectorhq.com");
    expect(policyFromNetlifyToml().csp).not.toContain("leadconnectorhq.com");
  });

  it("still allows what the type and the bot screen need", () => {
    // p.typekit.net in style-src: the kit CSS @imports p.css, which the browser
    // fetches as a STYLESHEET, not a font. Removing it fell the whole family
    // back to system sans in production — report-only never caught it, because
    // the @import fires before a violation listener can attach.
    expect(CONTENT_SECURITY_POLICY).toContain("style-src 'self' 'unsafe-inline'");
    expect(CONTENT_SECURITY_POLICY).toMatch(/style-src[^;]*https:\/\/p\.typekit\.net/);
    expect(CONTENT_SECURITY_POLICY).toMatch(/script-src[^;]*challenges\.cloudflare\.com/);
    expect(CONTENT_SECURITY_POLICY).toMatch(/frame-src[^;]*challenges\.cloudflare\.com/);
  });

  // The self-hosted videos (P1-74) are Prismic link-to-media files, served on
  // <repo>.cdn.prismic.io or on Prismic's S3 host. Without a media-src, a
  // <video> falls back to default-src 'self' and is blocked silently — and
  // Video.svelte then plays Vimeo, so the page looks fine and nothing is
  // self-hosted at all.
  it("lets <video> load Prismic media from either host it is served on", () => {
    const mediaSrc = (/(?:^|; )media-src ([^;]*)/.exec(CONTENT_SECURITY_POLICY)?.[1] ?? "").split(
      " ",
    );
    const allows = (url: string) => {
      const host = new URL(url).host;
      return mediaSrc.some((source) => {
        if (!source.startsWith("https://")) return false;
        const pattern = source.slice("https://".length);
        return pattern.startsWith("*.") ? host.endsWith(pattern.slice(1)) : host === pattern;
      });
    };
    expect(allows("https://reddoor-la.cdn.prismic.io/reddoor-la/abc_offer-1080.mp4")).toBe(true);
    expect(allows("https://prismic-io.s3.amazonaws.com/reddoor-la/abc_offer-1080.mp4")).toBe(true);
    expect(allows("https://media.reddoorla.com/reddoor-website/x/x-1080.mp4")).toBe(true);
    expect(allows("https://evil.example/reddoor-la/abc.mp4")).toBe(false);
  });
});

describe("applySecurityHeaders", () => {
  const html = () => new Response("<p>hi</p>", { headers: { "content-type": "text/html" } });
  const json = () => new Response("{}", { headers: { "content-type": "application/json" } });

  it("puts the CSP on HTML", () => {
    expect(applySecurityHeaders(html()).headers.get("content-security-policy")).toBe(
      CONTENT_SECURITY_POLICY,
    );
  });

  it("leaves the CSP off non-HTML", () => {
    // A JSON body has no content for a policy to govern, and the header would
    // ride on every response the funnel makes.
    expect(applySecurityHeaders(json()).headers.get("content-security-policy")).toBeNull();
  });

  it("still hardens non-HTML with the rest", () => {
    const r = applySecurityHeaders(json());
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("strict-transport-security")).toContain("max-age=31536000");
  });

  it("never overwrites a header the route already set", () => {
    // /reschedule, /cancel, /calendar and /meeting-outcome deliberately weaken
    // Referrer-Policy to `no-referrer`, because their URLs carry a credential.
    // A blanket overwrite here would quietly hand that credential back out.
    const r = new Response("<p>hi</p>", {
      headers: { "content-type": "text/html", "Referrer-Policy": "no-referrer" },
    });
    expect(applySecurityHeaders(r).headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("sends no referrer from a URL that is a credential, whatever the page renders", () => {
    const page = () => new Response("<p>hi</p>", { headers: { "content-type": "text/html" } });
    for (const path of ["/audit/tok", "/reschedule/abc", "/cancel/abc", "/calendar/abc"]) {
      const headers = applySecurityHeaders(page(), path).headers;
      expect(headers.get("referrer-policy"), path).toBe("no-referrer");
    }
    const paid = applySecurityHeaders(page(), "/shop/checkout/thank-you", "?session_id=cs_1");
    expect(paid.headers.get("referrer-policy")).toBe("no-referrer");
    expect(applySecurityHeaders(page(), "/contact").headers.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin",
    );
  });

  it("does not disturb a route's own cache directives", () => {
    const r = new Response("{}", {
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
    expect(applySecurityHeaders(r).headers.get("cache-control")).toBe("no-store");
  });
});

describe("the slice simulator is frameable by the CMS", () => {
  // Slice Machine (localhost:9999) and the Prismic Page Builder (prismic.io)
  // both load /slice-simulator in an iframe from another origin. SAMEORIGIN
  // plus `frame-ancestors 'self'` made every slice preview read "Error" the
  // day hooks.server.ts started applying the policy to dev responses.
  const html = () => new Response("<p>hi</p>", { headers: { "content-type": "text/html" } });

  it("drops X-Frame-Options and widens frame-ancestors on /slice-simulator only", () => {
    const r = applySecurityHeaders(html(), "/slice-simulator");
    expect(r.headers.get("x-frame-options")).toBeNull();
    const csp = r.headers.get("content-security-policy") ?? "";
    expect(csp).toContain(
      "frame-ancestors 'self' http://localhost:* https://*.prismic.io https://prismic.io",
    );
    // Only that directive changes; the rest of the policy is the site's.
    expect(csp.replace(/frame-ancestors[^;]*/, "frame-ancestors 'self'")).toBe(
      CONTENT_SECURITY_POLICY,
    );
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("keeps every other path locked to same-origin framing", () => {
    for (const pathname of [
      "/",
      "/contact",
      "/slice-simulator/extra",
      "/preview/slice-simulator",
    ]) {
      const r = applySecurityHeaders(html(), pathname);
      expect(r.headers.get("x-frame-options"), pathname).toBe("SAMEORIGIN");
      expect(r.headers.get("content-security-policy"), pathname).toContain(
        "frame-ancestors 'self';",
      );
    }
  });
});

describe("the checkout pages may load Stripe, and no other page may (P1-139)", () => {
  const html = () => new Response("<p>x</p>", { headers: { "content-type": "text/html" } });
  const csp = (path: string) =>
    applySecurityHeaders(html(), path).headers.get("Content-Security-Policy") ?? "";
  const directive = (policy: string, name: string) =>
    (new RegExp(`(?:^|; )${name} ([^;]*)`).exec(policy)?.[1] ?? "").split(" ");

  it("lets the payment step load Stripe.js, its frames and Link, and call Stripe's API", () => {
    for (const path of ["/shop/checkout", "/shop/checkout/payment", "/shop/checkout/thank-you"]) {
      const policy = csp(path);
      expect(directive(policy, "script-src")).toContain("https://js.stripe.com");
      expect(directive(policy, "frame-src")).toEqual(
        expect.arrayContaining([
          "https://js.stripe.com",
          "https://hooks.stripe.com",
          "https://*.link.com",
        ]),
      );
      expect(directive(policy, "connect-src")).toContain("https://api.stripe.com");
      // Everything the rest of the site needs is still there.
      for (const d of CONTENT_SECURITY_POLICY.split("; ")) {
        const [name, ...sources] = d.split(" ");
        expect(directive(policy, name)).toEqual(expect.arrayContaining(sources));
      }
      const permissions = applySecurityHeaders(html(), path).headers.get("Permissions-Policy");
      expect(permissions).toContain('payment=(self "https://js.stripe.com"');
    }
  });

  it("keeps Stripe out of every other page's policy, the shop and cart included", () => {
    for (const path of ["/", "/shop", "/shop/cart", "/shop/checkoutx", "/contact"]) {
      expect(csp(path)).not.toContain("stripe.com");
      expect(applySecurityHeaders(html(), path).headers.get("Permissions-Policy")).toContain(
        "payment=()",
      );
    }
  });
});
