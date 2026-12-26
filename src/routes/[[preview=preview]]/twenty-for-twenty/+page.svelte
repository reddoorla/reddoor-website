<script lang="ts">
  import { untrack } from "svelte";
  import Video from "$lib/components/Video.svelte";
  import { hostedVideo } from "$lib/video/hosted";
  import { MAX_IMAGE_W } from "$lib/images";
  import ContentWidth from "$lib/components/ContentWidth/ContentWidth.svelte";
  import { animateIn as anim } from "$lib/actions/animateIn";
  import DefaultButton from "$lib/components/Buttons/DefaultButton.svelte";
  import type { ImageField } from "@prismicio/client";
  import { PrismicImage } from "@prismicio/svelte";
  import { cardAt } from "$lib/twenty-for-twenty/cardAt";
  import { slugForCard, parseCardNumberFromHash } from "$lib/twenty-for-twenty/hash";
  import twentySketchFallback from "$lib/assets/images/twenty-sketch-fallback.png";

  type ProjectCard = {
    number: number;
    name: string | null | undefined;
    image: ImageField | string | null | undefined;
    body: string | null | undefined;
    dates: string | null | undefined;
    mediums: string;
    href: string | null | undefined;
  };

  let { data }: { data: { projectCards: ProjectCard[] } } = $props();

  const projectCardArray = $derived<ProjectCard[]>(data.projectCards || []);

  let cardStackProgress = $state(0);
  let targetProgress = $state(0);
  let cardsSection: HTMLElement;
  let viewportHeight = $state(0);
  let animationFrameId = 0;

  // Background Vimeo sketch: shown only once the player confirms playback via its
  // postMessage API. Until then (and forever, if autoplay is blocked — e.g. iPad
  // Low Power Mode, or a cross-origin autoplay denial) the static fallback frame
  // stays visible, so the box is never blank.
  let vimeoIframe: HTMLIFrameElement | undefined = $state();
  let videoPlaying = $state(false);
  // The self-hosted sketch's own reveal (Video.svelte's bindable `playing`).
  let hostedPlaying = $state(false);
  const TWENTY_VIMEO = "1125997849";
  const twentyVideo = hostedVideo(TWENTY_VIMEO);

  // Honor Reduce Motion: motion-sensitive users get the static sketch and the
  // video is never embedded or played (WCAG 2.3.3 / 2.2.2). This is independent
  // of iOS Low Power Mode — that's a separate setting iOS does not surface to JS.
  let prefersReducedMotion = $state(false);

  const lerp = (start: number, end: number, factor: number) => {
    return start + (end - start) * factor;
  };

  const calculateTargetProgress = () => {
    if (!cardsSection || typeof window === "undefined") return;

    const cardsRect = cardsSection.getBoundingClientRect();
    const pageScrollTop = window.pageYOffset || document.documentElement.scrollTop;
    const sectionOffsetTop = cardsSection.offsetTop;

    const scrollStart = sectionOffsetTop;
    const scrollEnd =
      sectionOffsetTop + cardsRect.height - viewportHeight - (40 * viewportHeight) / 100;
    const scrollRange = scrollEnd - scrollStart;

    const rawProgress = (pageScrollTop - scrollStart) / scrollRange;
    targetProgress = Math.max(0, Math.min(1, rawProgress));
  };

  const animate = () => {
    cardStackProgress = lerp(cardStackProgress, targetProgress, 0.15);
    animationFrameId = requestAnimationFrame(animate);
  };

  const calcCardTranslationInVH = (i: number) => {
    const l = projectCardArray.length - 1;
    const p = cardStackProgress;

    if (p < i / l) return 100;
    if (p > (i + 1) / l) return 0;
    return (1 - l * (p - i / l)) * 100;
  };

  const scrollTargetForCard = (cardIndex: number) => {
    if (!cardsSection || typeof window === "undefined") return null;
    const cardsRect = cardsSection.getBoundingClientRect();
    const sectionOffsetTop = cardsSection.offsetTop;
    const scrollStart = sectionOffsetTop;
    const scrollEnd =
      sectionOffsetTop + cardsRect.height - viewportHeight - (40 * viewportHeight) / 100;
    const L = projectCardArray.length;
    if (L === 0) return null;
    const progress = L === 1 ? 0 : cardIndex / (L - 1);
    return {
      scrollY: scrollStart + progress * (scrollEnd - scrollStart),
      progress,
    };
  };

  const resolveHashToScroll = () => {
    const number = parseCardNumberFromHash(window.location.hash);
    if (number === null) return;
    const cardIndex = projectCardArray.findIndex((c) => c.number === number);
    if (cardIndex < 0) return;
    const target = scrollTargetForCard(cardIndex);
    if (!target) return;
    window.scrollTo({ top: target.scrollY, behavior: "instant" });
    targetProgress = target.progress;
    cardStackProgress = target.progress;
  };

  // The router keeps its place in `history.state`: writing null there broke Back.
  let lastWrittenHash = "";

  const syncHashFromScroll = () => {
    if (typeof window === "undefined") return;
    if (!cardsSection) return;
    const L = projectCardArray.length;
    if (L === 0) return;

    const cardsRect = cardsSection.getBoundingClientRect();
    const sectionOffsetTop = cardsSection.offsetTop;
    const scrollStart = sectionOffsetTop;
    // Extend the upper bound past the animation-complete point so the trailing
    // grace at the bottom of the section belongs to the last card's hash,
    // rather than clearing the hash as soon as progress hits 1.
    const scrollEnd = sectionOffsetTop + cardsRect.height - viewportHeight;
    const pageScrollTop = window.pageYOffset || document.documentElement.scrollTop;

    // A pixel's grace: the browser may round the first card's position down.
    const inside = pageScrollTop >= scrollStart - 1 && pageScrollTop <= scrollEnd;

    if (!inside) {
      if (lastWrittenHash && window.location.hash === lastWrittenHash) {
        const url = window.location.pathname + window.location.search;
        window.history.replaceState(window.history.state, "", url);
        lastWrittenHash = "";
      }
      return;
    }

    const cardIndex = cardAt(targetProgress, L);
    const card = projectCardArray[cardIndex];
    const nextHash = "#" + slugForCard(card);
    if (nextHash === lastWrittenHash) return;
    if (nextHash === window.location.hash) {
      lastWrittenHash = nextHash;
      return;
    }
    window.history.replaceState(window.history.state, "", nextHash);
    lastWrittenHash = nextHash;
  };

  const handleScroll = () => {
    calculateTargetProgress();
    syncHashFromScroll();
  };

  function easeInQuint(x: number): number {
    return x * x * x * x * x;
  }

  $effect(() => {
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("hashchange", resolveHashToScroll);
    animationFrameId = requestAnimationFrame(animate);
    // Again when the cards or the viewport change, and only then: both calls read
    // and write the progress, so tracking them made this effect re-run itself
    // until Svelte stopped it, whenever the page mounted already scrolled.
    void projectCardArray;
    void viewportHeight;
    untrack(() => {
      // First, or the card at the current scroll position would replace the one
      // asked for. Not for an address the deck wrote itself: a phone's address
      // bar coming or going would throw the reader back to the card's start.
      if (window.location.hash !== lastWrittenHash) resolveHashToScroll();
      handleScroll();
    });

    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("hashchange", resolveHashToScroll);
      cancelAnimationFrame(animationFrameId);
    };
  });

  // Going back to a card, the pages being left are still above the deck while
  // they fade, and their height is in the reader's position. Chrome corrects for
  // that as each one goes; Safari does not, so the deck is put back where it was.
  $effect(() => {
    if (parseCardNumberFromHash(window.location.hash) === null) return;
    const leaving: Element[] = [];
    let page = cardsSection.closest("[data-page-transition]")?.previousElementSibling;
    for (; page; page = page.previousElementSibling)
      if (page.matches("[data-page-transition]")) leaving.push(page);
    const hold = () => {
      const { top } = cardsSection.getBoundingClientRect();
      requestAnimationFrame(() =>
        window.scrollBy({
          top: cardsSection.getBoundingClientRect().top - top,
          behavior: "instant",
        }),
      );
    };
    for (const el of leaving) el.addEventListener("outroend", hold);
    return () => {
      for (const el of leaving) el.removeEventListener("outroend", hold);
    };
  });

  // Track Reduce Motion and keep it live (users can toggle it without reloading).
  $effect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    prefersReducedMotion = mq.matches;
    const onChange = (e: MediaQueryListEvent) => (prefersReducedMotion = e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  });

  // Reveal the Vimeo iframe only while playback is *continuously* confirmed via
  // the player's postMessage API (no SDK dependency). iOS/iPadOS frequently
  // fires an initial play event and then silently suspends a muted background
  // autoplay — so a one-shot "it played" latch would hide the fallback and leave
  // a blank box. Instead we gate on the steady stream of timeupdate events: each
  // one (re)hides the fallback and arms a watchdog; if the stream stops (or we
  // get pause/ended), the static sketch comes back. A device that never really
  // plays never hides the fallback at all — so the box is never blank.
  $effect(() => {
    const iframe = vimeoIframe;
    // No iframe (also the Reduce Motion case — it isn't rendered): reset to the
    // static sketch and don't wire anything up.
    if (!iframe) {
      videoPlaying = false;
      return;
    }

    // Longer than the ~250–330ms timeupdate cadence, so a couple of dropped
    // ticks don't flicker the fallback, but short enough to recover quickly
    // when iOS suspends playback mid-stream.
    const PLAYBACK_TIMEOUT_MS = 700;
    let watchdog: ReturnType<typeof setTimeout> | undefined;

    const post = (method: string, value?: string) =>
      iframe.contentWindow?.postMessage(JSON.stringify({ method, value }), "*");

    const subscribe = () => {
      for (const event of ["timeupdate", "playProgress", "pause", "ended"]) {
        post("addEventListener", event);
      }
    };

    const onHeartbeat = () => {
      videoPlaying = true;
      clearTimeout(watchdog);
      watchdog = setTimeout(() => (videoPlaying = false), PLAYBACK_TIMEOUT_MS);
    };

    const onStop = () => {
      clearTimeout(watchdog);
      videoPlaying = false;
    };

    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframe.contentWindow) return;
      let data: { event?: string };
      try {
        data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      switch (data?.event) {
        // Vimeo emits "ready" once the player is live — (re)subscribe then,
        // since listeners registered before ready can be dropped.
        case "ready":
          subscribe();
          break;
        case "timeupdate":
        case "playProgress":
          onHeartbeat();
          break;
        case "pause":
        case "ended":
          onStop();
          break;
      }
    };

    window.addEventListener("message", onMessage);
    iframe.addEventListener("load", subscribe);
    subscribe(); // in case the iframe already loaded before this effect ran

    return () => {
      window.removeEventListener("message", onMessage);
      iframe.removeEventListener("load", subscribe);
      clearTimeout(watchdog);
    };
  });
