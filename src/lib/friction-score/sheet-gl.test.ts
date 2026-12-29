import { describe, expect, it } from "vitest";
import {
  boxWidths,
  collapseRuns,
  dprQueryText,
  familyNames,
  fillPolygon,
  gaussBlur,
  groundRect,
  groundTexture,
  imagesSettled,
  localScale,
  planeOf,
  project,
  scaleFont,
  usesFont,
  wrapRuns,
  type Mat3,
  type Run,
} from "./sheet-gl";

import { DESIGN_W, GROUNDS, type Ground } from "./bow";

const run = (text: string, font = "400 10px x", color = "red"): Run => ({ text, font, color });
// Every character 1 unit wide, at any font: line breaks are then easy to read.
const measure = (text: string) => text.length;
const texts = (lines: Run[][]) => lines.map((l) => l.map((r) => r.text).join(""));

describe("collapseRuns (CSS white-space: normal)", () => {
  it("turns each stretch of whitespace into one space, across runs, and trims the ends", () => {
    const out = collapseRuns([
      run("\n  Prepared by "),
      run("\n "),
      run("Reddoor Creative.", "f2"),
      run(" \n"),
      run(" Saving "),
      run("\n"),
    ]);
    expect(out.map((r) => r.text).join("")).toBe("Prepared by Reddoor Creative. Saving");
    expect(out.find((r) => r.text === "Reddoor Creative.")?.font).toBe("f2");
  });

  it("drops runs that are only whitespace, and an all-whitespace block is empty", () => {
    expect(collapseRuns([run("   "), run("\n")])).toEqual([]);
  });
});

