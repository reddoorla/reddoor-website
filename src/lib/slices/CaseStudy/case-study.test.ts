import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import { ssr } from "$lib/report/ssr-test-harness";

vi.mock("$app/state", () => ({ page: { data: { videos: {} } } }));
vi.mock("@prismicio/svelte", async () => {
  const stub = ".svelte-kit/report-ssr/case-study-image-stub.svelte";
  mkdirSync(".svelte-kit/report-ssr", { recursive: true });
  writeFileSync(stub, `<script>let { field } = $props();</script><img alt="" src={field.url} />`);
  return { PrismicImage: await ssr(stub) };
});

const CaseStudy = await ssr<{ slice: unknown }>("src/lib/slices/CaseStudy/index.svelte");

const image = (name: string) => ({
  url: `https://images.prismic.io/reddoor-la/${name}.jpg`,
  alt: "",
  dimensions: { width: 1440, height: 831 },
});
const html = (over: Record<string, unknown>) =>
  render(CaseStudy, {
    props: {
      slice: {
        slice_type: "case_study",
        variation: "default",
        primary: {
          isAnimated: false,
          after_image: image("one"),
          after_images: [{ image: image("two") }, { image: image("three") }],
          ...over,
        },
      },
    },
  }).body;

describe("CaseStudy's after slides", () => {
  it("rotate when there is no video", () => {
    const page = html({});
    for (const name of ["one", "two", "three"]) expect(page).toContain(`/${name}.jpg`);
    expect(page).toContain("<button");
  });

  it.each([
    ["a file", { video_mp4: { link_type: "Media", url: "https://x.test/a.mp4", name: "a.mp4" } }],
    ["a Vimeo id", { vimeo_id: "76979871" }],
  ])("are one still under %s: no second slide, no slideshow controls (#298)", (_n, video) => {
    const page = html(video);
    expect(page).toContain("/one.jpg");
    expect(page).not.toContain("/two.jpg");
    expect(page).not.toMatch(/slide/i);
  });
});
