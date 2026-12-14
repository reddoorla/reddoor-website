/**
 * Draw /friction-score's share card from the page itself: the headline beside
 * Tim's certificate mock-up, on the hero's paper. It draws whatever the hero
 * shows, so a change there is one re-run away from the card, which #446's
 * hand-drawn card was not.
 *
 * Run from the repo root, against a server that serves the page (dev serves
 * it; production 404s it until the quiz ships):
 *   pnpm dev                                   # in another shell
 *   node scripts/og/friction-score.mjs [http://localhost:5173]
 * Output: src/lib/assets/og/friction-score.jpg (1200×630), committed like any
 * asset. Look at it before committing.
 */
import { chromium } from "@playwright/test";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = resolve(ROOT, "src/lib/assets/og/friction-score.jpg");
const BASE = process.argv[2] ?? "http://localhost:5173";

// The certificate is the hero's own image of it: Tim's photographed mock-up.
const CERT_WIDTH = 680;
const CARD_CSS = `
  .page > :not(.hero), body > footer, footer { display: none !important; }
  .hero { height: 630px; overflow: hidden; }
  .lead, .hero .cta { display: none !important; }
  .frame { padding: 0 0 0 68px !important; }
  /* header.bar, never bare .bar: the certificate's score bar is an svg.bar. */
  header.bar { padding-top: 22px !important; }
  .headline {
    position: absolute; left: 68px; top: 210px; margin: 0;
    max-width: 470px !important; font-size: 60px !important; line-height: 1.2 !important;
  }
  .certificate {
    position: absolute !important; left: 530px !important; top: 120px !important;
    bottom: auto !important; width: ${CERT_WIDTH}px !important; margin: 0 !important;
  }
`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    reducedMotion: "reduce",
  });
  const res = await page.goto(`${BASE}/friction-score`, { waitUntil: "networkidle" });
  if (!res?.ok()) throw new Error(`${BASE}/friction-score answered ${res?.status()}`);
  await page.addStyleTag({ content: CARD_CSS });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({
    path: OUT,
    type: "jpeg",
    quality: 88,
    clip: { x: 0, y: 0, width: 1200, height: 630 },
  });
  console.log(`wrote ${OUT}`);
} finally {
  await browser.close();
}
