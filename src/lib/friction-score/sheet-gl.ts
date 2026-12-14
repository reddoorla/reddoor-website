/**
 * The bowed certificate, drawn with WebGL (the operator, 2026-12-14: "try 1,
 * if that doesn't work we'll use webgl"; #453).
 *
 * The server renders the sheet as HTML: eight copies of FrictionScorecard,
 * each clipped to a strip and skewed onto the bow. Skewing a copy resamples
 * it, and in Chromium that softens the certificate (Laplacian variance of the
 * ink 0.77 to 0.81 of the same page drawn as one unskewed strip). Drawing the
 * sheet at twice its size first did not help: Chromium folds the scale back
 * into the raster at 390. So on the client this module replaces the strips with
 * one canvas, and the HTML stays as the fallback (no JS, no WebGL2, a
 * cross-origin logo that will not load with CORS, a lost context).
 *
 * How it draws:
 * 1. The certificate is drawn flat into two Canvas 2D surfaces at the
 *    device's resolution and more: the paper and the logo card on one, the
 *    ink on the other. Every position, font, size and colour is read from the
 *    HTML fallback's first copy (its computed style, in CSS pixels, before
 *    any transform), so FrictionScorecard.svelte stays the one description of
 *    the certificate and this module only copies it.
 * 2. WebGL bends the two textures on the same parabola as the strips (bow.ts),
 *    as a 64-column mesh, sampling through mipmaps. The ink is printed in the
 *    shader: laid down at its own opacity, displaced by a hair of noise as
 *    FrictionScorecard's #scorecard-ink does, then the light is multiplied
 *    over both, as the HTML's .light does.
 * 3. The page's own CSS (the hero's 3D turn, the sheet's contact shadow and
 *    the ground shadows) applies to the canvas as it did to the strips.
 *
 * Words on the canvas are pixels: nothing here is findable or read out. The
 * sheet's role="img" label is unchanged.
 */
import { SAG, bowMesh } from "./bow";

/** The textures' resolution, as a multiple of the canvas's. The shader takes
    four samples per canvas pixel, one per texel of this 2 × 2, so each pixel
    is the average of the certificate over its own footprint, as a browser
    rasterises text. A 1:1 bilinear sample instead blurs by up to half a pixel
    wherever the bow shifts the sheet by a fraction of one. */
const TEXTURE_SCALE = 3;
/** No texture wider than this, whatever the device. */
const MAX_TEXTURE = 2048;
const MESH = bowMesh();
/** The ink's roughness, as a multiple of #scorecard-ink's 0.8 px. Its
    nominal value; the noise differs in kind (see FRAG), so it is not a
    measured match. */
const ROUGH = 1;

/** One run of text in one style. */
export interface Run {
  text: string;
  font: string;
  color: string;
}

/**
 * CSS's `white-space: normal` over a block's runs: every stretch of
 * whitespace, across runs, becomes one space, and the line's ends are
 * trimmed. Empty runs are dropped.
 */
export function collapseRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  let lastSpace = true; // trims the start
  for (const r of runs) {
    let text = "";
    for (const ch of r.text) {
      if (/\s/.test(ch)) {
        if (!lastSpace) text += " ";
        lastSpace = true;
      } else {
        text += ch;
        lastSpace = false;
      }
    }
    if (text) out.push({ ...r, text });
  }
  // Trim the end.
  for (let i = out.length - 1; i >= 0; i--) {
    out[i] = { ...out[i], text: out[i].text.replace(/ +$/, "") };
    if (out[i].text) break;
    out.pop();
  }
  return out;
}

/**
 * Greedy line breaking, as a browser does for `white-space: normal`: break at
 * spaces; a word wider than the line is broken between letters only when
 * `anywhere` (CSS `overflow-wrap: anywhere`), otherwise it overflows. With
 * `wrap` false, one line. A space that ends a line is dropped.
 */