describe("wrapRuns (greedy line breaking)", () => {
  it("breaks at spaces and drops the space that ends a line", () => {
    expect(texts(wrapRuns([run("Brand Friction Scorecard")], 14, measure))).toEqual([
      "Brand Friction",
      "Scorecard",
    ]);
  });

  it("keeps one line when wrapping is off, however long", () => {
    expect(texts(wrapRuns([run("62 / 100")], 3, measure, { wrap: false }))).toEqual(["62 / 100"]);
  });

  it("lets a long word overflow, unless it may break anywhere", () => {
    expect(texts(wrapRuns([run("Hammersmithson")], 6, measure))).toEqual(["Hammersmithson"]);
    expect(texts(wrapRuns([run("John Hammersmithson")], 6, measure, { anywhere: true }))).toEqual([
      "John",
      "Hammer",
      "smiths",
      "on",
    ]);
  });

  it("joins a line's words and spaces in one style into one run", () => {
    // Drawn piece by piece, each advanced by a rounded width, the spaces were
    // lost; one run per style lets the font space its own words.
    const lines = wrapRuns(
      [run("Prepared by ", "a"), run("Reddoor Creative.", "b"), run(" Saving MedTech", "a")],
      100,
      measure,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].map((r) => r.text)).toEqual([
      "Prepared by ",
      "Reddoor Creative.",
      " Saving MedTech",
    ]);
    expect(wrapRuns([run("Prepared for")], 100, measure)[0]).toEqual([run("Prepared for")]);
  });

  it("keeps each run's style across a break", () => {
    const lines = wrapRuns([run("Prepared by ", "a"), run("Reddoor Creative.", "b")], 12, measure);
    expect(texts(lines)).toEqual(["Prepared by", "Reddoor", "Creative."]);
    expect(lines[1][0].font).toBe("b");
  });

  it("breaks after a hyphen inside a word or a code, and not after a leading one", () => {
    expect(
      texts(wrapRuns([run("Director, Quality-Assurance-and-Regulatory")], 20, measure)),
    ).toEqual(["Director, Quality-", "Assurance-and-", "Regulatory"]);
    expect(texts(wrapRuns([run("ISO-13485")], 6, measure))).toEqual(["ISO-", "13485"]);
    // A minus sign stays with its number.
    expect(texts(wrapRuns([run("(-5)")], 2, measure))).toEqual(["(-5)"]);
    // A hyphen that opens the word is not a break point.
    expect(texts(wrapRuns([run("-Foo")], 3, measure))).toEqual(["-Foo"]);
  });

  it("breaks after U+2010 and U+2013, and either side of U+2014", () => {
    expect(texts(wrapRuns([run("Quality\u2010Assurance")], 9, measure))).toEqual([
      "Quality\u2010",
      "Assurance",
    ]);
    expect(texts(wrapRuns([run("2020\u20132021")], 6, measure))).toEqual(["2020\u2013", "2021"]);
    expect(texts(wrapRuns([run("Director\u2014Quality")], 9, measure))).toEqual([
      "Director\u2014",
      "Quality",
    ]);
    // Before the dash too: at 8, the dash starts the second line.
    expect(texts(wrapRuns([run("Director\u2014Quality")], 8, measure))).toEqual([
      "Director",
      "\u2014Quality",
    ]);
  });

  it("breaks at a hyphen at a run boundary, keeping each run's style", () => {
    const lines = wrapRuns([run("Quality-", "a"), run("Assurance", "b")], 10, measure);
    expect(texts(lines)).toEqual(["Quality-", "Assurance"]);
    expect(lines[1][0].font).toBe("b");
  });

  it("breaks between CJK characters, but never before closing punctuation or after an opening bracket", () => {
    // One unit a character: the last line is す。, as 。 never starts a line.
    expect(texts(wrapRuns([run("これは日本語の文章です。")], 5, measure))).toEqual([
      "これは日本",
      "語の文章で",
      "す。",
    ]);
    expect(texts(wrapRuns([run("日本「語")], 3, measure))).toEqual(["日本", "「語"]);
    expect(texts(wrapRuns([run("日本語。")], 3, measure))).toEqual(["日本", "語。"]);
  });

  it("keeps a repeat mark, a combining mark and a variation selector with their character", () => {
    expect(texts(wrapRuns([run("佐々木")], 1, measure))).toEqual(["佐々", "木"]);
    expect(texts(wrapRuns([run("か\u3099く")], 1, measure))).toEqual(["か\u3099", "く"]);
    expect(texts(wrapRuns([run("葛\u{E0100}城")], 1, measure))).toEqual(["葛\u{E0100}", "城"]);
  });

  // Each row is what Chromium draws, one unit a character.
  it.each([
    ["a dash or a slash stays with the character before it", "東京-大阪", 2, ["東", "京-", "大阪"]],
    ["", "営業部/部長", 3, ["営業", "部/部", "長"]],
    ["a percent sign too, and it holds a letter after it", "売上100％", 3, ["売上", "100％"]],
    ["", "50％off", 4, ["50％off"]],
    ["currency, plus and number signs hold what follows", "約¥百万", 2, ["約", "¥百", "万"]],
    ["", "第№一課", 2, ["第", "№一", "課"]],
    ["half-width voicing marks", "ﾃﾞｰﾀ", 1, ["ﾃﾞ", "ｰ", "ﾀ"]],
    ["small and long kana may start a line", "ウィスキー", 4, ["ウィスキ", "ー"]],
    ["an ideographic space hangs past the line's end", "山田　太郎", 2, ["山田　", "太郎"]],
    ["curly quotes break only between CJK characters", "部“田”課", 3, ["部", "“田”", "課"]],
    ["", "a“b”c", 2, ["a“b”c"]],
    ["", "«Société»x", 5, ["«Société»x"]],
    ["an ellipsis, a middle dot and a typographic space", "Foo…Bar", 4, ["Foo…", "Bar"]],
    ["", "Foo・Bar", 4, ["Foo・", "Bar"]],
    ["", "A\u2003B", 2, ["A\u2003", "B"]],
    ["a question mark, and a zero-width space", "foo?bar", 4, ["foo?", "bar"]],
    ["", "foo\u200Bbar", 4, ["foo\u200B", "bar"]],
  ])("%s: %s at %i", (_why, text, width, lines) => {
    expect(texts(wrapRuns([run(text)], width, measure))).toEqual(lines);
  });

  it("does not break at a no-break space", () => {
    const [r] = collapseRuns([run("Dr.\u00A0Smith")]);
    expect(texts(wrapRuns([r], 4, measure))).toEqual(["Dr.\u00A0Smith"]);
  });
});

