<script lang="ts">
  import { PrismicPreview } from "@prismicio/svelte/kit";
  import { Menu, X } from "@lucide/svelte";
  import { page } from "$app/state";
  import { repositoryName } from "$lib/prismic-repo";
  import { SITE_URL } from "$lib/site";
  import { rememberSource } from "$lib/attribution";
  import { boundaryClickTarget, crossesCredentialBoundary } from "$lib/url/credentialPaths";

  import "../app.css";

  import { fly, fade } from "svelte/transition";
  import { prefersReducedMotion } from "svelte/motion";
  import { afterNavigate, beforeNavigate, disableScrollHandling } from "$app/navigation";

  import ContentWidth from "$lib/components/ContentWidth/ContentWidth.svelte";
  import DefaultButton from "$lib/components/Buttons/DefaultButton.svelte";

  import { isInHero } from "$lib/stores/isInHero.svelte";
  import SearchTags from "$lib/components/SearchTags.svelte";
  import LandscapeModal from "$lib/components/LandscapeModal.svelte";
  import FunnelConsent from "$lib/components/FunnelConsent.svelte";
  import { trapFocus } from "$lib/actions/trapFocus";
  import { isFunnelPath } from "$lib/consent/metaPixel";

  import rotatingReddoor from "$lib/assets/icons/logos/drawnReddoors.webp";
  import scriptReddoor from "$lib/assets/icons/logos/staticReddoor.png";
  import doorLogo from "$lib/assets/icons/logos/reddoor_logo.png";
  import { onMount, untrack, type Component, type Snippet } from "svelte";

  // Hydration marker for the smoke suite (same pattern as /dev/a11y-fixtures):
  // onMount runs client-side after the initial effect flush, so tests can wait
  // on `html[data-hydrated]` instead of guessing with fixed timeouts. Costs one
  // attribute set; no behavioral effect.
  onMount(() => document.documentElement.setAttribute("data-hydrated", "true"));
  onMount(() => rememberSource(new URL(location.href), document.referrer));

  const SITE_NAV_LINKS = [
    { label: "Portfolio", href: "/portfolio" },
    { label: "About", href: "/about" },
    { label: "20 for 20", href: "/twenty-for-twenty" },
    { label: "Shop", href: "/shop" },
    { label: "Meet With Us", href: "/contact" },
  ];

  // Industry landing pages are conversion pages: the board trims the nav to two
  // links and promotes the CTA to a button, so the only route out is the funnel.
  const INDUSTRY_NAV_LINKS = [
    { label: "Portfolio", href: "/portfolio" },
    { label: "About", href: "/about" },
  ];

  interface Props {
    data: { pathname: string; [key: string]: unknown };
    children?: Snippet;
  }

  let { data, children }: Props = $props();

  let isOverlayVisible = $state(false);
  let scrollY = $state(0);

  const toggleOverlayOn = () => (isOverlayVisible = true);
  const toggleOverlayOff = () => (isOverlayVisible = false);

  const organizationJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Reddoor Creative",
    url: "https://reddoorla.com",
    sameAs: [
      "https://www.linkedin.com/company/reddoor-creative",
      "https://www.instagram.com/reddoorla/",
    ],
    contactPoint: {
      "@type": "ContactPoint",
      telephone: "+1-310-341-3571",
      contactType: "customer service",
      email: "info@reddoorla.com",
      areaServed: "US",
    },
    address: {
      "@type": "PostalAddress",
      streetAddress: "29027 Dapper Dan Dr.",
      addressLocality: "Fair Oaks Ranch",
      addressRegion: "TX",
      postalCode: "78015",
      addressCountry: "US",
    },
  };

  // Set by the [uid] route when it resolved an `industry` document.
  const isIndustryPage = $derived(page.data.docType === "industry");

  const siteChrome = $derived(page.data.siteChrome !== false);
  // The shop pages have Nicole's header, with its cart, in place of these
  // two bars (`shopHeader` below); the footer stays the site's. A page that draws
  // its own header the same way (src/routes/friction-score) says `siteNav: false`.
  const siteNav = $derived(
    siteChrome && page.data.shopChrome !== true && page.data.siteNav !== false,
  );

  // The shop's header sits above <main>, so it is a banner and the skip link
  // passes it (#404). It is outside the pages' cross-fade, so it changes only
  // once the old page has faded out: sooner would push that page about.
  const nextShopHeader = $derived(
    page.data.shopHeader
      ? {
          Header: page.data.shopHeader as Component<{ variant: "overlay" | "bar"; cart: boolean }>,
          variant: (page.data.shopHeaderVariant ?? "bar") as "overlay" | "bar",
          cart: page.data.shopHeaderCart !== false,
        }
      : null,
  );
  let shopHeader = $state.raw(untrack(() => nextShopHeader));
  const shopHeaderLeaving = $derived(shopHeader?.variant !== nextShopHeader?.variant);
  let headerPath = untrack(() => page.url.pathname);
  $effect.pre(() => {
    // The same bar on the next page stays put; only its cart may change. With no
    // new page (a reload of this one's data that failed) nothing will fade out.
    const samePage = page.url.pathname === headerPath;
    headerPath = page.url.pathname;
    if (samePage || nextShopHeader?.variant === untrack(() => shopHeader?.variant)) {
      shopHeader = nextShopHeader;
    }
  });

  const NAV_HEIGHT = 48;
  let heroBottom = $state<number | null>(Number.POSITIVE_INFINITY);
  // The offer page's overlay nav carries the script Reddoor, not the door.
  let heroIsOffer = $state(false);

  const measureHero = () => {
    // The offer hero is an industry page's masthead too, so the same white
    // overlay nav sits over its red band. Only its red part counts
    // (`data-masthead`): measuring the whole slice, card and CTA included,
    // would hold the fixed nav back for a thousand pixels of scroll.
    const heroes = document.querySelectorAll(
      '[data-slice-type="industry_hero"], [data-slice-type="offer_hero"] [data-masthead]',
    );
    const hero = heroes[heroes.length - 1];
    heroIsOffer = !!hero?.closest('[data-slice-type="offer_hero"]');
    heroBottom = hero ? hero.getBoundingClientRect().bottom : null;
  };

  $effect(() => {
    void scrollY;
    void data.pathname;
    measureHero();
  });

  const onIndustryHero = $derived(isIndustryPage && heroBottom !== null && heroBottom > NAV_HEIGHT);

  const showNav = $derived(
    page.status === 404 ||
      page.url.pathname.includes("about") ||
      (isIndustryPage && heroBottom !== null ? !onIndustryHero : scrollY > 300),
  );
  // The MedTech funnel (/medtech, /brand-friction-audit, /schedule, /not-a-fit,
  // and /friction-score, which keeps the site footer through siteFooter)
  // carries no site links at all, top or bottom: Tim's MarkUp 2026-12-14 took
  // Portfolio and About out of the offer page's nav and cut its footer to three
  // lines, and the operator applied both across the funnel. The industry pages'
  // "Get Started" button stayed then; Tim's MarkUp of 2026-12-15 ("remove this
  // button too") took it out, so the funnel's nav is the wordmark alone and the
  // page's own form is the way onward. Other industry pages keep the button.
  const isFunnel = $derived(isFunnelPath(page.url.pathname));
  // The funnel's cookie bar, which its footer's "Cookie settings" brings back.
  let funnelConsent = $state<FunnelConsent>();
  const NAV_LINKS = $derived(isFunnel ? [] : isIndustryPage ? INDUSTRY_NAV_LINKS : SITE_NAV_LINKS);
  const showNavCta = $derived(isIndustryPage && !isFunnel);
  // With no links and no CTA there is nothing for the mobile menu to open.
  const hasMenu = $derived(NAV_LINKS.length > 0 || showNavCta);

  // Every load resolves meta_image to a URL string (Prismic URLs are absolute;
  // imported-asset paths are root-relative). OG/Twitter need an absolute URL.
  // Prerendered pages report `page.url.origin` as the `sveltekit-prerender`
  // placeholder, so a root-relative asset must resolve against the canonical
  // origin (SITE_URL) instead — otherwise the baked-in og:image points at a
  // non-existent host. Real request origins (SSR pages, previews, dev) are used
  // as-is so each host advertises its own image.
  const canonicalOrigin = $derived(
    page.url.origin.includes("sveltekit-prerender") ? SITE_URL : page.url.origin,
  );
  const metaImageUrl = $derived.by(() => {
    const img = page.data.meta_image;
    if (typeof img !== "string" || !img) return undefined;
    if (img.startsWith("http")) return img;
    return new URL(img, canonicalOrigin).href;
  });
  // The "OG text" half of the share card: og:title never depends on an editor
  // having filled meta_title, and the description/url/site_name make the
  // unfurl complete on Slack, LinkedIn and iMessage.
  const ogTitle = $derived(page.data.meta_title || page.data.title || "Reddoor Creative");
  const ogUrl = $derived(new URL(page.url.pathname, canonicalOrigin).href);

  function disableScrollRestoration() {
    if ("scrollRestoration" in history) {
      history.scrollRestoration = "manual";
    }
    // Smooth-scroll CSS turns this into an animation that would fight any
    // hash-target scroll the page sets in its own $effect.
    if (typeof window !== "undefined" && window.location.hash) return;
    // Only these come back already scrolled. On a fresh load, a page that is not
    // at the top was scrolled by the visitor, before this script ran.
    const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    if (entry?.type === "navigate") return;
    window.scrollTo(0, 0);
  }

  $effect(() => {
    disableScrollRestoration();
  });

  // Analytics must never share a document with a URL that is a credential, so
  // crossing between the two is a full page load: links here, `goto` below.
  function loadAcrossBoundary(event: MouseEvent) {
    const href = boundaryClickTarget(event, new URL(window.location.href));
    if (!href) return;
    event.preventDefault();
    window.location.href = href;
  }

  beforeNavigate((nav) => {
    if (nav.willUnload || !nav.from || !nav.to) return;
    if (!crossesCredentialBoundary(nav.from.url, nav.to.url)) return;
    nav.cancel();
    window.location.href = nav.to.url.href;
  });

  // Svelte runs these transitions as JS animations, which the reduced-motion
  // CSS in app.css cannot reach. With no delay and no duration they are skipped.
  const calm = <T extends object>(params: T): T & { delay?: number; duration?: number } =>
    prefersReducedMotion.current ? { ...params, delay: 0, duration: 0 } : params;

  // A client-side navigation starts the new page at the top, once the old one
  // has faded out of sight. The first page of a visit is already there (the
  // effect above), and resetting it would undo a visitor's own early scroll.
  // The hash is the router's, not the address bar's: /twenty-for-twenty writes
  // its own there as it scrolls, and that is not a link the visitor followed.
  afterNavigate(({ type, to }) => {
    disableScrollHandling();
    // Back and Forward leave a page without a click on one of the menu's links.
    isOverlayVisible = false;
    if (to?.url.hash) return;
    const settle = () => {
      // The hash again: an in-page link may have been followed meanwhile.
      if (type !== "enter" && !page.url.hash) scrollTo({ top: 0, behavior: "instant" });
      measureHero();
    };
    if (prefersReducedMotion.current) settle();
    else setTimeout(settle, 600);
  });