export function wrapRuns(
  runs: Run[],
  maxWidth: number,
  measure: (text: string, font: string) => number,
  { wrap = true, anywhere = false } = {},
): Run[][] {
  if (!wrap) return [runs];
  type Piece = Run & { width: number };
  // Words and spaces, each a list of styled pieces.
  const tokens: { space: boolean; pieces: Piece[] }[] = [];
  for (const r of runs) {
    for (const part of r.text.split(/( )/)) {
      if (!part) continue;
      const space = part === " ";
      const piece = { ...r, text: part, width: measure(part, r.font) };
      const last = tokens[tokens.length - 1];
      if (last && last.space === space && !space) last.pieces.push(piece);
      else tokens.push({ space, pieces: [piece] });
    }
  }
  const lines: Piece[][] = [[]];
  let x = 0;
  const widthOf = (ps: Piece[]) => ps.reduce((s, p) => s + p.width, 0);
  for (const t of tokens) {
    const line = lines[lines.length - 1];
    const w = widthOf(t.pieces);
    if (t.space) {
      if (line.length) {
        line.push(...t.pieces);
        x += w;
      }
      continue;
    }
    if (x + w <= maxWidth + 0.01 || !line.length) {
      if (line.length || w <= maxWidth + 0.01 || !anywhere) {
        line.push(...t.pieces);
        x += w;
        continue;
      }
    }
    // The word goes to a new line (dropping the space that ended this one)...
    while (line.length && line[line.length - 1].text === " ") x -= line.pop()!.width;
    if (line.length) {
      lines.push([]);
      x = 0;
    }
    // ...and, if it is wider than a line and may break anywhere, it is
    // broken between letters.
    for (const p of t.pieces) {
      if (!anywhere || x + p.width <= maxWidth + 0.01) {
        lines[lines.length - 1].push(p);
        x += p.width;
        continue;
      }
      let chunk = "";
      for (const ch of p.text) {
        const cw = measure(chunk + ch, p.font);
        if (x + cw > maxWidth + 0.01 && (chunk || lines[lines.length - 1].length)) {
          if (chunk)
            lines[lines.length - 1].push({ ...p, text: chunk, width: measure(chunk, p.font) });
          lines.push([]);
          x = 0;
          chunk = ch;
        } else chunk += ch;
      }
      if (chunk) {
        const width = measure(chunk, p.font);
        lines[lines.length - 1].push({ ...p, text: chunk, width });
        x += width;
      }
    }
  }
  for (const line of lines) while (line.length && line[line.length - 1].text === " ") line.pop();
  return lines
    .filter((l, i) => l.length || i === 0)
    .map((l) => l.map(({ text, font, color }) => ({ text, font, color })));
}

// ---------------------------------------------------------------------------
// Reading the HTML fallback's layout

const num = (v: string) => parseFloat(v) || 0;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A length from a computed `translate` (its first value), in px. */
function translateX(value: string, width: number): number {
  if (!value || value === "none") return 0;
  const first = value.split(" ")[0];
  return first.endsWith("%") ? (num(first) / 100) * width : num(first);
}

/**
 * An element's border box in `root`'s coordinates, in CSS pixels, from
 * computed styles alone: no transform of the page or the strip is in it, and
 * nothing is rounded to whole pixels (offsetLeft is).
 */
function boxIn(el: Element, root: Element): Box {
  const c = getComputedStyle(el);
  const w =
    num(c.width) + (c.boxSizing === "border-box" ? 0 : num(c.paddingLeft) + num(c.paddingRight));
  const h =
    num(c.height) + (c.boxSizing === "border-box" ? 0 : num(c.paddingTop) + num(c.paddingBottom));
  if (el === root) return { x: 0, y: 0, w, h };
  const parent = el.parentElement!;
  const p = boxIn(parent, root);
  const pc = getComputedStyle(parent);
  if (c.position === "absolute") {
    return { x: p.x + num(c.left) + translateX(c.translate, w), y: p.y + num(c.top), w, h };
  }
  if (pc.display === "flex") {
    // Centred in the parent's content box (the logo's card).
    const cw = p.w - num(pc.paddingLeft) - num(pc.paddingRight);
    const ch = p.h - num(pc.paddingTop) - num(pc.paddingBottom);
    return {
      x: p.x + num(pc.paddingLeft) + (cw - w) / 2,
      y: p.y + num(pc.paddingTop) + (ch - h) / 2,
      w,
      h,
    };
  }
  // A block in flow: below its previous siblings, margins collapsing.
  let y = num(pc.paddingTop);
  let prevBottom = 0;
  for (const sib of parent.children) {
    const sc = getComputedStyle(sib);
    if (sc.position === "absolute" || sc.display === "none") continue;
    y += Math.max(prevBottom, num(sc.marginTop));
    if (sib === el) break;
    y += num(sc.height) + num(sc.paddingTop) + num(sc.paddingBottom);
    prevBottom = num(sc.marginBottom);
  }
  return { x: p.x + num(pc.paddingLeft) + num(c.marginLeft), y: p.y + y, w, h };
}