describe("scaleFont", () => {
  it("multiplies the size and nothing else", () => {
    expect(scaleFont("normal 700 16.5px pragmatica, helvetica, sans-serif", 2)).toBe(
      "normal 700 33px pragmatica, helvetica, sans-serif",
    );
  });
});

describe("the turn's map", () => {
  // A CSS-like matrix with only the fields planeOf reads.
  const css = (o: Partial<DOMMatrixReadOnly>) =>
    ({
      m11: 1,
      m12: 0,
      m14: 0,
      m21: 0,
      m22: 1,
      m24: 0,
      m41: 0,
      m42: 0,
      m44: 1,
      ...o,
    }) as DOMMatrixReadOnly;

  it("reads translation, rotation and perspective from a 4 × 4 transform's z = 0 plane", () => {
    expect(project(planeOf(css({ m41: 10, m42: -4 })), 1, 2)).toEqual([11, -2]);
    // A turn about an origin under perspective leaves w's own term (m44) off 1.
    expect(project(planeOf(css({ m41: 10, m44: 2 })), 1, 2)).toEqual([5.5, 1]);
    const c = Math.cos(0.3);
    const s = Math.sin(0.3);
    const [x, y] = project(planeOf(css({ m11: c, m12: s, m21: -s, m22: c })), 1, 0);
    expect(x).toBeCloseTo(c, 12);
    expect(y).toBeCloseTo(s, 12);
    // perspective: w grows with x, so far points shrink toward the origin
    const [px] = project(planeOf(css({ m14: 0.001 })), 100, 0);
    expect(px).toBeCloseTo(100 / 1.1, 9);
  });

  it("measures the most a pixel is stretched", () => {
    const scale2: Mat3 = [2, 0, 0, 0, 1, 0, 0, 0, 1];
    expect(localScale(scale2, 100, 50)).toBeCloseTo(2, 9);
    const persp: Mat3 = [1, 0, 0, 0, 1, 0, -0.001, 0, 1]; // near side (large x) is closer
    expect(localScale(persp, 100, 50)).toBeGreaterThan(1.1);
  });
});

describe("the shadows on the desk", () => {
  it("fills a polygon by area", () => {
    const square = fillPolygon(
      [
        [2, 2],
        [6, 2],
        [6, 6],
        [2, 6],
      ],
      10,
      10,
    );
    expect(square.reduce((a, b) => a + b, 0)).toBeCloseTo(16, 6);
    expect(square[3 * 10 + 3]).toBe(1);
    expect(square[1 * 10 + 1]).toBe(0);
    const triangle = fillPolygon(
      [
        [0, 0],
        [40, 0],
        [0, 40],
      ],
      40,
      40,
    );
    expect(triangle.reduce((a, b) => a + b, 0)).toBeGreaterThan(800 - 25);
    expect(triangle.reduce((a, b) => a + b, 0)).toBeLessThan(800 + 25);
  });

  it("blurs as a Gaussian of the given standard deviation, keeping the total", () => {
    for (const sigma of [2, 5.04, 21.2]) {
      const widths = boxWidths(sigma);
      expect(widths).toHaveLength(3);
      for (const w of widths) expect(w % 2).toBe(1);
      // Variances add: a box of width w has (w² - 1) / 12.
      const variance = widths.reduce((v, w) => v + (w * w - 1) / 12, 0);
      expect(Math.sqrt(variance)).toBeCloseTo(sigma, 0);
    }
    const n = 81;
    const dot = new Float32Array(n * n);
    dot[40 * n + 40] = 1;
    const out = gaussBlur(dot, n, n, 5);
    let sum = 0;
    let vx = 0;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        sum += out[y * n + x];
        vx += out[y * n + x] * (x - 40) ** 2;
      }
    expect(sum).toBeCloseTo(1, 5);
    expect(Math.sqrt(vx)).toBeCloseTo(5, 0);
  });

  it("reaches three standard deviations past every outline", () => {
    const r = groundRect();
    for (const g of GROUNDS) {
      const reach = (3 * g.blur) / 100;
      for (const [x, y] of g.points) {
        expect(x / DESIGN_W - reach).toBeGreaterThanOrEqual(r.x - 1e-9);
        expect(y / DESIGN_W - reach).toBeGreaterThanOrEqual(r.y - 1e-9);
        expect(x / DESIGN_W + reach).toBeLessThanOrEqual(r.x + r.w + 1e-9);
        expect(y / DESIGN_W + reach).toBeLessThanOrEqual(r.y + r.h + 1e-9);
      }
    }
  });

  it("lays each shadow over the last at its opacity, over the texels' own extent", () => {
    // Two large squares, half opaque, the second offset: where both fall,
    // 1 - (1 - 0.5)² of the light is taken.
    const sq = (x0: number): Ground => ({
      points: [
        [x0, 0],
        [x0 + 600, 0],
        [x0 + 600, 600],
        [x0, 600],
      ],
      blur: 1,
      opacity: 0.5,
    });
    const t = groundTexture([sq(0), sq(300)], 64);
    const at = (x: number, y: number) =>
      t.data[
        Math.floor(((y / DESIGN_W - t.rect.y) / t.rect.h) * t.h) * t.w +
          Math.floor(((x / DESIGN_W - t.rect.x) / t.rect.w) * t.w)
      ];
    expect(at(450, 300)).toBe(Math.round(0.75 * 255));
    expect(at(150, 300)).toBe(Math.round(0.5 * 255));
    expect(at(750, 300)).toBe(Math.round(0.5 * 255));
    // Its rectangle is exactly its texels: w texels at 64 per sheet width.
    expect(t.rect.w).toBeCloseTo(t.w / 64, 12);
    expect(t.rect.h).toBeCloseTo(t.h / 64, 12);
  });
});

