import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { ssr } from "$lib/report/ssr-test-harness";
import model from "./model.json";

// The page's `videos` (what +layout.server.ts resolves) is the only input that
// decides which file a slice plays, so it is what each test sets.
const state = vi.hoisted(() => ({ page: { data: { videos: {} as Record<string, unknown> } } }));
vi.mock("$app/state", () => state);

// The unit config has no Svelte plugin, so each component the slice imports is
// compiled by the same harness as the slice. PrismicImage ships uncompiled
// .svelte files, and only the <source> of the video matters here: a no-op does.
// PrismicRichText is a folder of components the harness cannot compile, so a
// stub prints the caption's plain text, which is what the caption tests read.
vi.mock("@prismicio/svelte", async () => {
  const stub = ".svelte-kit/report-ssr/rich-text-stub.svelte";
  mkdirSync(".svelte-kit/report-ssr", { recursive: true });
  writeFileSync(
    stub,
    `<script>import { asText } from "@prismicio/client"; let { field } = $props();</script><p>{asText(field)}</p>`,
  );
  return { PrismicImage: () => {}, PrismicRichText: await ssr(stub) };
});
vi.mock("$lib/components/VimeoEmbed.svelte", async () => ({
  default: await ssr("src/lib/components/VimeoEmbed.svelte"),
}));
vi.mock("$lib/components/Video.svelte", async () => ({
  default: await ssr("src/lib/components/Video.svelte"),
}));
vi.mock("$lib/components/SliceSection.svelte", async () => ({
  default: await ssr("src/lib/components/SliceSection.svelte"),
}));
vi.mock("$lib/components/ContentWidth/ContentWidth.svelte", async () => ({
  default: await ssr("src/lib/components/ContentWidth/ContentWidth.svelte"),
}));

const ScreenWidthMedia = await ssr<{ slice: unknown; slices?: unknown[]; index?: number }>(
  "src/lib/slices/ScreenWidthMedia/index.svelte",
);

const PRISMIC_MP4 = "https://reddoor-la.cdn.prismic.io/reddoor-la/a1_alpha-1080.mp4";
const R2_MP4 =
  "https://media.reddoorla.com/reddoor-website/alpha-0123456789/player-x/alpha-1080.mp4";
const R2_POSTER =
  "https://media.reddoorla.com/reddoor-website/alpha-0123456789/player-x/alpha-poster.jpg";

/** A screen_width_image slice whose video_mp4 is PRISMIC_MP4, as pipeline-rules.json classes it. */
const slice = {
  slice_type: "screen_width_image",
  variation: "default",
  primary: {
    hide: false,
    background: "white",
    image: {
      url: "https://images.prismic.io/reddoor-la/poster.jpg",
      alt: "",
      dimensions: { width: 1920, height: 1080 },
    },
    video_mp4: {
      link_type: "Media",
      url: PRISMIC_MP4,
      name: "alpha-1080.mp4",
      kind: "file",
    },
    video_mp4_mobile: null,
    video_captions: null,
    vimeoid: null,
    loopvideo: true,
    aspect: "16/9",
  },
};

/** The `src` of every <source> the slice renders. */
function sourceSrcs(html: string): string[] {
  return [...html.matchAll(/<source\b[^>]*\bsrc="([^"]*)"/g)].map((m) => m[1]!);
}

describe("ScreenWidthMedia plays the R2 file its build resolved", () => {
  it("plays the media.reddoorla.com file when the page lists the video", () => {
    state.page = {
      data: {
        videos: {
          [PRISMIC_MP4]: { mp4: R2_MP4, mobileMp4: null, poster: R2_POSTER, captions: null },
        },
      },
    };

    const html = render(ScreenWidthMedia, { props: { slice } }).body;

    expect(sourceSrcs(html)).toContain(R2_MP4);
    expect(html).not.toContain(PRISMIC_MP4);
  });

  it("plays the Prismic file when the page lists no rendition for the video", () => {
    state.page = { data: { videos: {} } };

    const html = render(ScreenWidthMedia, { props: { slice } }).body;

    expect(sourceSrcs(html)).toContain(PRISMIC_MP4);
    expect(html).not.toContain("media.reddoorla.com");
  });
});

/** The same slice as a plain image: no video of any kind. */
const imageSlice = {
  ...slice,
  primary: { ...slice.primary, video_mp4: null, loopvideo: false, aspect: "free" },
};
const CAPTION = [
  {
    type: "paragraph",
    text: "Old Branding: Generic and inconsistent",
    spans: [{ type: "strong", start: 0, end: 13 }],
  },
];

describe("ScreenWidthMedia sets an author's caption on the image", () => {
  it("shows the caption text", () => {
    state.page = { data: { videos: {} } };
    const html = render(ScreenWidthMedia, {
      props: { slice: { ...imageSlice, primary: { ...imageSlice.primary, caption: CAPTION } } },
    }).body;

    expect(html).toContain("Old Branding: Generic and inconsistent");
  });

  it("sets no caption on a video, whose player owns that corner", () => {
    state.page = { data: { videos: {} } };
    const html = render(ScreenWidthMedia, {
      props: { slice: { ...slice, primary: { ...slice.primary, caption: CAPTION } } },
    }).body;

    expect(html).not.toContain("Old Branding");
  });
});