/** A CSS font shorthand with its size multiplied by `scale`. */
export function scaleFont(font: string, scale: number): string {
  return font.replace(/(\d*\.?\d+)px/, (_, n) => `${Number(n) * scale}px`);
}

function fontOf(c: CSSStyleDeclaration, scale: number): string {
  return `${c.fontStyle} ${c.fontWeight} ${num(c.fontSize) * scale}px ${c.fontFamily}`;
}

/** The runs a text block prints: its ::before (data-text), its text and its
    inline children's, and its ::after (data-after), in order. */
function blockRuns(block: HTMLElement, scale: number): Run[] {
  const runs: Run[] = [];
  const add = (text: string | undefined, el: Element) => {
    if (!text) return;
    const c = getComputedStyle(el);
    runs.push({ text, font: fontOf(c, scale), color: c.color });
  };
  add(block.dataset.text, block);
  for (const node of block.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) add(node.textContent ?? "", block);
    else if (node instanceof HTMLElement) {
      add(node.dataset.text, node);
      add(node.textContent ?? "", node);
      add(node.dataset.after, node);
    }
  }
  add(block.dataset.after, block);
  return collapseRuns(runs);
}

function loadImage(src: string, crossOrigin: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image did not load: ${src}`));
    img.src = src;
  });
}

/** An image the canvas can draw without tainting itself. */
async function drawable(img: HTMLImageElement): Promise<HTMLImageElement> {
  const src = img.currentSrc || img.src;
  const cross = new URL(src, location.href).origin !== location.origin;
  if (!cross && img.complete && img.naturalWidth) return img;
  const fresh = await loadImage(src, cross);
  await fresh.decode().catch(() => {});
  return fresh;
}

/** Whether the HTML paints the element (the sheet hides its paper with
    opacity, which this does not read, so a hidden sheet can still be drawn). */
const shown = (el: Element) => getComputedStyle(el).visibility !== "hidden";

function roundRect(ctx: CanvasRenderingContext2D, b: Box, r: number) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(b.x, b.y, b.w, b.h, r);
  else ctx.rect(b.x, b.y, b.w, b.h);
}

/**
 * The certificate drawn flat: `base` (the paper, the logo's card and logo)
 * and `ink` (everything printed), each `scale` texture pixels per CSS pixel.
 */
async function paint(card: HTMLElement, scale: number) {
  const cardBox = boxIn(card, card);
  const W = Math.round(cardBox.w * scale);
  const H = Math.round(cardBox.h * scale);
  const make = () => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    return [c, c.getContext("2d")!] as const;
  };
  const [base, b] = make();
  const [ink, k] = make();
  const s = (box: Box): Box => ({
    x: box.x * scale,
    y: box.y * scale,
    w: box.w * scale,
    h: box.h * scale,
  });

  // Fonts first: a canvas draws with whatever face has loaded.
  const blocks = [...card.querySelectorAll<HTMLElement>("p, h2, li")];
  // Fonts at the size the page laid them out: lines break where the HTML's do
  // (glyph advances do not scale exactly with the font size).
  const allRuns = blocks.map((el) => blockRuns(el, 1));
  await Promise.all(allRuns.flat().map((r) => document.fonts.load(r.font, r.text).catch(() => [])));

  // The card's own background, then the paper.
  b.fillStyle = getComputedStyle(card).backgroundColor;
  b.fillRect(0, 0, W, H);
  const paper = card.querySelector<HTMLImageElement>(":scope > img.paper");
  if (paper && shown(paper)) b.drawImage(await drawable(paper), 0, 0, W, H);

  // The logo's card and the logo, contained in its box.
  const logo = card.querySelector<HTMLElement>(":scope > .logo");
  if (logo && shown(logo)) {
    const lc = getComputedStyle(logo);
    const box = s(boxIn(logo, card));
    b.fillStyle = lc.backgroundColor;
    roundRect(b, box, num(lc.borderTopLeftRadius) * scale);
    b.fill();
    const img = logo.querySelector("img");
    if (img && shown(img)) {
      const ib = s(boxIn(img, card));
      const im = await drawable(img);
      const f = Math.min(ib.w / im.naturalWidth, ib.h / im.naturalHeight);
      const w = im.naturalWidth * f;
      const h = im.naturalHeight * f;
      b.drawImage(im, ib.x + (ib.w - w) / 2, ib.y + (ib.h - h) / 2, w, h);
    }
  }

  // The ink: each printed element at its own opacity.
  const measure = (text: string, font: string) => {
    k.font = font;
    return k.measureText(text).width;
  };
  for (const el of card.children) {
    if (el.matches(".paper, .logo, .ink-filter") || !shown(el)) continue;
    k.globalAlpha = num(getComputedStyle(el).opacity || "1");
    if (el instanceof SVGSVGElement) {
      drawBar(k, el, s(boxIn(el, card)), scale);
      continue;
    }
    const own = el.matches("p, h2, li") ? [el] : [...el.querySelectorAll("p, h2, li")];
    for (const block of own as HTMLElement[]) {
      if (!shown(block)) continue;
      const runs = allRuns[blocks.indexOf(block)];
      const bc = getComputedStyle(block);
      const css = boxIn(block, card);
      const box = s(css);
      const lines = wrapRuns(runs, css.w, measure, {
        wrap: bc.whiteSpace !== "nowrap",
        anywhere: bc.overflowWrap === "anywhere",
      });
      const lh = (bc.lineHeight === "normal" ? num(bc.fontSize) * 1.2 : num(bc.lineHeight)) * scale;
      k.font = fontOf(bc, scale);
      const m = k.measureText("Hg");
      const asc = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent;
      const desc = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
      lines.forEach((line, i) => {
        // CSS's half-leading: the glyphs' ascent and descent centred in the line.
        const baseline = box.y + i * lh + (lh - (asc + desc)) / 2 + asc;
        let x = box.x;
        for (const r of line) {
          const advance = measure(r.text, r.font) * scale;
          k.font = scaleFont(r.font, scale);
          k.fillStyle = r.color;
          k.fillText(r.text, x, baseline);
          x += advance;
        }
      });
    }
  }
  k.globalAlpha = 1;
  return { base, ink };
}

/** FrictionScorecard's bar, an SVG with preserveAspectRatio="none": its rects
    stretch with the box, its ticks keep a stroke in CSS pixels. */
function drawBar(ctx: CanvasRenderingContext2D, svg: SVGSVGElement, box: Box, scale: number) {
  const vb = svg.viewBox.baseVal;
  const sx = box.w / vb.width;
  const sy = box.h / vb.height;
  const a = (el: Element, name: string) => num(el.getAttribute(name) ?? "0");
  for (const el of svg.children) {
    const c = getComputedStyle(el);
    if (el.tagName === "rect") {
      ctx.fillStyle = c.fill;
      ctx.fillRect(
        box.x + a(el, "x") * sx,
        box.y + a(el, "y") * sy,
        a(el, "width") * sx,
        a(el, "height") * sy,
      );
    } else if (el.tagName === "line") {
      ctx.strokeStyle = c.stroke;
      ctx.lineWidth = num(c.strokeWidth) * scale;
      ctx.beginPath();
      ctx.moveTo(box.x + a(el, "x1") * sx, box.y + a(el, "y1") * sy);
      ctx.lineTo(box.x + a(el, "x2") * sx, box.y + a(el, "y2") * sy);
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------------------
// WebGL

// The vertex shader bends the flat certificate (u, v) onto the bow, in the
// sheet's own CSS pixels, then carries it through the page's turn: u_h is the
// turn's 3 × 3 projective map from the sheet's plane into the canvas's
// pixels. The divide by w is left to the GPU so the textures are sampled with
// perspective. With u_shadow > 0 it draws the contact shadow instead: the
// outline moved down by that many pixels and grown by u_spread.
const VERT = `#version 300 es
in vec2 a_uv;
uniform vec2 u_sheet;    // the sheet's size in CSS pixels
uniform float u_sag;
uniform mat3 u_h;
uniform vec2 u_canvas;   // the canvas's size in its pixels
uniform float u_shadow;
uniform float u_spread;
out vec2 v_uv;
out vec2 v_px;
void main() {
  vec2 uv = a_uv;
  if (u_shadow > 0.0) uv = mix(-u_spread / u_sheet, 1.0 + u_spread / u_sheet, a_uv);
  float d = 1.0 - (2.0 * uv.x - 1.0) * (2.0 * uv.x - 1.0);
  vec2 p = vec2(uv.x * u_sheet.x, uv.y * u_sheet.y + u_sag * u_sheet.x * d + u_shadow);
  vec3 q = u_h * vec3(p, 1.0);
  gl_Position = vec4(q.x * 2.0 / u_canvas.x - q.z, q.z - q.y * 2.0 / u_canvas.y, 0.0, q.z);
  v_uv = uv;
  v_px = uv * u_sheet;
}`;

// The ink's roughness copies #scorecard-ink: fractal noise at 0.9 cycles per
// CSS pixel of the certificate, displacing it by up to 0.8 px times the noise
// less a half, across and down. Value noise spreads wider than the filter's
// feTurbulence, which keeps near a half, so u_rough scales it down to read
// the same (measured against the HTML, see the PR).
const FRAG = `#version 300 es
precision highp float;
#define TAPS ${TEXTURE_SCALE}
uniform sampler2D u_base;
uniform sampler2D u_ink;
uniform vec2 u_sheet;
uniform float u_rough;
uniform float u_shadow;
uniform float u_spread;
uniform float u_shadowAlpha;
in vec2 v_uv;
in vec2 v_px;
out vec4 o;
uint hash(uvec2 p) {
  uint h = p.x * 1597334677u ^ p.y * 3812015801u;
  h ^= h >> 16; h *= 2246822519u; h ^= h >> 13; h *= 3266489917u; h ^= h >> 16;
  return h;
}
float value(vec2 p, uint seed) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  uvec2 c = uvec2(ivec2(i) + 4096) + uvec2(seed, seed * 7u);
  float a = float(hash(c)) / 4294967295.0;
  float b = float(hash(c + uvec2(1u, 0u))) / 4294967295.0;
  float e = float(hash(c + uvec2(0u, 1u))) / 4294967295.0;
  float d = float(hash(c + uvec2(1u, 1u))) / 4294967295.0;
  return mix(mix(a, b, f.x), mix(e, d, f.x), f.y);
}
float fractal(vec2 p, uint seed) {
  return (value(p, seed) * 2.0 + value(p * 2.0, seed + 31u)) / 3.0;
}
void main() {
  if (u_shadow > 0.0) {
    // A soft-edged copy of the outline: full inside, fading over u_spread
    // either side of the edge.
    vec2 e = min(v_px, u_sheet - v_px);
    float inside = min(e.x, e.y);
    o = vec4(0.0, 0.0, 0.0, 1.0) * u_shadowAlpha * smoothstep(-u_spread, u_spread, inside);
    return;
  }
  vec2 n = vec2(fractal(v_px * 0.9, 1u), fractal(v_px * 0.9, 2u)) - 0.5;
  vec2 d = u_rough * 0.8 * n / u_sheet;
  // Four samples over the pixel's footprint, each through the mip level that
  // suits a quarter of it: level 0 while the textures hold two texels per
  // canvas pixel.
  vec2 dx = dFdx(v_uv) / float(TAPS);
  vec2 dy = dFdy(v_uv) / float(TAPS);
  vec4 ink = vec4(0.0);
  vec4 base = vec4(0.0);
  for (int j = 0; j < TAPS; j++) {
    for (int i = 0; i < TAPS; i++) {
      vec2 off = (float(i) + 0.5 - float(TAPS) * 0.5) * dx + (float(j) + 0.5 - float(TAPS) * 0.5) * dy;
      ink += textureGrad(u_ink, v_uv + d + off, dx, dy);
      base += textureGrad(u_base, v_uv + off, dx, dy);
    }
  }
  ink /= float(TAPS * TAPS);
  base /= float(TAPS * TAPS);
  vec4 c = ink + base * (1.0 - ink.a);
  // The light, as the HTML's .light multiplies it: brightest at the upper
  // left, 240/255 at the right edge from 12% across, 247/255 at the bottom
  // from 15% down.
  float lx = mix(1.0, 240.0 / 255.0, clamp((v_uv.x - 0.12) / 0.88, 0.0, 1.0));
  float ly = mix(1.0, 247.0 / 255.0, clamp((v_uv.y - 0.15) / 0.85, 0.0, 1.0));
  o = vec4(c.rgb * lx * ly, c.a);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(sh) ?? "shader");
  return sh;
}