</script>

<svelte:window bind:innerHeight={viewportHeight} />

<section class="w-screen bg-paper py-16">
  <!-- The page's one real heading. The "20 for" lockups below are typographic
       art (and one is an invisible layout spacer), so they're aria-hidden
       decoration with the old h1/h2 element styles pinned via .type-* classes —
       multiple/decorative h1s polluted the document outline (06-05 MED-7). -->
  <h1 class="sr-only">20 for 20</h1>
  <ContentWidth class="flex flex-col-reverse md:flex-row">
    <div class="md:w-1/2 flex flex-col">
      <div aria-hidden="true" class="type-20 opacity-0 hidden md:block">20</div>
      <div aria-hidden="true" class="type-for opacity-0 hidden md:block">for</div>
      <p class="md:w-4/5 max-w-lg large-body">
        As we step into our 20th year in business, our team has taken a moment to look back —
        revisiting the clients and projects that have shaped who we are today. From early
        partnerships to defining milestones, these 20 selections represent some of our favorite
        projects. The ones that refined our craft, deepened our client relationships, and shaped our
        approach to design and branding.
      </p>
      <p class=" text-primary md:w-4/5 max-w-lg mt-8 large-body">
        Through it all, one constant has remained: clear stories brought to life through <span
          class="underline-offset-[25%] underline"
        >
          compelling design.
        </span>
      </p>
    </div>
    <div class="lockup md:w-1/2 flex flex-col text-primary items-center">
      <div class="flex flex-col text-primary items-center relative">
        <!-- Decorative typographic lockups (main's MED-7 fix): the only real
             heading is the sr-only h1 above; these are aria-hidden so the video
             block doesn't reintroduce a second/decorative h1 into the outline. -->
        <div aria-hidden="true" class="type-20">20</div>
        <div aria-hidden="true" class="type-for -mt-8">for</div>
        <!-- No transform/opacity on this wrapper: those would form an isolated
             blending group and stop the children's mix-blend-multiply from
             reaching the paper background (white box). The scale lives on each
             child instead, exactly as the original single-iframe markup did. -->
        <div class="relative aspect-square w-full -mt-12">
          <!-- Static fallback: the finished "20" sketch frame. Shown until the
               player confirms playback, and left in place if autoplay is blocked. -->
          <img
            src={twentySketchFallback}
            alt="Hand-drawn sketch of the number 20"
            class="absolute inset-0 h-full w-full scale-110 object-cover mix-blend-multiply transition-opacity duration-700 {videoPlaying ||
            hostedPlaying
              ? 'opacity-0'
              : 'opacity-90'}"
          />
          <!-- The sketch plays self-hosted when a file is set (Video.svelte);
               the Vimeo iframe below is its fallback, with its own heartbeat
               reveal. Both stay out under Reduce Motion. -->
          <Video
            mode="background"
            mp4={twentyVideo.mp4}
            mobileMp4={twentyVideo.mobileMp4}
            vimeoId={TWENTY_VIMEO}
            pauseControl={false}
            bind:playing={hostedPlaying}
            class="absolute inset-0 h-full w-full scale-110 object-cover mix-blend-multiply {hostedPlaying
              ? 'opacity-90!'
              : ''}"
          >
            {#snippet fallback()}
              {#if !prefersReducedMotion}
                <!-- dnt=1 kept from main (fleet privacy rollout); the reveal/gating
                     machinery kept from staging (iPad autoplay + reduced-motion). -->
                <iframe
                  bind:this={vimeoIframe}
                  title="20 for 20 animated sketch"
                  src="https://player.vimeo.com/video/1125997849?background=1&muted=1&loop=1&autoplay=1&dnt=1"
                  class="absolute inset-0 h-full w-full scale-110 mix-blend-multiply transition-opacity duration-700 {videoPlaying
                    ? 'opacity-90'
                    : 'opacity-0'}"
                  frameborder="0"
                  allow="autoplay; fullscreen; picture-in-picture"
                  referrerpolicy="strict-origin-when-cross-origin"
                  allowfullscreen
                ></iframe>
              {/if}
            {/snippet}
          </Video>
        </div>
      </div>
    </div>
  </ContentWidth>
</section>

<section
  class="w-screen relative z-10"
  style="height:{60 * (projectCardArray.length + 1.5)}vh"
  bind:this={cardsSection}
  data-deck
>
  <div class="h-screen w-screen sticky top-0 overflow-hidden z-10">
    <ContentWidth class="flex flex-col md:flex-row py-12 md:py-24">
      <div class="md:w-2/5">
        <p class="w-full max-w-lg large-body">
          We’ll continue to build on this collection throughout the year, leading up to our 20th
          anniversary on October 2, 2026. Thanks for joining us on the journey!
        </p>
        <div
          class="w-2/3 h-1.5 hidden md:block relative overflow-hidden rounded-full mt-8 bg-light"
        >
          <div
            class="progress-bar w-full h-full bg-primary absolute rounded-xl"
            style="transform: translate3d({-100 + 100 * cardStackProgress}%, 0, 0);"
          ></div>
        </div>
      </div>
      <div
        class="w-[125%] md:w-3/5 max-h-[80vh] aspect-square p-6 sm:translate-y-0 translate-x-[-2%] sm:translate-x-[-2%] md:translate-x-0 card-square"
      >
        <div class="h-full w-4/5 relative cards-container">
          <!-- Key by index: `number` is editor-entered and defaults to 0, so two
               blank/duplicate numbers keyed on it throw each_key_duplicate in
               production. The array is server-sorted and static per load. -->
          {#each projectCardArray as card, i (i)}
            <!-- Transform wrapper div -->
            <div
              class="card-transform-wrapper absolute top-0 sm:left-12 w-full h-full"
              style="transform: translate3d({calcCardTranslationInVH(i - 1)}vw, 0, 0) rotate({(((2 *
                (i % 2) -
                1) *
                (i + 1)) /
                projectCardArray.length) *
                6 *
                easeInQuint((100 - calcCardTranslationInVH(i - 1)) / 100)}deg);"
            >
              <!-- Anchor with its own transitions -->
              <a
                href={card.href}
                class="card-item w-full h-full flex flex-col justify-between bg-paper shadow-md hover:shadow-black/35 hover:shadow-lg translate-y-0 active:-translate-y-6 active:shadow-black/25 shadow-black/15 p-[4.5%] transition-all duration-300"
              >
                <div class="w-full aspect-square relative inset-shadow-sm">
                  {#if typeof card.image === "string"}
                    <img
                      src={card.image}
                      alt="stack of catalogs"
                      class="w-full h-full object-cover"
                    />
                  {:else}
                    <PrismicImage
                      field={card.image}
                      class="w-full h-full object-cover"
                      imgixParams={{ auto: ["format", "compress"], fit: "max", w: MAX_IMAGE_W }}
                      widths={[400, 640, 800, 1000]}
                      sizes="(min-width: 768px) 30vw, 100vw"
                      loading="lazy"
                      decoding="async"
                      fallbackAlt=""
                    />
                  {/if}

                  <!-- Decorative card number, not a heading (was one <h1> per card). -->
                  <p
                    aria-hidden="true"
                    class="text-primary mix-blend-multiply absolute top-[6.5%] right-[6.5%] number"
                  >
                    {card.number.toString().padStart(2, "0")}
                  </p>
                  <div
                    class="opacity-0 bg-dark/20 backdrop-blur-lg hover:opacity-100 transition-opacity duration-300 h-full w-full absolute top-0 left-0 flex items-center justify-center"
                  >
                    <p class="text-white text-center p-4">
                      {card.body || "Go to project!"}
                    </p>
                  </div>
                </div>
                <div class="w-full h-full flex flex-col justify-between pt-4 xl:pt-6">
                  <!-- h2 under the page h1 (was h5 — a heading-level skip);
                       .card-title pins the global h5 display type. -->
                  <h2 class="text-black card-title">{card.name}</h2>
                  <div class="flex flex-row lg:flex-col xl:flex-row justify-between flex-wrap">
                    <p class="text-primary uppercase card-label">
                      {card.mediums}
                    </p>
                    <p class="text-primary uppercase card-label">
                      {card.dates}
                    </p>
                  </div>
                </div>
              </a>
            </div>
          {/each}
        </div>
      </div>
      <div class="w-full h-2 md:hidden relative overflow-hidden rounded-full mt-4 bg-mid">
        <div
          class="progress-bar w-full h-full bg-primary absolute rounded-xl"
          style="transform: translate3d({-100 + 100 * cardStackProgress}%, 0, 0);"
        ></div>
      </div>
    </ContentWidth>
  </div>
</section>

<section
  class="w-screen py-48 md:h-[80vh] bg-paper-red flex flex-col items-center justify-center relative"
>
  <ContentWidth class="flex flex-col md:flex-row items-start justify-between">
    <div use:anim>
      <h3 class="text-white md:w-3/5">
        It’s time to arm your brand with a clear story and compelling design
      </h3>
    </div>
    <div use:anim>
      <a href="/contact">
        <DefaultButton
          class="mt-6 text-white border-white border-1 hover:bg-mid/10"
          text="MEET WITH US"
          filled={false}
        />
      </a>
    </div>
  </ContentWidth>
</section>

<style>
  /* Display types for the decorative "20 for" lockups and card numbers — these
     were h1/h2 element rules; the elements are now non-heading divs/p (see the
     markup comments), so the visuals are pinned here instead. */
  .type-20,
  .number {
    font-size: 240px;
    font-style: normal;
    font-weight: 700;
    line-height: 100%;
  }

  /* The visible "20" sizes against its column on a narrow phone: at 240px it
     is about 312px wide, so in a 294px column (a 320px screen) it widened the
     lockup, and the lockup's scaled sketch below made the page 332px wide. 75cqi
     keeps 240px wherever the column is at least 320px wide. */
  .lockup {
    container-type: inline-size;
  }

  .lockup .type-20 {
    font-size: min(240px, 75cqi);
  }

  .type-for {
    font-family: Besley;
    font-size: 55px;
    font-style: normal;
    font-weight: 400;
    line-height: 125%;
  }

  /* Card titles are now h2 (real hierarchy under the page h1); pin the former
     global-h5 display type (30px/200/46px, 22px/32px ≤1024px). font-family must
     be pinned too: the global @layer base h2 rule sets Besley, which would beat
     inheritance — the old h5 inherited the body's pragmatica sans. */
  .card-title {
    font-family: "pragmatica", "helvetica", sans-serif;
    font-size: 30px;
    font-style: normal;
    font-weight: 200;
    line-height: 46px;
  }

  /* Performance optimizations for iOS Safari */
  .cards-container {
    transform: translate3d(0, 0, 0);
  }

  /* Transform wrapper handles position and rotation */
  .card-transform-wrapper {
    will-change: transform;
    transform-origin: center center;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    pointer-events: none; /* Let events pass through to the anchor */
  }

  /* Card item handles its own transitions */
  .card-item {
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    pointer-events: auto; /* Re-enable pointer events on the anchor */
    isolation: isolate;
  }

  .card-square {
    aspect-ratio: 1;
    width: min(110vw, 80vh);
    height: min(110vw, 80vh);
  }

  @media (min-width: 600px) {
    .card-square {
      width: min(100vw, 80vh);
      height: min(100vw, 80vh);
    }
  }

  @media (min-width: 768px) {
    .card-square {
      width: min(50vw, 80vh);
      height: min(50vw, 80vh);
    }
  }

  .progress-bar {
    will-change: transform;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
  }

  @media only screen and (max-width: 1200px) {
    .number {
      font-size: 160px;
    }
  }

  @media only screen and (max-width: 1024px) {
    .number {
      font-size: 80px;
      line-height: 125%;
    }
    p.card-label {
      font-size: 12px;
    }
    .card-title {
      font-size: 22px;
      line-height: 32px;
    }
  }

  @media only screen and (max-width: 768px) {
    .number {
      font-size: 160px;
    }
  }

  @media only screen and (max-width: 540px) {
    .number {
      font-size: 80px;
    }
  }

  .inset-shadow-sm::after {
    content: "";
    position: absolute;
    inset: 0;
    box-shadow: 0 2px 5px 0 rgba(0, 0, 0, 0.15) inset;
    pointer-events: none;
  }
</style>