describe("ScreenWidthMedia draws the caption in the author's colour", () => {
  /** The contrast of the drawn caption on a black and on a white photo. */
  const contrastOf = (caption_color?: string | null) => {
    state.page = { data: { videos: {} } };
    const primary = { ...imageSlice.primary, caption: CAPTION, caption_color };
    const html = render(ScreenWidthMedia, { props: { slice: { ...imageSlice, primary } } }).body;
    // The colour set on an element that is still open where the caption text starts.
    const hex = /(?<![-\w])color:\s*#([0-9a-f]{3,6})\b[^>]*>(?:(?!<\/).)*Old Branding/is.exec(
      html,
    )?.[1];
    if (!hex) throw new Error("the caption has no colour");
    const full = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
    const [r, g, b] = [0, 2, 4]
      .map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [
      number,
      number,
      number,
    ];
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return { onBlack: (luminance + 0.05) / 0.05, onWhite: 1.05 / (luminance + 0.05) };
  };

  // A document saved before the field existed has no value for it.
  it.each([undefined, null, "dark"])("stays readable on a light photo when it is %s", (value) => {
    expect(contrastOf(value).onWhite).toBeGreaterThanOrEqual(4.5);
  });

  it("is readable on a dark photo when the author picks light", () => {
    expect(contrastOf("light").onBlack).toBeGreaterThanOrEqual(4.5);
  });

  it("offers the author both colours in Prismic, dark unless they choose", () => {
    const field = model.variations[0]!.primary.caption_color;
    expect(field.config.options).toEqual(expect.arrayContaining(["dark", "light"]));
    expect(field.config.default_value).toBe("dark");
  });
});

describe("ScreenWidthMedia pins an image for the next slice to slide over", () => {
  /** Render `s` pinned, followed on the page by `next`. */
  const pinnedOf = (s: { primary: object }, next: { slice_type: string } = imageSlice) => {
    const pinnedSlice = { ...s, primary: { ...s.primary, pinned: true } };
    return render(ScreenWidthMedia, {
      props: { slice: pinnedSlice, slices: [pinnedSlice, next], index: 0 },
    }).body;
  };

  it("pins an image when the author asks", () => {
    state.page = { data: { videos: {} } };
    const html = pinnedOf(imageSlice);
    expect(html).toContain("data-pinned");
    // The pull-up is what lets the next slice start under the image and slide over it.
    expect(html).toContain("margin-bottom");
  });

  it("does not pin an image the author left unpinned", () => {
    state.page = { data: { videos: {} } };
    const html = render(ScreenWidthMedia, {
      props: { slice: imageSlice, slices: [imageSlice, imageSlice], index: 0 },
    }).body;
    expect(html).not.toContain("data-pinned");
  });

  it("does not pin a video, whose player needs the normal flow", () => {
    state.page = { data: { videos: {} } };
    const html = pinnedOf(slice);
    expect(html).not.toContain("data-pinned");
    // The pull-up margin is what would let the next slice cover the video.
    expect(html).not.toContain("margin-bottom");
  });

  it("does not pin over a next slice that would slide under the image", () => {
    state.page = { data: { videos: {} } };
    const text = { slice_type: "rich_text", variation: "default", primary: { hide: false } };
    const html = pinnedOf(imageSlice, text);
    expect(html).not.toContain("data-pinned");
    expect(html).not.toContain("margin-bottom");
  });

  it("does not pin as the last slice on the page", () => {
    state.page = { data: { videos: {} } };
    const lone = { ...imageSlice, primary: { ...imageSlice.primary, pinned: true } };
    const html = render(ScreenWidthMedia, {
      props: { slice: lone, slices: [lone], index: 0 },
    }).body;
    expect(html).not.toContain("data-pinned");
  });

  it("looks past a hidden slice to the next one the visitor sees", () => {
    state.page = { data: { videos: {} } };
    const pinnedSlice = { ...imageSlice, primary: { ...imageSlice.primary, pinned: true } };
    const hidden = { slice_type: "rich_text", variation: "default", primary: { hide: true } };
    const html = render(ScreenWidthMedia, {
      props: { slice: pinnedSlice, slices: [pinnedSlice, hidden, imageSlice], index: 0 },
    }).body;
    expect(html).toContain("data-pinned");
  });

  it("does not pin over a next image too short to cover it", () => {
    state.page = { data: { videos: {} } };
    const short = { ...imageSlice, primary: { ...imageSlice.primary, aspect: "16/9" } };
    const tall = { ...imageSlice, primary: { ...imageSlice.primary, aspect: "3/4" } };
    expect(pinnedOf(tall, short)).not.toContain("data-pinned");
  });
});