function texture(gl: WebGL2RenderingContext, unit: number, source: HTMLCanvasElement) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/** A 3 × 3 projective map, row-major: [x', y', w'] = m · [x, y, 1]. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

/** The plane z = 0 of a CSS 4 × 4 transform, as a 3 × 3 projective map. */
export function planeOf(m: DOMMatrixReadOnly): Mat3 {
  return [m.m11, m.m21, m.m41, m.m12, m.m22, m.m42, m.m14, m.m24, m.m44];
}

export function project(h: Mat3, x: number, y: number): [number, number] {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

/**
 * Where the sheet is turned. The page lays the sheet on the desk with a CSS
 * 3D transform on an ancestor (the hero's .tilt). A canvas inside that
 * ancestor would be a picture the browser then resamples under the turn,
 * which blurs it more than the strips ever were (Chromium rasterises HTML
 * under a transform, but only resamples a canvas). So the canvas is put
 * beside the turned ancestor, in its parent, and the shader does the turn.
 *
 * Returns the parent the canvas goes in and the map from the sheet's own CSS
 * pixels to that parent's, or null if the layout is not one this can follow
 * (then the HTML stays).
 */
function placement(
  sheet: HTMLElement,
): { host: HTMLElement; before: Element | null; h: Mat3 } | null {
  let turn: HTMLElement | null = null;
  for (let el = sheet.parentElement; el && el !== document.body; el = el.parentElement) {
    if (getComputedStyle(el).transform !== "none") {
      if (turn) return null; // two turns: not followed
      turn = el;
    }
  }
  const host = (turn ?? sheet).parentElement;
  if (!host || getComputedStyle(host).position === "static") return null;
  const offsetIn = (el: HTMLElement) => {
    let x = 0;
    let y = 0;
    for (let e: Element | null = el; e && e !== host; e = (e as HTMLElement).offsetParent) {
      if (!(e instanceof HTMLElement) || !e.offsetParent) return null;
      x += e.offsetLeft;
      y += e.offsetTop;
    }
    return [x, y] as const;
  };
  const at = offsetIn(sheet);
  if (!at) return null;
  let m = new DOMMatrix().translate(at[0], at[1]);
  if (turn) {
    const t = offsetIn(turn);
    if (!t) return null;
    const c = getComputedStyle(turn);
    const [ox, oy] = c.transformOrigin.split(" ").map(num);
    m = new DOMMatrix()
      .translate(t[0] + ox, t[1] + oy)
      .multiply(new DOMMatrix(c.transform))
      .translate(-ox, -oy)
      .translate(at[0] - t[0], at[1] - t[1]);
  }
  return { host, before: turn ? (turn.nextSibling as Element | null) : null, h: planeOf(m) };
}

/** The most the map stretches a CSS pixel of the sheet, over its corners and
    middle (a turn with perspective stretches the near side most). */
export function localScale(h: Mat3, w: number, hgt: number): number {
  let most = 0;
  for (const [x, y] of [
    [0, 0],
    [w, 0],
    [0, hgt],
    [w, hgt],
    [w / 2, hgt / 2],
  ]) {
    const [px, py] = project(h, x, y);
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
    ]) {
      const [qx, qy] = project(h, x + dx, y + dy);
      most = Math.max(most, Math.hypot(qx - px, qy - py));
    }
  }
  return most;
}

