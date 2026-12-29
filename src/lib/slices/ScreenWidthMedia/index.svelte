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

  let {
    slice,
    slices = [],
    index = 0,
  }: {
    slice: Content.ScreenWidthImageSlice;
    slices?: { slice_type: string; primary?: { hide?: boolean | null } }[];
    index?: number;
  } = $props();

  const CAPTION_DARK: string = "#000000";
  const CAPTION_LIGHT: string = "#FFFFFF";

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

  /** Height over width as drawn: the author's aspect, else the file's (a video's default is 16/9). */
  const ASPECT_RATIO: Record<string, number> = {
    square: 1,
    "4/3": 3 / 4,
    "3/4": 4 / 3,
    "16/9": 9 / 16,
    "9/16": 16 / 9,
  };
  type Media = Content.ScreenWidthImageSlice["primary"];
  /** Drawn as a video: the same test the template's branch makes. */
  const isVideo = (p: Media) => {
    const v = videoFor(p.video_mp4, p.video_mp4_mobile, null, page.data.videos);
    return !!(p.vimeoid || v.mp4 || v.mobileMp4);
  };
  const ratioOf = (p: Media): number => {
    const set = ASPECT_RATIO[p.aspect ?? ""];
    if (isVideo(p)) return set ?? 9 / 16;
    if (!isFilled.image(p.image)) return 0;
    const d = p.image.dimensions;
    return set ?? (d.width > 0 ? d.height / d.width : 0);
  };
  const heightPerWidth = $derived(ratioOf(slice.primary));

  /** Height over width of the author's crop at 767px and below. A video is never cropped. */
  const PHONE_CROP: Record<string, number> = { "4/3": 3 / 4, square: 1, "4/5": 5 / 4 };
  const phoneCropOf = (p: Media): number | undefined =>
    isVideo(p) ? undefined : PHONE_CROP[p.phone_crop ?? ""];
  const phoneRatioOf = (p: Media): number => phoneCropOf(p) ?? ratioOf(p);
  const phoneCrop = $derived(phoneCropOf(slice.primary));

  /** A crop taller than the file scales it up past the screen's width, so ask for that width. */
  const sizes = $derived.by(() => {
    const d = slice.primary.image?.dimensions;
    if (!phoneCrop || !d) return "100vw";
    return `(max-width: 767px) ${Math.ceil(100 * Math.max(1, (phoneCrop * d.width) / d.height))}vw, 100vw`;
  });

  /**
   * Pinned: the image sticks for one image height while the next slice scrolls
   * over it (spacer plus negative margin). The next visible slice must be a
   * screen-width image or video at least as tall: it is `relative`, so it
   * paints over the sticky image, and it covers all of it. Any other slice
   * would sit under the image. `clip`, not `hidden`: `hidden` makes the
   * section the scroll container and nothing sticks. A video never pins.
   * Phone crops change both heights, so phones have their own pin height: 0
   * (scrolls normally) when the next slice is too short there.
   */
  const nextVisible = $derived(slices.slice(index + 1).find((s) => !s.primary?.hide));
  const pinned = $derived(
    !!slice.primary.pinned &&
      heightPerWidth > 0 &&
      !(slice.primary.vimeoid || video.mp4 || video.mobileMp4) &&
      nextVisible?.slice_type === "screen_width_image" &&
      ratioOf(nextVisible.primary as Media) >= heightPerWidth,
  );
  const pinPhone = $derived.by(() => {
    if (!pinned) return 0;
    const height = phoneRatioOf(slice.primary);
    return phoneRatioOf(nextVisible?.primary as Media) >= height ? height : 0;
  });
  /** The pull-up: the spacer, plus the bottom padding the next slice would start below. */
  const pullUp = $derived(`calc(-100vw * var(--pin)${pad.padBottom ? " - 3rem" : ""})`);
</script>

<SliceSection
  {slice}
  class="w-full relative {pinned
    ? 'overflow-clip [--pin:var(--pin-wide)] max-md:[--pin:var(--pin-phone)]'
    : 'overflow-hidden'} {pinned && !pinPhone ? 'max-md:mb-0!' : ''} {pad.padTop
    ? 'pt-12'
    : ''} {pad.padBottom ? 'pb-12' : ''} {backgroundColorString}"
  style={pinned
    ? `--pin-wide: ${heightPerWidth}; --pin-phone: ${pinPhone}; margin-bottom: ${pullUp}`
    : undefined}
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
        // As wide as the still underneath can be, or it paints softer over it.
        width: MAX_IMAGE_W,
      }) ?? video.poster}
      captions={video.captions}
      controlClass={pad.padBottom ? "bottom-16 right-4" : "bottom-4 right-4"}
      hasPoster={isFilled.image(slice.primary.image)}
      allow="autoplay; fullscreen;"
      class="{videoAspectClass} relative z-10 mx-auto w-screen object-cover"
    />
  {:else}
    <div
      class={pinned ? "sticky" : "relative"}
      style={pinned ? `top: min(0px, calc(100svh - 100vw * var(--pin)))` : undefined}
      style:--phone-height={phoneCrop}
      data-pinned={pinned || undefined}
    >
      <PrismicImage
        class="w-screen object-cover {aspectClass} {phoneCrop
          ? 'max-md:aspect-[1/var(--phone-height)] max-md:object-left'
          : ''}"
        field={slice.primary.image}
        imgixParams={{ auto: ["format", "compress"], fit: "max", w: MAX_IMAGE_W }}
        widths={[640, 960, 1280, 1920, 2560]}
        {sizes}
        loading="lazy"
        decoding="async"
      />
      {#if isFilled.richText(slice.primary.caption)}
        <div
          class="pointer-events-none absolute inset-x-0 top-10 z-10 max-md:top-5 [&_p]:text-base max-md:[&_p]:text-sm max-md:[&_p]:leading-5 [&_strong]:font-bold"
          style:color={slice.primary.caption_color === "light" ? CAPTION_LIGHT : CAPTION_DARK}
        >
          <ContentWidth class="relative">
            <PrismicRichText field={slice.primary.caption} />
          </ContentWidth>
        </div>
      {/if}
    </div>
    {#if pinned}
      <div aria-hidden="true" style="height: calc(100vw * var(--pin))"></div>
    {/if}
  {/if}
</SliceSection>