</script>

<svelte:window bind:scrollY onresize={measureHero} onclickcapture={loadAcrossBoundary} />

<SearchTags />

<svelte:head>
  <!-- `||`, not `??`: an empty CMS title field arrives as "" and must still fall back. -->
  <title>{page.data.title || "Reddoor"}</title>
  {#if page.data.meta_description}
    <meta name="description" content={page.data.meta_description} />
  {/if}
  <meta property="og:title" content={ogTitle} />
  <meta property="og:site_name" content="Reddoor Creative" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content={ogUrl} />
  {#if page.data.meta_description}
    <meta property="og:description" content={page.data.meta_description} />
  {/if}
  {#if page.data.meta_referrer}
    <meta name="referrer" content={page.data.meta_referrer} />
  {/if}
  {#if metaImageUrl}
    <meta property="og:image" content={metaImageUrl} />
    <meta name="twitter:card" content="summary_large_image" />
  {/if}
  <!-- JSON-LD assembled via concatenation so the Svelte ESLint parser doesn't see a literal </script> tag -->
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html "<" +
    'script type="application/ld+json">' +
    JSON.stringify(organizationJsonLd) +
    "</" +
    "script>"}
</svelte:head>

<!-- Keyboard bypass-block (WCAG 2.4.1): first focusable element on every page,
     visually hidden until focused, jumps focus past the nav to <main>. -->
<a
  href="#main-content"
  class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-primary focus:px-4 focus:py-2 focus:text-white focus:no-underline"
>
  Skip to main content
</a>

{#if isOverlayVisible}
  <div
    class="w-screen h-lvh fixed inset-0 bg-paper z-30 overflow-hidden menu-short:h-dvh menu-short:w-auto menu-short:overflow-y-auto menu-short:scrollbar-designed menu-short:scroll-py-6"
    transition:fly={calm({ y: "-100%" })}
    role="dialog"
    aria-modal="true"
    aria-label="Menu"
    use:trapFocus={{ onEscape: toggleOverlayOff }}
  >
    <div class="flex items-start justify-between px-6 md:px-20 py-2.5">
      <a
        href="/"
        onclick={toggleOverlayOff}
        class="block w-30 md:w-37.75 mix-blend-multiply opacity-85"
        aria-label="Reddoor home"
      >
        <img src={scriptReddoor} alt="Reddoor" class="w-full h-auto block" />
      </a>
      <button
        class="text-black opacity-95 hover:opacity-100 transition mt-3"
        onclick={toggleOverlayOff}
        aria-label="Close menu"
        data-autofocus
      >
        <X class="size-[2em]" strokeWidth={1} />
      </button>
    </div>

    <div
      class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex max-h-[calc(100dvh-192px)] flex-col items-center gap-[32px] overflow-x-hidden overflow-y-auto scrollbar-designed menu-short:static menu-short:translate-none menu-short:max-h-none menu-short:pb-6 px-4 py-[4px] md:gap-[40px] md:[@media(height>820px)]:py-[6px] [@media(660px<height<=820px)]:gap-[32px] [@media(544px<height<=660px)]:gap-[16px] [@media(491px<height<=544px)]:gap-[12px] [@media(height<=491px)]:gap-[0.4615em] [@media(height<=491px)]:text-[clamp(16px,calc((100dvh-204px)/11.173),26px)] opacity-85"
    >
      {#each NAV_LINKS as item (item.href)}
        {@const isActive =
          item.href === "/"
            ? page.url.pathname === "/"
            : page.url.pathname === item.href || page.url.pathname.startsWith(item.href + "/")}
        <a
          href={item.href}
          onclick={toggleOverlayOff}
          class="relative text-primary py-[8px] [@media(height<=491px)]:py-[0.3077em] whitespace-nowrap font-['Besley'] text-[40px] md:text-[60px] [@media(660px<height<=820px)]:text-[40px] [@media(544px<height<=660px)]:text-[32px] [@media(491px<height<=544px)]:text-[26px] [@media(height<=491px)]:text-[1em] leading-tight after:content-[''] after:absolute after:left-0 after:right-0 after:bottom-0 after:h-[1.5px] after:bg-primary after:origin-left after:transition-transform after:duration-300 after:ease-out {isActive
            ? 'after:scale-x-100'
            : 'after:scale-x-0 hover:after:scale-x-100'}"
        >
          {item.label}
        </a>
      {/each}
      {#if showNavCta}
        <!-- A styled anchor rather than <a><DefaultButton/></a>: the component's
             no-href branch renders a <button>, and a button inside a link is a
             nested-interactive a11y failure (and a double tab stop). -->
        <!-- `/contact#inquire` rather than `/contact`: on industry pages the
             InquiryModal intercepts this href and opens instead of navigating.
             It stays a real destination so the CTA still works without JS, and
             this branch is gated on `showNavCta` (industry pages outside the funnel), so no other page's
             nav is affected. -->
        <a
          href="/contact#inquire"
          onclick={toggleOverlayOff}
          class="mt-2 rounded-sm border-1 border-primary bg-primary px-3.75 py-2.5 text-center text-[14px] font-extralight tracking-wider text-white transition-all duration-300 hover:bg-primary-dark"
        >
          Get Started
        </a>
      {/if}
    </div>
  </div>
{/if}
<LandscapeModal />
<!-- Only where the Meta tracker is (FUNNEL_PATHS): taking consent back must be as
     easy as giving it (#333). -->
{#snippet cookieSettings()}
  <button
    type="button"
    class="cursor-pointer self-start text-left text-primary underline"
    onclick={() => funnelConsent?.reopen()}
  >
    Cookie settings
  </button>
{/snippet}

<FunnelConsent bind:this={funnelConsent} />
{#if shopHeader}
  {#key shopHeader.variant}
    <div
      class="relative z-20 transition-opacity duration-500 motion-reduce:transition-none {shopHeaderLeaving
        ? 'opacity-0'
        : ''}"
      in:fade={calm({ delay: 200, duration: 700 })}
    >
      <shopHeader.Header variant={shopHeader.variant} cart={shopHeader.cart} />
    </div>
  {/key}
{/if}

<!-- `<main>` sits OUTSIDE the {#key} on purpose. Keyed, it was torn down and
     rebuilt on every navigation, and because `out:fade` runs 500ms while
     `in:fade` waits 700ms, the outgoing copy overlapped the incoming one — two
     `main` landmarks and two `id="main-content"` in the document for about half
     a second, every time anyone clicked a link. Assistive technology navigates
     by landmark, so that is a real defect and not a cosmetic one; it also meant
     the skip link's target was ambiguous mid-navigation, and that focus moved
     off `main` whenever it was replaced.

     It went unseen because axe reports `landmark-one-main`, `landmark-unique`
     and `duplicate-id` only under its `best-practice` and `deprecated` tags,
     and the a11y specs filter to wcag2a/2aa/21a/21aa. Verified 2026-08-20 by
     counting `main` across a navigation: it reached 2.

     Keying the wrapper instead crossfades exactly the same content with the
     landmark held stable. -->
<main id="main-content" tabindex="-1" class="focus:outline-none">
  {#key data.pathname}
    <!-- `data-page-transition` is the hook the smoke suite waits on. It has to
         live on the element that actually fades: `main` no longer does, and a
         guard polling `main` opacity now returns 1 immediately and waits for
         nothing. -->
    <div
      data-page-transition
      out:fade={calm({ duration: 500 })}
      in:fade={calm({ delay: 700, duration: 700 })}
      onoutroend={() => (shopHeader = nextShopHeader)}
    >
      {#if siteChrome && onIndustryHero && !isInHero.value}
        <div
          class="absolute top-0 z-20 w-screen bg-transparent pt-5 text-white"
          data-door-nav
          transition:fly={calm({ y: -64 })}
        >
          <ContentWidth class="flex flex-row items-start justify-between">
            <a href="/" class="block shrink-0 transition-opacity duration-500 hover:opacity-80">
              {#if heroIsOffer}
                <!-- The footer's script, at the footer's widths, drawn white
                     for the red band (the asset is black ink). Negative margins
                     take back the PNG's padding so the ink starts at the
                     content edge and centres on the nav row. -->
                <img
                  src={scriptReddoor}
                  alt="Reddoor Creative"
                  width="480"
                  height="267"
                  class="-mt-2 -ml-3 block h-auto w-30 max-w-none brightness-0 invert md:-mt-4 md:-ml-4 md:w-37.75"
                />
              {:else}
                <img
                  src={doorLogo}
                  alt="Reddoor Creative"
                  width="63"
                  height="40"
                  class="block h-10 w-auto"
                />
              {/if}
            </a>

            <svelte:element
              this={hasMenu ? "nav" : "div"}
              aria-label={hasMenu ? "Main" : undefined}
              class="flex flex-row items-center"
            >
              <div class="hidden lg:flex flex-row items-center gap-10">
                {#each NAV_LINKS as item (item.href)}
                  <a
                    class="label hover:opacity-80 transition-opacity"
                    href={item.href}
                    onclick={() => (isOverlayVisible = false)}
                  >
                    {item.label}
                  </a>
                {/each}
                {#if showNavCta}
                  <DefaultButton
                    href="/contact#inquire"
                    text="Get Started"
                    filled={false}
                    class="border-white text-white hover:bg-white hover:text-black"
                  />
                {/if}
              </div>

              {#if hasMenu}
                <button
                  class="lg:hidden flex h-10 items-center opacity-80 hover:opacity-100 transition-all"
                  onclick={toggleOverlayOn}
                  aria-label="Open menu"
                >
                  {#if !isOverlayVisible}
                    <Menu class="size-[2em]" strokeWidth={1} />
                  {/if}
                </button>
              {/if}
            </svelte:element>
          </ContentWidth>
        </div>
      {/if}
      {#if siteNav && !showNav && !onIndustryHero && !isInHero.value}
        <div
          class="h-12 w-screen top-0 absolute z-20 bg-transparent {data.pathname.includes(
            'portfolio/',
          ) ||
          data.pathname.includes('about') ||
          isIndustryPage
            ? 'text-white'
            : 'text-black'}"
          transition:fly={calm({ y: -64, delay: 200 })}
        >
          <ContentWidth class="flex flex-row justify-between items-center h-full">
            <a href="/" class="hover:opacity-80 transition-all duration-500 bump label">
              Reddoor Creative
            </a>

            <svelte:element
              this={hasMenu ? "nav" : "div"}
              aria-label={hasMenu ? "Main" : undefined}
              class="flex flex-row"
            >
              <div class="hidden lg:flex flex-row justify-between items-center gap-10">
                {#each NAV_LINKS as item (item.href)}
                  <a
                    class="label hover:opacity-80 transition-opacity"
                    href={item.href}
                    onclick={() => (isOverlayVisible = false)}
                  >
                    {item.label}
                  </a>
                {/each}
                {#if showNavCta}
                  <!-- See the overlay CTA above: opens the InquiryModal on
                     industry pages, falls back to the contact form without JS. -->
                  <DefaultButton
                    href="/contact#inquire"
                    text="Get Started"
                    filled={false}
                    class="border-white text-white hover:bg-white hover:text-black"
                  />
                {/if}
              </div>

              {#if hasMenu}
                <button
                  class="lg:hidden ml-6 opacity-60 hover:opacity-100 transition-all"
                  onclick={toggleOverlayOn}
                  aria-label="Open menu"
                >
                  {#if !isOverlayVisible}
                    <Menu class="size-[2em]" strokeWidth={1} />
                  {/if}
                </button>
              {/if}
            </svelte:element>
          </ContentWidth>
        </div>
      {/if}
      <!-- nav #2 -->
      {#if siteNav && showNav && !isInHero.value}
        <div
          class="h-12 w-screen top-0 fixed z-20 bg-white/80"
          transition:fly={calm({ y: -64, delay: 500 })}
        >
          <ContentWidth class="flex flex-row justify-between items-center h-full">
            <a href="/" class="hover:opacity-80 transition-all duration-500 bump label">
              Reddoor Creative
            </a>

            <svelte:element
              this={hasMenu ? "nav" : "div"}
              aria-label={hasMenu ? "Main" : undefined}
              class="flex flex-row"
            >
              <div class="hidden lg:flex flex-row justify-between items-center gap-10">
                {#each NAV_LINKS as item, i (item.href)}
                  <!-- The site nav highlights its final link ("Meet With Us") as the CTA.
                     Industry pages carry a real CTA button instead, so nothing is
                     highlighted there — otherwise "About" would inherit the red. -->
                  {#if showNavCta || i < NAV_LINKS.length - 1}
                    <a class="label" href={item.href} onclick={() => (isOverlayVisible = false)}>
                      {item.label}
                    </a>
                  {:else}
                    <a
                      class="text-primary label"
                      href={item.href}
                      onclick={() => (isOverlayVisible = false)}
                    >
                      {item.label}
                    </a>
                  {/if}
                {/each}
                {#if showNavCta}
                  <!-- See the overlay CTA above: opens the InquiryModal on
                     industry pages, falls back to the contact form without JS. -->
                  <DefaultButton href="/contact#inquire" text="Get Started" filled={false} red />
                {/if}
              </div>

              {#if hasMenu}
                <button
                  class="lg:hidden ml-6 opacity-60 hover:opacity-100 transition-all"
                  onclick={toggleOverlayOn}
                  aria-label="Open menu"
                >
                  {#if !isOverlayVisible}
                    <Menu class="size-[2em]" strokeWidth={2} />
                  {/if}
                </button>
              {/if}
            </svelte:element>
          </ContentWidth>
        </div>
      {/if}

      {@render children?.()}

      {#if siteChrome}
        <footer class="relative bg-paper">
          <div class="w-full h-full absolute top-0 left-0 bg-paper"></div>

          <!-- A funnel page may keep the site footer: /friction-score does
               (siteFooter: true; the operator, 2026-12-10 and 2026-12-17). -->
          {#if isFunnel && page.data.siteFooter !== true}
            <!-- Tim's three lines (MarkUp 2026-12-14), in his order. -->
            <ContentWidth class="pt-16 pb-4 flex flex-row justify-end items-end z-20 relative">
              <div
                class="flex flex-col tracking-wide label gap-4 w-full md:w-1/3 lg:w-1/5"
                data-funnel-footer
              >
                <div>Reddoor Creative</div>
                <div>Saving MedTech brands from being overlooked by buyers for 20+ years.</div>
                <div>© {new Date().getFullYear()}, Reddoor Creative LLC</div>
                {@render cookieSettings()}
              </div>
            </ContentWidth>
          {:else}
            <ContentWidth class="pb-4 flex flex-row justify-end items-end z-20 relative">
              <div class="flex flex-col tracking-wide label gap-8 w-full md:w-1/3 lg:w-1/5">
                <div class="flex flex-col gap-1">
                  <a href="/" class="translate-x-[-8%] w-3/5 md:w-full">
                    <img
                      src={rotatingReddoor}
                      alt="reddoor drawn in multiple styles"
                      loading="lazy"
                      decoding="async"
                    />
                  </a>
                  <a href="/portfolio" class="text-primary underline">Portfolio</a>
                  <a href="/about" class="text-primary underline">About</a>
                  <a href="/shop" class="text-primary underline">Shop</a>
                  <a href="/contact" class="text-primary underline">Meet with Us</a>
                  <a
                    href="https://www.linkedin.com/company/reddoor-creative"
                    class="text-primary underline"
                  >
                    LinkedIn
                  </a>
                  <a href="https://www.instagram.com/reddoorla/" class="text-primary underline">
                    Instagram
                  </a>
                </div>
                <div class="flex flex-col">
                  <div>CONTACT</div>
                  <a href="tel:3103413571" class="text-primary underline">+1 310-341-3571</a>
                  <a href="mailto:info@reddoorla.com" class="text-primary underline">
                    info@reddoorla.com
                  </a>
                </div>
                <div class="flex flex-col">
                  <div>HQ MAILING ADDRESS</div>
                  <div>29027 Dapper Dan Dr.</div>
                  <div>Fair Oaks Ranch, TX 78015</div>
                </div>
                {#if isFunnel}{@render cookieSettings()}{/if}
                <!-- Wraps between words: as one nowrap line (about 335px) it was
                   wider than its column at every width, and every page scrolled
                   sideways (348px at 320, 1130px at 1024). The years stay together. -->
                <div class="label">
                  © Reddoor Creative <span class="text-nowrap">
                    2006-{new Date().getFullYear()},
                  </span> All Rights Reserved
                </div>
              </div>
            </ContentWidth>
          {/if}
        </footer>
      {/if}
    </div>
  {/key}
</main>

{#if data.isPreviewSession}
  <PrismicPreview {repositoryName} />
{/if}
