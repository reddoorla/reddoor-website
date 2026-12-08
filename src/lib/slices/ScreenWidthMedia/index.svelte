<script lang="ts">
  import { MAX_IMAGE_W } from "$lib/images";
  import { PrismicImage, PrismicRichText } from "@prismicio/svelte";
  import { asImageSrc, isFilled, type Content } from "@prismicio/client";
  import Video from "$lib/components/Video.svelte";
  import { videoFor } from "$lib/video/media";
  import { page } from "$app/state";
  import SliceSection from "$lib/components/SliceSection.svelte";
  import { resolvePadding } from "$lib/utils/slicePadding";
  import ContentWidth from "$lib/components/ContentWidth/ContentWidth.svelte";

  let { slice }: { slice: Content.ScreenWidthImageSlice } = $props();

  const backgroundColorString = $derived("bg-" + slice.primary.background);

  const pad = $derived(resolvePadding(slice.primary, false));

  // The R2 renditions when the build encoded this video, else the Prismic files.
  const video = $derived(
    videoFor(
      slice.primary.video_mp4,
      slice.primary.video_mp4_mobile,
      slice.primary.video_captions,
      page.data.videos,
    ),
  );

  /**
   * Author-selected aspect ratio. Full literal class names — Tailwind's scanner
   * cannot see a composed `aspect-${x}`.
   */
  const ASPECT_CLASS: Record<string, string> = {
    square: "aspect-square",
    "4/3": "aspect-4/3",
    "3/4": "aspect-3/4",
    "16/9": "aspect-video",
    "9/16": "aspect-9/16",
  };
  const aspectClass = $derived(ASPECT_CLASS[slice.primary.aspect ?? ""] ?? "");

  /**
   * Video MUST end up with an aspect ratio; an image need not.
   *
   * An <img> carries intrinsic dimensions, so leaving the ratio unset just lets
   * it lay out naturally. An <iframe> has none — with no ratio it falls back to
   * the CSS default iframe height of 150px, so a full-bleed video renders as a
   * 1440x150 letterbox slot. That is exactly what /portfolio/msot was doing:
   * its document has no `aspect` set, and the ternary here quietly resolved to
   * "". 16/9 is the right default for video and matches the `aspect` field's own
   * placeholder.
   */
  const videoAspectClass = $derived(aspectClass || "aspect-video");

  /** Height over width of the image as drawn: the author's aspect, else the file's. */
  const ASPECT_RATIO: Record<string, number> = {
    square: 1,
    "4/3": 3 / 4,
    "3/4": 4 / 3,
    "16/9": 9 / 16,
    "9/16": 16 / 9,
  };
  const dims = $derived(slice.primary.image?.dimensions);
  const heightPerWidth = $derived(
    ASPECT_RATIO[slice.primary.aspect ?? ""] ?? (dims ? dims.height / dims.width : 0),
  );

  /**
   * Pinned: the image sticks while the next slice scrolls up over it
   * (Revogen's old branding under the new, Figma 1190:8432). The section is
   * one image taller than the image, and gives that height back with a
   * negative bottom margin, so the next slice starts right under the image
   * and the image stays stuck for exactly one image height of scroll. The
   * next slice paints over it because it is later in the page and positioned
   * (`relative`). An image taller than the screen sticks by its bottom edge.
   * A pinned video does not pin: its player needs the normal flow.
   */
  const pinned = $derived(
    !!slice.primary.pinned &&
      heightPerWidth > 0 &&
      !(slice.primary.vimeoid || video.mp4 || video.mobileMp4),
  );
</script>

{#snippet caption(top: string)}
  {#if isFilled.richText(slice.primary.caption)}
    <div class="absolute inset-x-0 {top} z-20 text-black [&_p]:text-base [&_strong]:font-bold">
      <ContentWidth class="relative">
        <PrismicRichText field={slice.primary.caption} />
      </ContentWidth>
    </div>
  {/if}
{/snippet}

<SliceSection
  {slice}
  class="w-full relative {pinned ? 'overflow-clip' : 'overflow-hidden'} {pad.padTop
    ? 'pt-12'
    : ''} {pad.padBottom ? 'pb-12' : ''} {backgroundColorString}"
  style={pinned ? `margin-bottom: calc(-100vw * ${heightPerWidth})` : undefined}
>
  {#if slice.primary.vimeoid || video.mp4 || video.mobileMp4}
    <PrismicImage
      class="w-screen h-full object-cover absolute {pad.padTop ? 'top-12' : 'top-0'} left-0 z-0"
      field={slice.primary.image}
      imgixParams={{ auto: ["format", "compress"], fit: "max", w: MAX_IMAGE_W }}
      widths={[640, 960, 1280, 1920, 2560]}
      sizes="100vw"
      loading="lazy"
      decoding="async"
    />

    <Video
      mp4={video.mp4}
      mobileMp4={video.mobileMp4}
      vimeoId={slice.primary.vimeoid}
      mode={slice.primary.loopvideo ? "background" : "player"}
      title={slice.primary.image?.alt || undefined}
      poster={asImageSrc(slice.primary.image, {
        auto: ["format", "compress"],
        fit: "max",
        w: undefined,
        h: undefined,
        width: 1920,
      }) ?? video.poster}
      captions={video.captions}
      controlClass={pad.padBottom ? "bottom-16 right-4" : "bottom-4 right-4"}
      hasPoster={isFilled.image(slice.primary.image)}
      allow="autoplay; fullscreen;"
      class="{videoAspectClass} relative z-10 mx-auto w-screen object-cover"
    />
    {@render caption(pad.padTop ? "top-22" : "top-10")}
  {:else}
    <div
      class={pinned ? "sticky" : "relative"}
      style={pinned ? `top: min(0px, calc(100lvh - 100vw * ${heightPerWidth}))` : undefined}
      data-pinned={pinned || undefined}
    >
      <PrismicImage
        class="w-screen object-cover {aspectClass} {pinned ? 'block' : ''}"
        field={slice.primary.image}
        imgixParams={{ auto: ["format", "compress"], fit: "max", w: MAX_IMAGE_W }}
        widths={[640, 960, 1280, 1920, 2560]}
        sizes="100vw"
        loading="lazy"
        decoding="async"
      />
      {@render caption("top-10")}
    </div>
    {#if pinned}
      <div aria-hidden="true" style="height: calc(100vw * {heightPerWidth})"></div>
    {/if}
  {/if}
</SliceSection>
