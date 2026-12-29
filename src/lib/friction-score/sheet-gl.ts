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
 * Only below 1.5× (gl-gate.ts, after #469). Measured again on an
 * edge-width instrument, the HTML's softness came from its #scorecard-ink
 * filter, not the strips; at 2× and 3× this canvas was ahead at some widths
 * and behind at others (gl-gate.ts has the numbers).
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
 *    shader: laid down at its own opacity, then the light is multiplied over
 *    both, as the HTML's .light does. It is not roughened as
 *    FrictionScorecard's #scorecard-ink roughens the HTML: a noise stand-in
 *    for that filter speckled every glyph at DPR 2 and above (removed after
 *    #458).
 * 3. The shadows are drawn in the same pass, under the sheet and through the
 *    same turn: the two cast on the desk (bow.ts GROUNDS, blurred once on the
 *    CPU into a small texture in the sheet's plane) and the contact shadow.
 *    The CSS shadows followed the browser's drawing of the turn, which in
 *    WebKit (Linux) parts from its own geometry by several degrees at 900,
 *    and so from this canvas: one drawing keeps them together.
 *
 * Words on the canvas are pixels: nothing here is findable or read out. The
 * sheet's role="img" label is unchanged.
 */
import { DESIGN_W, GROUNDS, SAG, bowMesh, drop, type Ground } from "./bow";

/** The textures' resolution, as a multiple of the canvas's. The shader takes
    TEXTURE_SCALE × TEXTURE_SCALE samples per canvas pixel (nine), one per
    texel, so each pixel is the average of the certificate over its own
    footprint, as a browser rasterises text. MAX_TEXTURE caps it: at DPR 2 and
    above the cap, not this, sets the resolution (about 1.5 to 2 texels per
    device pixel). A 1:1 bilinear sample instead blurs by up to half a pixel
    wherever the bow shifts the sheet by a fraction of one. */
const TEXTURE_SCALE = 3;
/** No texture wider than this, whatever the device. */
const MAX_TEXTURE = 2048;
const MESH = bowMesh();
/** How far, in the sheet's CSS pixels, the sheet's mesh reaches past its
    edge, so the pixels the edge crosses are drawn and faded by coverage.
    Two CSS pixels are more than one device pixel at any size it is shown. */
const AA_MARGIN = 2;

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
      // CSS's white space only: a no-break or ideographic space stays as it is.
      if (/[ \t\n\r\f]/.test(ch)) {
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

// Where Chrome and Safari break a line inside a word, for the characters a
// name, title or company is likely to hold: the Unicode line-breaking classes
// (UAX 14), cut down to those. Checked against the lines Chromium draws for about
// 80 such names at every width (docs/workJournal.md, 2026-12-29).

// Never starts a line: closing punctuation, repeat marks, dashes, a slash, a percent
// or degree sign, any space, a combining mark. Small and long kana may (CSS's
// `line-break: auto` in a page that is not in Japanese).
const NO_BREAK_BEFORE =
  /^[\u200B、。，．・：；？！）」』】〉》…‥〜々〻ゝゞヽヾ゛゜ﾞﾟ％"',.:;!?)\]}\-\u2010\u2013/|%°\p{Zs}\p{M}]$/u;
// Never ends one: opening brackets, a straight quote, a no-break space.
const NO_BREAK_AFTER = /^[（「『【〈《"'([{\u00A0\u202F]$/u;
// Held to the character after it: currency, plus and number signs.
const PREFIX = /^[$¥€£+№]$/u;
const OPEN_QUOTE = /^[“‘«]$/u;
const CLOSE_QUOTE = /^[”’»]$/u;
const CJK =
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30FC\u3000-\u303F\uFF00-\uFFEF]$/u;

/**
 * Where a word (its characters, in order) may break: `brk[i]` is true when a
 * line may break before chars[i]. After a hyphen that is not the word's first
 * character, and before a digit only when a letter or digit comes before the
 * hyphen ("ISO-13485", not a minus sign); after U+2010, U+2013, an ellipsis, a
 * middle dot and a typographic space; either side of U+2014; between two characters when
 * either is CJK. A curly quote opens a break only between CJK characters.
 */
function breaksIn(chars: string[]): boolean[] {
  const cjk = (i: number) => i >= 0 && i < chars.length && CJK.test(chars[i]);
  return chars.map((b, i) => {
    if (i === 0) return false;
    const a = chars[i - 1];
    if (NO_BREAK_BEFORE.test(b) || NO_BREAK_AFTER.test(a) || PREFIX.test(a)) return false;
    if (CLOSE_QUOTE.test(b) || OPEN_QUOTE.test(a)) return false;
    if (OPEN_QUOTE.test(b)) return cjk(i - 1) && cjk(i + 1);
    if (CLOSE_QUOTE.test(a)) return cjk(i - 2) && cjk(i);
    return (
      (a === "-" && i > 1 && (/\D/.test(b) || /[a-z0-9]/i.test(chars[i - 2]))) ||
      (a === "?" && i > 1) ||
      /^[\u200B\u2010\u2013…‥・\p{Zs}]$/u.test(a) ||
      (a === "\u2014") !== (b === "\u2014") ||
      (cjk(i - 1) && a !== "％") ||
      cjk(i)
    );
  });
}

/**
 * Greedy line breaking, as a browser does for `white-space: normal`: break at
 * spaces and at the breaks inside a word (breaksIn). A word wider than the
 * line is broken between letters only when `anywhere` (CSS
 * `overflow-wrap: anywhere`), otherwise it overflows. With `wrap` false, one
 * line. A space that ends a line is dropped; an ideographic one hangs past it.
 */
export function wrapRuns(
  runs: Run[],
  maxWidth: number,
  measure: (text: string, font: string) => number,
  { wrap = true, anywhere = false } = {},
): Run[][] {
  if (!wrap) return [runs];
  type Piece = Run & { width: number };
  // Words and spaces, each a list of styled pieces. A word is cut where a
  // line may break inside it, found on the word's whole text, so a break can
  // fall at a change of run.
  const tokens: { space: boolean; pieces: Piece[] }[] = [];
  let word: { ch: string; run: Run }[] = [];
  const flush = () => {
    const chars = word.map((c) => c.ch);
    const brk = breaksIn(chars);
    let start = 0;
    for (let i = 1; i <= chars.length; i++) {
      if (i < chars.length && !brk[i]) continue;
      // One piece per run the part covers.
      const parts: { run: Run; text: string }[] = [];
      for (const { ch, run } of word.slice(start, i)) {
        const last = parts[parts.length - 1];
        if (last && last.run === run) last.text += ch;
        else parts.push({ run, text: ch });
      }
      tokens.push({
        space: false,
        pieces: parts.map(({ run, text }) => ({ ...run, text, width: measure(text, run.font) })),
      });
      start = i;
    }
    word = [];
  };
  for (const r of runs) {
    for (const ch of r.text) {
      if (ch !== " ") word.push({ ch, run: r });
      else {
        flush();
        tokens.push({ space: true, pieces: [{ ...r, text: " ", width: measure(" ", r.font) }] });
      }
    }
  }
  flush();
  const lines: Piece[][] = [[]];
  let x = 0;
  const widthOf = (ps: Piece[]) => ps.reduce((s, p) => s + p.width, 0);
  /** What a token needs to fit: an ideographic space at its end hangs past the line. */
  const hang = (ps: Piece[]) => {
    const last = ps[ps.length - 1];
    return last?.text.endsWith("\u3000") ? measure("\u3000", last.font) : 0;
  };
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
    const fits = x + w - hang(t.pieces) <= maxWidth + 0.01;
    if (fits || !line.length) {
      if (fits || !anywhere) {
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
  return lines.filter((l, i) => l.length || i === 0).map(mergeRuns);
}

/** A line's adjacent pieces in one style, joined into one run, so the font
    spaces its own words: drawn piece by piece, each advanced by a width that
    Chromium measures in whole pixels at the page's size, the word spaces were
    lost ("Preparedfor"). */
function mergeRuns(line: Run[]): Run[] {
  const out: Run[] = [];
  for (const { text, font, color } of line) {
    const last = out[out.length - 1];
    if (last && last.font === font && last.color === color) last.text += text;
    else out.push({ text, font, color });
  }
  return out;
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

/** Resolves once every image in `root` has loaded or failed. A failed one
    stays failed: drawable() then rejects, and the HTML sheet stays. */
export function imagesSettled(root: Element): Promise<void> {
  const waiting = [...root.querySelectorAll("img")].filter((img) => !img.complete);
  return Promise.all(
    waiting.map(
      (img) =>
        new Promise<void>((done) => {
          img.addEventListener("load", () => done(), { once: true });
          img.addEventListener("error", () => done(), { once: true });
        }),
    ),
  ).then(() => {});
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
async function paint(card: HTMLElement, scale: number, stale: () => boolean = () => false) {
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
  // And the card's images settled before any box is read: the logo has no
  // size of its own in CSS (max-width and max-height only), so until it
  // loads its box is 0×0, and a draw that measured it then drew the logo
  // into nothing. No later event redrew it (#472).
  await Promise.all([
    ...allRuns.flat().map((r) => document.fonts.load(r.font, r.text).catch(() => [])),
    imagesSettled(card),
  ]);
  // A newer draw has started (a window drag): don't rasterise this one.
  if (stale()) {
    base.width = base.height = ink.width = ink.height = 0;
    return null;
  }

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
          // Advanced by its width at the size it is drawn. Chromium measures
          // in whole pixels at the page's size (a space at 10.4px reads 2),
          // and that error, scaled up, ate the space before a change of
          // style. Its HTML spaces glyphs on whole pixels too, so there the
          // fallback's footer runs about 4% wider than this; this matches
          // the font's own widths, as WebKit's HTML does.
          k.font = scaleFont(r.font, scale);
          k.fillStyle = r.color;
          k.fillText(r.text, x, baseline);
          x += k.measureText(r.text).width;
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
// The shadows on the desk

/** Texels per sheet width in the shadows' texture. The tightest is blurred
    by 1.97% of the width, five texels at this, so more would show nothing. */
const GROUND_RES = 256;

/**
 * A polygon's coverage on a w × h grid of texels (texel i spans i to i + 1),
 * by even-odd scanlines at four heights per row.
 */
export function fillPolygon(points: [number, number][], w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  const SUB = 4;
  for (let row = 0; row < h; row++) {
    for (let s = 0; s < SUB; s++) {
      const y = row + (s + 0.5) / SUB;
      const xs: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % points.length];
        if (ay <= y !== by <= y) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        // Texels whose centres the span covers.
        const from = Math.max(0, Math.ceil(xs[k] - 0.5));
        const to = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
        for (let x = from; x <= to; x++) out[row * w + x] += 1 / SUB;
      }
    }
  }
  return out;
}

/** The widths of three box blurs that together approximate a Gaussian of
    standard deviation sigma (Kovesi's construction). */
export function boxWidths(sigma: number, n = 3): number[] {
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl--;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => (i < m ? wl : wl + 2));
}

/** One box blur of odd `width` along rows (or columns), transparent beyond
    the edges. */
function boxPass(src: Float32Array, w: number, h: number, width: number, vertical: boolean) {
  const out = new Float32Array(src.length);
  const r = (width - 1) / 2;
  const [n, lines] = vertical ? [h, w] : [w, h];
  const at = (line: number, i: number) => (vertical ? i * w + line : line * w + i);
  for (let line = 0; line < lines; line++) {
    let sum = 0;
    for (let i = 0; i <= r && i < n; i++) sum += src[at(line, i)];
    for (let i = 0; i < n; i++) {
      out[at(line, i)] = sum / width;
      if (i + r + 1 < n) sum += src[at(line, i + r + 1)];
      if (i - r >= 0) sum -= src[at(line, i - r)];
    }
  }
  return out;
}

/** CSS blur(sigma) of a coverage grid, sigma in texels. */
export function gaussBlur(a: Float32Array, w: number, h: number, sigma: number): Float32Array {
  let out = a;
  for (const width of boxWidths(sigma)) {
    out = boxPass(out, w, h, width, false);
    out = boxPass(out, w, h, width, true);
  }
  return out;
}

/** The region of the sheet's plane the shadows reach (each polygon's bounds
    and three of its blur's standard deviations), in sheet widths. */
export function groundRect(grounds: Ground[] = GROUNDS) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const g of grounds) {
    const reach = (3 * g.blur) / 100;
    for (const [x, y] of g.points) {
      x0 = Math.min(x0, x / DESIGN_W - reach);
      y0 = Math.min(y0, y / DESIGN_W - reach);
      x1 = Math.max(x1, x / DESIGN_W + reach);
      y1 = Math.max(y1, y / DESIGN_W + reach);
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * The shadows on the desk as one alpha texture over groundRect, `res` texels
 * per sheet width: each polygon filled, blurred and laid down at its
 * opacity, over the ones before it (CSS's source-over).
 */
export function groundTexture(grounds: Ground[] = GROUNDS, res = GROUND_RES) {
  const rect = groundRect(grounds);
  const w = Math.ceil(rect.w * res);
  const h = Math.ceil(rect.h * res);
  const clear = new Float32Array(w * h).fill(1);
  for (const g of grounds) {
    const pts = g.points.map(
      ([x, y]) =>
        [(x / DESIGN_W - rect.x) * res, (y / DESIGN_W - rect.y) * res] as [number, number],
    );
    const a = gaussBlur(fillPolygon(pts, w, h), w, h, (g.blur / 100) * res);
    for (let i = 0; i < a.length; i++) clear[i] *= 1 - g.opacity * Math.min(1, a[i]);
  }
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = Math.round((1 - clear[i]) * 255);
  // The texels' own extent, rounded up from groundRect's.
  return { data, w, h, rect: { x: rect.x, y: rect.y, w: w / res, h: h / res } };
}

// ---------------------------------------------------------------------------
// WebGL

// The vertex shader bends the flat certificate (u, v) onto the bow, in the
// sheet's own CSS pixels, then carries it through the page's turn: u_h is the
// turn's 3 × 3 projective map from the sheet's plane into the canvas's
// pixels. The divide by w is left to the GPU so the textures are sampled with
// perspective. With u_shadow > 0 it draws the contact shadow instead: the
// outline moved down by that many pixels and grown by u_spread. With u_ground
// on it draws the shadows on the desk: a flat rectangle of the sheet's plane,
// from u_glo over u_gsize (their outlines already follow the bow).
const VERT = `#version 300 es
in vec2 a_uv;
uniform vec2 u_sheet;    // the sheet's size in CSS pixels
uniform float u_sag;
uniform mat3 u_h;
uniform vec2 u_canvas;   // the canvas's size in its pixels
uniform float u_shadow;
uniform float u_spread;
uniform bool u_ground;
uniform vec2 u_glo;
uniform vec2 u_gsize;
out vec2 v_uv;
out vec2 v_px;
void main() {
  if (u_ground) {
    vec3 g = u_h * vec3(u_glo + a_uv * u_gsize, 1.0);
    gl_Position = vec4(g.x * 2.0 / u_canvas.x - g.z, g.z - g.y * 2.0 / u_canvas.y, 0.0, g.z);
    v_uv = a_uv;
    v_px = vec2(0.0);
    return;
  }
  vec2 uv = a_uv;
  // The contact shadow grows by u_spread; the sheet by AA_MARGIN, so its
  // edge pixels can be faded in by coverage (FRAG).
  float grow = u_shadow > 0.0 ? u_spread : ${AA_MARGIN.toFixed(1)};
  uv = mix(-grow / u_sheet, 1.0 + grow / u_sheet, a_uv);
  float d = 1.0 - (2.0 * uv.x - 1.0) * (2.0 * uv.x - 1.0);
  vec2 p = vec2(uv.x * u_sheet.x, uv.y * u_sheet.y + u_sag * u_sheet.x * d + u_shadow);
  vec3 q = u_h * vec3(p, 1.0);
  gl_Position = vec4(q.x * 2.0 / u_canvas.x - q.z, q.z - q.y * 2.0 / u_canvas.y, 0.0, q.z);
  v_uv = uv;
  v_px = uv * u_sheet;
}`;

// No noise displaces the ink. The value-noise stand-in for #scorecard-ink
// that was here speckled every glyph fill at DPR 2 and above, in Chromium and
// WebKit, and a sharpness measure that counted noise as detail read the
// speckle as sharpness (found after #458).
const FRAG = `#version 300 es
precision highp float;
#define TAPS ${TEXTURE_SCALE}
uniform sampler2D u_base;
uniform sampler2D u_ink;
uniform sampler2D u_grounds;
uniform bool u_ground;
uniform vec2 u_sheet;
uniform float u_shadow;
uniform float u_spread;
uniform float u_shadowAlpha;
in vec2 v_uv;
in vec2 v_px;
out vec4 o;
void main() {
  if (u_ground) {
    o = vec4(0.0, 0.0, 0.0, texture(u_grounds, v_uv).r);
    return;
  }
  if (u_shadow > 0.0) {
    // A soft-edged copy of the outline: full inside, fading over u_spread
    // either side of the edge.
    vec2 e = min(v_px, u_sheet - v_px);
    float inside = min(e.x, e.y);
    o = vec4(0.0, 0.0, 0.0, 1.0) * u_shadowAlpha * smoothstep(-u_spread, u_spread, inside);
    return;
  }
  // TAPS × TAPS samples over the pixel's footprint, each through the mip
  // level that suits its share of it: level 0 while the textures hold TAPS
  // texels per canvas pixel.
  vec2 dx = dFdx(v_uv) / float(TAPS);
  vec2 dy = dFdy(v_uv) / float(TAPS);
  vec4 ink = vec4(0.0);
  vec4 base = vec4(0.0);
  for (int j = 0; j < TAPS; j++) {
    for (int i = 0; i < TAPS; i++) {
      vec2 off = (float(i) + 0.5 - float(TAPS) * 0.5) * dx + (float(j) + 0.5 - float(TAPS) * 0.5) * dy;
      ink += textureGrad(u_ink, v_uv + off, dx, dy);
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
  // The sheet's edge, antialiased here rather than by a multisampled canvas
  // (four times the canvas's memory): each pixel is covered by how far its
  // centre is inside the edge, in pixels, plus a half.
  vec2 inside = min(v_uv, 1.0 - v_uv);
  vec2 perPx = vec2(length(vec2(dFdx(v_uv.x), dFdy(v_uv.x))), length(vec2(dFdx(v_uv.y), dFdy(v_uv.y))));
  vec2 px = inside / max(perPx, vec2(1e-6));
  float cover = clamp(min(px.x, px.y) + 0.5, 0.0, 1.0);
  o = vec4(c.rgb * lx * ly, c.a) * cover;
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(sh) ?? "shader");
  return sh;
}

function texture(
  gl: WebGL2RenderingContext,
  unit: number,
  source: HTMLCanvasElement | { data: Uint8Array; w: number; h: number },
) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  if (source instanceof HTMLCanvasElement) {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    // The 2D canvas is copied: give its memory back now (Safari counts
    // canvas memory against a page-wide limit until it is collected).
    source.width = source.height = 0;
  } else {
    // One channel, the shadows' alpha.
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const { data, w, h } = source;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  }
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

/** The media query for one device-pixel ratio. The WebKit clause is for
    Safari before 16, which does not parse `resolution`; a browser that
    parses one clause of a list still matches on it. */
export function dprQueryText(dpr: number): string {
  return `(resolution: ${dpr}dppx), (-webkit-device-pixel-ratio: ${dpr})`;
}

const familyName = (f: string) => f.replace(/["']/g, "").trim().toLowerCase();

/** The names a computed `font-family` lists, quotes and case dropped. */
export function familyNames(list: string): string[] {
  return list
    .split(",")
    .map(familyName)
    .filter((f) => f);
}

/** Whether a font load (its `fontfaces`) brings a family in `used`. An event
    that lists no faces counts, so the sheet redraws as it always did. */
export function usesFont(
  used: string[],
  faces: readonly { family: string }[] | undefined,
): boolean {
  if (!faces) return true;
  return faces.some((f) => used.includes(familyName(f.family)));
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
  // Forced colours (Windows High Contrast) give the HTML backplates the
  // canvas cannot draw: while they are on, draw() keeps the HTML, and
  // onForced (below) draws when they turn off, also when the page loaded
  // with them on.
  const forced = matchMedia("(forced-colors: active)");
  if (!placement(sheet)) return null;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.dataset.sheetGl = "";
  canvas.style.cssText = "position:absolute;pointer-events:none;margin:0;";
  // The context is made on the first draw with forced colours off, so a page
  // that loads with them on makes none (and no program or texture) until then.
  let gl: WebGL2RenderingContext | null = null;
  const context = () =>
    (gl ??= canvas.getContext("webgl2", {
      antialias: false,
      premultipliedAlpha: true,
      alpha: true,
    }));
  if (!forced.matches && !context()) return null;

  // The shadows on the desk do not depend on the props or the size.
  let grounds: ReturnType<typeof groundTexture> | null = null;
  let prog: WebGLProgram | null = null;
  let textures: (WebGLTexture | null)[] = [];
  let pending = 0;
  let dead = false;
  // The width the last draw read. A zoom's resolution change draws before the
  // ResizeObserver runs, which then finds its width drawn already.
  let lastWidth = 0;
  // Whenever the HTML shows again, the canvas (which paints over it) hides,
  // so a failed redraw never leaves its last picture over the paper.
  const showHtml = () => {
    canvas.style.visibility = "hidden";
    onState(false);
  };

  function setup() {
    // prog is set only once the program links: a failed compile or link
    // leaves it null, so the next draw tries again rather than drawing with
    // an unlinked program (a blank sheet with the paper hidden).
    const p = gl!.createProgram()!;
    gl!.attachShader(p, compile(gl!, gl!.VERTEX_SHADER, VERT));
    gl!.attachShader(p, compile(gl!, gl!.FRAGMENT_SHADER, FRAG));
    gl!.bindAttribLocation(p, 0, "a_uv");
    gl!.linkProgram(p);
    if (!gl!.getProgramParameter(p, gl!.LINK_STATUS))
      throw new Error(gl!.getProgramInfoLog(p) ?? "link");
    prog = p;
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
    lastWidth = sw;
    if (forced.matches || !card || !place || !sw) return void showHtml();
    if (!context()) return void showHtml();
    const dpr = window.devicePixelRatio || 1;

    // The canvas covers the turned sheet and its shadows, on whole device
    // pixels.
    const pad = 2;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    const reach = (x: number, y: number) => {
      const [px, py] = project(place.h, x, y);
      x0 = Math.min(x0, px);
      y0 = Math.min(y0, py);
      x1 = Math.max(x1, px);
      y1 = Math.max(y1, py);
    };
    for (let i = 0; i <= 32; i++) {
      const u = i / 32;
      for (const v of [0, 1]) reach(u * sw, v * sh + SAG * sw * drop(u) + v * SHADOW.dy * sw);
    }
    // The shadows on the desk: a flat rectangle, so its corners bound it.
    const gr = (grounds ??= groundTexture()).rect;
    for (const [gx, gy] of [
      [gr.x, gr.y],
      [gr.x + gr.w, gr.y],
      [gr.x, gr.y + gr.h],
      [gr.x + gr.w, gr.y + gr.h],
    ])
      reach(gx * sw, gy * sw);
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
    const stale = () => dead || ticket !== pending;
    const painted = await paint(card, texScale, stale);
    if (!painted) return;
    const { base, ink } = painted;
    if (stale() || gl!.isContextLost()) {
      base.width = base.height = ink.width = ink.height = 0;
      return;
    }

    // Clear any earlier error, so the check after the draw reads this one's
    // (setup's included).
    for (let n = 0; n < 8 && gl!.getError() !== gl!.NO_ERROR; n++);
    if (!prog) setup();
    for (const t of textures) gl!.deleteTexture(t);
    textures = [texture(gl!, 0, base), texture(gl!, 1, ink), texture(gl!, 2, grounds!)];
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
    gl!.uniform1i(u("u_grounds"), 2);
    gl!.uniform2f(u("u_sheet"), sw, sh);
    gl!.uniform1f(u("u_sag"), SAG);
    // GLSL's mat3 is column-major: transpose.
    gl!.uniformMatrix3fv(u("u_h"), true, h);
    gl!.uniform2f(u("u_canvas"), cw, ch);
    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    gl!.enable(gl!.BLEND);
    gl!.blendFunc(gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA);
    // The shadows on the desk, the contact shadow, then the sheet over them.
    gl!.uniform1i(u("u_ground"), 1);
    gl!.uniform2f(u("u_glo"), gr.x * sw, gr.y * sw);
    gl!.uniform2f(u("u_gsize"), gr.w * sw, gr.h * sw);
    gl!.drawArrays(gl!.TRIANGLES, 0, MESH.length / 2);
    gl!.uniform1i(u("u_ground"), 0);
    gl!.uniform1f(u("u_shadow"), SHADOW.dy * sw);
    gl!.uniform1f(u("u_spread"), SHADOW.blur * sw);
    gl!.uniform1f(u("u_shadowAlpha"), SHADOW.alpha);
    gl!.drawArrays(gl!.TRIANGLES, 0, MESH.length / 2);
    gl!.uniform1f(u("u_shadow"), 0);
    gl!.drawArrays(gl!.TRIANGLES, 0, MESH.length / 2);
    // The drawing buffer holds the picture now; the textures (about 32 MB at
    // a phone's DPR 3) are not sampled again until the next draw builds new
    // ones. GL deletes them once the queued draws finish.
    for (const t of textures) gl!.deleteTexture(t);
    textures = [];
    // WebGL reports a failed draw (out of memory, an invalid program) only
    // through getError: never show a canvas that may be blank.
    const err = gl!.getError();
    if (err !== gl!.NO_ERROR || gl!.isContextLost()) throw new Error(`WebGL error ${err}`);
    canvas.style.visibility = "";
    onState(true);
  }

  function redraw() {
    // draw() takes the next ticket synchronously. Only the newest draw's
    // failure shows the HTML: an older one failing late must not hide a good
    // picture drawn since.
    const ticket = pending + 1;
    draw().catch(() => {
      if (!dead && ticket === pending) showHtml();
    });
  }

  // Draw again when the sheet's size or the device's resolution changes.
  let frame = 0;
  const ro = new ResizeObserver(() => {
    const w = num(getComputedStyle(sheet).width);
    if (w === lastWidth) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(redraw);
  });
  ro.observe(sheet);
  let dprQuery: MediaQueryList | null = null;
  const onDpr = () => {
    watchDpr();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(redraw);
  };
  const watchDpr = () => {
    dprQuery?.removeEventListener("change", onDpr);
    dprQuery = matchMedia(dprQueryText(window.devicePixelRatio));
    dprQuery.addEventListener("change", onDpr);
  };
  watchDpr();
  // Fonts that arrive after a draw (the page's font CSS loads async) change
  // the HTML's text but not the sheet's width: draw again with them.
  // A font the sheet does not use (a modal's, a consent banner's) changes
  // nothing it draws.
  const onFonts = (e: Event) => {
    const families = new Set<string>(familyNames(getComputedStyle(sheet).fontFamily));
    for (const el of sheet.querySelectorAll("*"))
      for (const f of familyNames(getComputedStyle(el).fontFamily)) families.add(f);
    if (!usesFont([...families], (e as FontFaceSetLoadEvent).fontfaces)) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(redraw);
  };
  document.fonts.addEventListener("loadingdone", onFonts);
  // Forced colours switched on: the HTML, and any draw in flight dropped.
  // Switched off: draw again.
  const onForced = () => {
    if (forced.matches) {
      pending++;
      showHtml();
    } else redraw();
  };
  forced.addEventListener("change", onForced);

  const lost = (e: Event) => {
    e.preventDefault();
    prog = null;
    textures = [];
    showHtml();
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
      document.fonts.removeEventListener("loadingdone", onFonts);
      forced.removeEventListener("change", onForced);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", redraw);
      for (const t of textures) gl?.deleteTexture(t);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    },
  };
}
