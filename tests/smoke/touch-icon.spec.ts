import { test, expect } from "@playwright/test";

// Tim, 2026-12-09: Safari's start page showed reddoorla.com as a generic
// letter tile because the site had no apple-touch-icon. Safari and iOS want
// a 180×180 PNG with no alpha (they fill transparency with black), so the
// served file's header is checked, not just its status.

test(
  "the home page links an opaque 180×180 apple-touch-icon that serves",
  { tag: "@smoke" },
  async ({ page, request }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const href = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
    expect(href).toBeTruthy();

    const res = await request.get(new URL(href!, page.url()).pathname);
    expect(res.status()).toBe(200);
    const png = await res.body();
    expect(Array.from(png.subarray(0, 4))).toEqual([137, 80, 78, 71]);
    // IHDR: width and height at 16 and 20, colour type at 25.
    expect(png.readUInt32BE(16)).toBe(180);
    expect(png.readUInt32BE(20)).toBe(180);
    // 2 is truecolour and 0 greyscale; 4 and 6 carry alpha. Either of the
    // two can still be made transparent by a tRNS chunk, so walk the chunks.
    expect([0, 2]).toContain(png[25]);
    const chunks: string[] = [];
    for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
      chunks.push(png.toString("latin1", at + 4, at + 8));
    }
    expect(chunks).toContain("IEND");
    expect(chunks).not.toContain("tRNS");
  },
);