export interface SheetGL {
  /** Draw again from the HTML (after its props change). */
  redraw(): void;
  destroy(): void;
}

/** The contact shadow, from .paper's drop-shadow(0 0.08cqw 0.1cqw rgb(0 0 0 / 0.3)):
    offset and blur radius in sheet widths. */
const SHADOW = { dy: 0.0008, blur: 0.001, alpha: 0.3 };

/**
 * Draws `sheet` (a FrictionScorecardSheet) into a canvas of its own beside
 * the page's turn, and calls `onState(true)` once the canvas holds the
 * certificate, so the sheet can hide its paper; `onState(false)` whenever
 * the HTML should show again. Returns null where there is no WebGL2 or the
 * layout is not one it can follow.
 */
export function mountSheetGL(
  sheet: HTMLElement,
  onState: (drawn: boolean) => void,
): SheetGL | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.dataset.sheetGl = "";
  canvas.style.cssText = "position:absolute;pointer-events:none;margin:0;";
  const gl = canvas.getContext("webgl2", {
    antialias: true,
    premultipliedAlpha: true,
    alpha: true,
  });
  if (!gl || !placement(sheet)) return null;

  let prog: WebGLProgram | null = null;
  let textures: (WebGLTexture | null)[] = [];
  let pending = 0;
  let dead = false;

  function setup() {
    prog = gl!.createProgram()!;
    gl!.attachShader(prog, compile(gl!, gl!.VERTEX_SHADER, VERT));
    gl!.attachShader(prog, compile(gl!, gl!.FRAGMENT_SHADER, FRAG));
    gl!.bindAttribLocation(prog, 0, "a_uv");
    gl!.linkProgram(prog);
    if (!gl!.getProgramParameter(prog, gl!.LINK_STATUS))
      throw new Error(gl!.getProgramInfoLog(prog) ?? "link");
    gl!.bindBuffer(gl!.ARRAY_BUFFER, gl!.createBuffer());
    gl!.bufferData(gl!.ARRAY_BUFFER, MESH, gl!.STATIC_DRAW);
    gl!.enableVertexAttribArray(0);
    gl!.vertexAttribPointer(0, 2, gl!.FLOAT, false, 0, 0);
  }

  async function draw() {
    const ticket = ++pending;
    const card = sheet.querySelector<HTMLElement>(".strip .scorecard");
    const place = placement(sheet);
    const sw = num(getComputedStyle(sheet).width);
    const sh = num(getComputedStyle(sheet).height);
    if (!card || !place || !sw) return void onState(false);
    const dpr = window.devicePixelRatio || 1;

    // The canvas covers the turned sheet and its contact shadow, on whole
    // device pixels.
    const pad = 2;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let i = 0; i <= 32; i++) {
      const u = i / 32;
      for (const v of [0, 1]) {
        const [x, y] = project(
          place.h,
          u * sw,
          v * sh + SAG * sw * (1 - (2 * u - 1) ** 2) + v * SHADOW.dy * sw,
        );
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
    const hostBox = place.host.getBoundingClientRect();
    const ox = place.host.clientLeft + hostBox.left;
    const oy = place.host.clientTop + hostBox.top;
    const left = Math.floor((ox + x0 - pad) * dpr) / dpr - ox;
    const top = Math.floor((oy + y0 - pad) * dpr) / dpr - oy;
    const cw = Math.ceil((x1 + pad - left) * dpr);
    const ch = Math.ceil((y1 + pad - top) * dpr);

    // TEXTURE_SCALE texels per device pixel where the turn draws the sheet
    // largest.
    const cap = Math.min(MAX_TEXTURE, gl!.getParameter(gl!.MAX_TEXTURE_SIZE) as number);
    const cardW = num(getComputedStyle(card).width);
    const onScreen = Math.max(1, localScale(place.h, sw, sh));
    const texScale = Math.min(dpr * TEXTURE_SCALE * onScreen * (sw / cardW), cap / cardW);
    const { base, ink } = await paint(card, texScale);
    if (dead || ticket !== pending || gl!.isContextLost()) return;

    if (!prog) setup();
    for (const t of textures) gl!.deleteTexture(t);
    textures = [texture(gl!, 0, base), texture(gl!, 1, ink)];
    if (canvas.parentElement !== place.host) place.host.insertBefore(canvas, place.before);
    Object.assign(canvas.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${cw / dpr}px`,
      height: `${ch / dpr}px`,
    });
    canvas.width = cw;
    canvas.height = ch;

    // Sheet pixels → host pixels (the turn) → canvas pixels.
    const [a, b, c, d, e, f, g, hh, i] = place.h;
    const h: Mat3 = [
      dpr * (a - left * g),
      dpr * (b - left * hh),
      dpr * (c - left * i),
      dpr * (d - top * g),
      dpr * (e - top * hh),
      dpr * (f - top * i),
      g,
      hh,
      i,
    ];
    gl!.viewport(0, 0, cw, ch);
    gl!.useProgram(prog);
    const u = (name: string) => gl!.getUniformLocation(prog!, name);
    gl!.uniform1i(u("u_base"), 0);
    gl!.uniform1i(u("u_ink"), 1);
    gl!.uniform2f(u("u_sheet"), sw, sh);
    gl!.uniform1f(u("u_sag"), SAG);
    // GLSL's mat3 is column-major: transpose.
    gl!.uniformMatrix3fv(u("u_h"), true, h);
    gl!.uniform2f(u("u_canvas"), cw, ch);
    gl!.uniform1f(u("u_rough"), ROUGH);
    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    gl!.enable(gl!.BLEND);
    gl!.blendFunc(gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA);
    // The contact shadow, then the sheet over it.
    gl!.uniform1f(u("u_shadow"), SHADOW.dy * sw);
    gl!.uniform1f(u("u_spread"), SHADOW.blur * sw);
    gl!.uniform1f(u("u_shadowAlpha"), SHADOW.alpha);
    gl!.drawArrays(gl!.TRIANGLES, 0, MESH.length / 2);
    gl!.uniform1f(u("u_shadow"), 0);
    gl!.drawArrays(gl!.TRIANGLES, 0, MESH.length / 2);
    onState(true);
  }

  function redraw() {
    draw().catch(() => onState(false));
  }

  // Draw again when the sheet's size or the device's resolution changes.
  let frame = 0;
  let lastWidth = 0;
  const ro = new ResizeObserver(() => {
    const w = num(getComputedStyle(sheet).width);
    if (w === lastWidth) return;
    lastWidth = w;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(redraw);
  });
  ro.observe(sheet);
  let dprQuery: MediaQueryList | null = null;
  const onDpr = () => {
    watchDpr();
    redraw();
  };
  const watchDpr = () => {
    dprQuery?.removeEventListener("change", onDpr);
    dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    dprQuery.addEventListener("change", onDpr);
  };
  watchDpr();

  const lost = (e: Event) => {
    e.preventDefault();
    prog = null;
    textures = [];
    onState(false);
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", redraw);

  return {
    redraw,
    destroy() {
      dead = true;
      ro.disconnect();
      cancelAnimationFrame(frame);
      dprQuery?.removeEventListener("change", onDpr);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", redraw);
      for (const t of textures) gl.deleteTexture(t);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    },
  };
}