describe("imagesSettled", () => {
  // Stand-ins for <img>: an EventTarget with `complete`.
  class Img extends EventTarget {
    constructor(public complete: boolean) {
      super();
    }
  }
  const root = (...imgs: Img[]) => ({ querySelectorAll: () => imgs }) as unknown as Element;
  const settledYet = async (p: Promise<void>) => {
    let done = false;
    void p.then(() => (done = true));
    for (let i = 0; i < 5; i++) await Promise.resolve();
    return done;
  };

  it("resolves at once when every image is complete", async () => {
    expect(await settledYet(imagesSettled(root(new Img(true), new Img(true))))).toBe(true);
  });

  it("waits for an image still loading, until it loads", async () => {
    const late = new Img(false);
    const p = imagesSettled(root(new Img(true), late));
    expect(await settledYet(p)).toBe(false);
    late.dispatchEvent(new Event("load"));
    expect(await settledYet(p)).toBe(true);
  });

  it("settles on an image that fails, too", async () => {
    const broken = new Img(false);
    const p = imagesSettled(root(broken));
    expect(await settledYet(p)).toBe(false);
    broken.dispatchEvent(new Event("error"));
    expect(await settledYet(p)).toBe(true);
  });
});

describe("the redraw triggers", () => {
  it("matches one device-pixel ratio in the standard and the WebKit form", () => {
    expect(dprQueryText(2)).toBe("(resolution: 2dppx), (-webkit-device-pixel-ratio: 2)");
    expect(dprQueryText(1.25)).toBe("(resolution: 1.25dppx), (-webkit-device-pixel-ratio: 1.25)");
  });

  it("reads a computed font-family list as the names it lists, quotes and case dropped", () => {
    expect(familyNames(`"Inter Tight", 'Brand Serif', SANS-serif`)).toEqual([
      "inter tight",
      "brand serif",
      "sans-serif",
    ]);
  });

  it("redraws for a font load whose faces the sheet's text uses, in any quoting or case", () => {
    const used = familyNames(`"Inter Tight", sans-serif`);
    expect(usesFont(used, [{ family: '"Inter Tight"' }])).toBe(true);
    expect(usesFont(used, [{ family: "inter tight" }])).toBe(true);
    expect(usesFont(used, [{ family: "Modal Sans" }, { family: "SANS-SERIF" }])).toBe(true);
  });

  it("ignores a font load of families the sheet does not use", () => {
    expect(usesFont(familyNames("Inter"), [{ family: "Consent Mono" }])).toBe(false);
    expect(usesFont(familyNames("Inter"), [])).toBe(false);
  });

  it("redraws for an event with no faces listed, as before", () => {
    expect(usesFont(familyNames("Inter"), undefined)).toBe(true);
  });
});
