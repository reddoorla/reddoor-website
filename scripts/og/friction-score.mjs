/**
 * Draw /friction-score's share card from the page itself: the headline beside
 * the tilted certificate, on the hero's paper. The certificate is the live
 * component, so a change to it is one re-run away from the card, which #446's
 * hand-drawn card was not.
 *
 * Run from the repo root, against a server that serves the page (dev serves
 * it, and since the survey launched so does every deploy):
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

// The certificate's box and turn are the hero's own at 1440 (fitted to Tim's
// mock-up, 5575:253, in #447; the turn refitted with the sheet's bow to
// Tim's PNG): perspective is 5.436 × the box's width. The shadow and light
// are the sheet's own (FrictionScorecardSheet), so the card adds none.
const CERT_WIDTH = 600;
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
    position: absolute !important; left: 585px !important; top: 150px !important;
    bottom: auto !important; width: ${CERT_WIDTH}px !important; margin: 0 !important;
  }
  .tilt {
    transform: perspective(${(5.436 * CERT_WIDTH).toFixed(0)}px) rotateZ(18.273deg)
      rotateX(27.09deg) rotateY(-7.792deg) !important;
  }
`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    reducedMotion: "reduce",
  });
  // The card's CSS goes in before the page's scripts run: the certificate is
  // drawn with WebGL from the layout it finds, and a turn or size changed
  // after that drawing would leave the canvas stale.
  await page.addInitScript((css) => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = css;
      document.head.appendChild(style);
    });
  }, CARD_CSS);
  const res = await page.goto(`${BASE}/friction-score`, { waitUntil: "networkidle" });
  if (!res?.ok()) throw new Error(`${BASE}/friction-score answered ${res?.status()}`);
  await page.evaluate(() => document.fonts.ready);
  // The WebGL sheet, where the browser has WebGL2; the HTML one otherwise.
  const gl = await page
    .waitForSelector(".sheet[data-gl]", { state: "attached", timeout: 15000 })
    .then(
      () => true,
      () => false,
    );
  await page.waitForTimeout(300);
  await page.screenshot({
    path: OUT,
    type: "jpeg",
    quality: 88,
    clip: { x: 0, y: 0, width: 1200, height: 630 },
  });
  console.log(`wrote ${OUT} (${gl ? "WebGL" : "HTML"} sheet)`);
} finally {
  await browser.close();
}
