/**
 * Where the certificate is drawn with WebGL (sheet-gl.ts), and where the
 * server-rendered HTML sheet stays.
 *
 * On a 1× screen of any kind, and on a desktop at any device pixel ratio.
 *
 * The 1× split (the operator, 2026-12-14: "Split: GL only at 1× DPR").
 * Measured on an edge-width instrument against one flat, unskewed strip, the
 * GL led the HTML by +10–17% at 1440 and 1280 wide at 1×, in Chromium and
 * WebKit. At 2× and 3× it was mixed: on retina desktops it was held back by a
 * 2048-texel cap, and on phones (390@3) it was behind, at a draw cost of
 * 0.6–0.7s of main thread on a phone-speed CPU. Phones keep the HTML.
 *
 * Desktops at any ratio (the operator, 2026-12-14: "what if we assume at
 * least modern performance on desktop"). A desktop is a screen whose primary
 * input is a mouse or trackpad that hovers, at least 1024 CSS px wide: the
 * pointer test leaves out phones and tablets, whose primary pointer is
 * coarse, and the width leaves out a phone that reports a fine pointer and
 * the 900 and 390 layouts. There the texture cap rises to 4096, which is what
 * the shader's 3 texels per device pixel need at 2× (4080 across at 1440 to
 * 1728 wide, where the certificate's stage stops growing).
 *
 * Decided once per load: a window moved to another screen keeps what it had.
 */
export const GL_MAX_DPR = 1.5;

/** A desktop, read with matchMedia once per load. */
export const DESKTOP_QUERY = "(pointer: fine) and (hover: hover) and (min-width: 1024px)";

/** The widest texture the GL builds: elsewhere, and on a desktop. Above 2×
    the desktop cap gives fewer than 3 texels per device pixel (2 at 3×), and
    keeps the two textures near 130 MB with their mipmaps. */
export const TEXTURE_CAP = 2048;
export const DESKTOP_TEXTURE_CAP = 4096;

/** Whether a page loaded at this device pixel ratio, on a desktop or not,
    draws the GL sheet. */
export function drawsGL(devicePixelRatio: number, desktop = false): boolean {
  if (!(Number.isFinite(devicePixelRatio) && devicePixelRatio > 0)) return false;
  return desktop || devicePixelRatio < GL_MAX_DPR;
}

/** The texture cap for a page that draws the GL sheet. */
export function textureCap(desktop: boolean): number {
  return desktop ? DESKTOP_TEXTURE_CAP : TEXTURE_CAP;
}
