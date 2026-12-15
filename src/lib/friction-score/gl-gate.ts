/**
 * Where the certificate is drawn with WebGL (sheet-gl.ts), and where the
 * server-rendered HTML sheet stays.
 *
 * Only below 1.5× (the operator, 2026-12-14: "Split: GL only at 1× DPR").
 * Measured on an edge-width instrument against one flat, unskewed strip, the
 * GL led the HTML by +10–17% at 1440 and 1280 wide at 1×, in Chromium and
 * WebKit. At 2× and 3× it was mixed: ahead at 900@2 (both engines) and at
 * 390@2 in Chromium, behind on retina desktops in WebKit (0.76 against the
 * HTML's 1.00) and at 390@3 in both, and a draw cost 0.6–0.7s of main thread
 * on a phone-speed CPU. Those denser screens keep the HTML. The HTML's
 * softness, where it had any, came from its #scorecard-ink filter, not from
 * the bow.
 *
 * Decided once per load: a window moved to another screen keeps what it had.
 */
export const GL_MAX_DPR = 1.5;

/** Whether a page loaded at this device pixel ratio draws the GL sheet. */
export function drawsGL(devicePixelRatio: number): boolean {
  return Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 && devicePixelRatio < GL_MAX_DPR;
}
