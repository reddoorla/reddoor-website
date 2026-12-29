<script lang="ts">
  import { onMount } from "svelte";
  import ScreenWidthMedia from "$lib/slices/ScreenWidthMedia/index.svelte";
  import type { ScreenWidthImageSlice } from "../../../../prismicio-types";

  // The real ScreenWidthImage slice, for tests/smoke/screen-width-image.spec.ts:
  // a cropped photo, a pinned photo followed by a tall one, and a pinned photo
  // whose next photo is too short on a phone. The photos are Unsplash, which
  // is imgix-backed like Prismic media. The whole page is one dev route; the
  // slices are passed the list and index a page would give them.
  onMount(() => document.documentElement.setAttribute("data-hydrated", "true"));

  const photo = (id: string, url: string, width: number, height: number) => ({
    id,
    url,
    alt: "Fixture photo",
    copyright: null,
    dimensions: { width, height },
    edit: { x: 0, y: 0, zoom: 1, background: "transparent" },
  });

  const base = {
    background: "white",
    caption: null,
    caption_color: "dark",
    video_mp4: null,
    video_mp4_mobile: null,
    video_captions: null,
    vimeoid: null,
    loopvideo: false,
    hide: false,
    hasTopPadding: true,
    hasBottomPadding: true,
    pinned: false,
    phone_crop: "original",
  };

  const slice = (id: string, primary: Record<string, unknown>) =>
    ({
      id: `screen_width_image$${id}`,
      slice_type: "screen_width_image",
      slice_label: null,
      variation: "default",
      version: "fixture",
      items: [],
      primary: { ...base, ...primary },
    }) as unknown as ScreenWidthImageSlice;

  const LANDSCAPE = "https://images.unsplash.com/photo-1497366216548-37526070297c";
  const PORTRAIT = "https://images.unsplash.com/photo-1491975474562-1f4e30bc9468";
  const WIDE = "https://images.unsplash.com/photo-1560250097-0b93528c311a";

  const cropped = slice("cropped", {
    image: photo("cropped", LANDSCAPE, 1920, 1080),
    aspect: "free",
    phone_crop: "square",
  });

  const pinnedTall = slice("pinned-tall", {
    image: photo("pinned-tall", WIDE, 3840, 2160),
    aspect: "16/9",
    pinned: true,
  });
  const tallNext = slice("tall-next", {
    image: photo("tall-next", PORTRAIT, 1200, 1600),
    aspect: "3/4",
  });

  const pinnedShort = slice("pinned-short", {
    image: photo("pinned-short", WIDE, 3840, 2160),
    aspect: "16/9",
    phone_crop: "square",
    pinned: true,
  });
  const shortOnPhone = slice("short-on-phone", {
    image: photo("short-on-phone", LANDSCAPE, 1920, 1080),
    aspect: "3/4",
    phone_crop: "4/3",
  });

  const slices = [cropped, pinnedTall, tallNext, pinnedShort, shortOnPhone];
</script>

<svelte:head>
  <title>screen width fixture — Reddoor</title>
  <meta name="robots" content="noindex" />
</svelte:head>

{#each slices as s, i (s.id)}
  <div data-fixture-slice={s.id.split("$")[1]}>
    <ScreenWidthMedia slice={s} {slices} index={i} />
  </div>
{/each}
