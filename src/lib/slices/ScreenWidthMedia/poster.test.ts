import { expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { MAX_IMAGE_W } from "$lib/images";
import { ssr } from "$lib/report/ssr-test-harness";

// What the slice hands the player. The player itself sets its poster only once
// it nears the viewport, so a server render never shows it.
const player = vi.hoisted(() => vi.fn());
vi.mock("$app/state", () => ({ page: { data: { videos: {} } } }));
vi.mock("@prismicio/svelte", () => ({ PrismicImage: () => {}, PrismicRichText: () => {} }));
vi.mock("$lib/components/Video.svelte", () => ({
  default: (_renderer: unknown, props: Record<string, unknown>) => player({ ...props }),
}));

const ScreenWidthMedia = await ssr<{ slice: unknown }>(
  "src/lib/slices/ScreenWidthMedia/index.svelte",
);

it("asks for a poster as wide as the still under it can be (#298)", () => {
  const slice = {
    slice_type: "screen_width_image",
    variation: "default",
    primary: {
      image: {
        url: "https://images.prismic.io/reddoor-la/poster.jpg",
        alt: "",
        dimensions: { width: 3840, height: 2160 },
      },
      vimeoid: "76979871",
      loopvideo: false,
    },
  };
  void render(ScreenWidthMedia, { props: { slice } }).body;
  const { poster } = player.mock.calls[0]![0] as { poster: string };
  const url = new URL(poster);
  expect(url.searchParams.get("width") ?? url.searchParams.get("w")).toBe(String(MAX_IMAGE_W));
  expect(url.searchParams.get("fit")).toBe("max");
});
