<script lang="ts">
  import scriptReddoor from "$lib/assets/icons/logos/staticReddoor.png";
  import { shopCart } from "$lib/shop/cart.svelte";
  import CartIndicator from "./CartIndicator.svelte";

  /**
   * Nicole's header for the shop pages (the operator, 11-30: decision 4B).
   * `overlay` is the shop page's: white "Reddoor Creative" over the masthead
   * (frame Shop 1). `bar` is the product and cart pages': the script Reddoor
   * and three black links (frames Shop 2 and Shop 4). Both carry the cart,
   * unless `cart` is false.
   * On a phone the links drop to a second row under the logo and the cart.
   */
  interface Props {
    variant: "overlay" | "bar";
    /**
     * False on a thank-you page that couldn't confirm the order: the buyer
     * may have paid, so the header doesn't lead back to the same cart
     * (reddoorla/reddoor-website#431).
     */
    cart?: boolean;
  }

  // Drawn by the root layout, outside the shop layout's own `inert`, so it goes
  // inert behind the open drawer here.
  let { variant, cart = true }: Props = $props();

  const LINKS = $derived([
    { label: "Portfolio", href: "/portfolio" },
    { label: "About", href: "/about" },
    { label: variant === "overlay" ? "Meet With Us" : "Meet with Us", href: "/contact" },
  ]);
</script>

{#if variant === "overlay"}
  <header
    class="absolute top-0 right-0 left-0 z-20 text-white"
    data-shop-header="overlay"
    inert={shopCart.drawerOpen}
  >
    <div
      class="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-y-2 px-6 py-3.75 md:px-25 md:pt-8.5"
    >
      <a href="/" class="text-[17px] leading-[1.75] font-light hover:opacity-80">
        Reddoor Creative
      </a>
      <nav aria-label="Main" class="flex items-center gap-5 md:gap-9.25">
        {#each LINKS as link (link.href)}
          <a
            href={link.href}
            class="hidden text-[17px] leading-[1.75] font-light hover:opacity-80 md:inline"
          >
            {link.label}
          </a>
        {/each}
        {#if cart}<CartIndicator tone="light" />{/if}
      </nav>
      <nav aria-label="Main, small screens" class="flex w-full gap-5 md:hidden">
        {#each LINKS as link (link.href)}
          <a href={link.href} class="text-[15px] leading-[1.5] font-light">{link.label}</a>
        {/each}
      </nav>
    </div>
  </header>
{:else}
  <header class="relative z-20 bg-white" data-shop-header="bar" inert={shopCart.drawerOpen}>
    <div
      class="mx-auto flex max-w-[1440px] flex-wrap items-start justify-between gap-y-1 px-4 pt-2.5 md:h-21.5 md:pr-18.5 md:pl-13.5"
    >
      <a href="/" class="block w-28 mix-blend-multiply md:w-37.75" aria-label="Reddoor home">
        <img
          src={scriptReddoor}
          alt="Reddoor"
          width="480"
          height="267"
          class="block h-auto w-full"
        />
      </a>
      <!-- With no cart, the phone has nothing in this nav: it stays out of
           the way rather than an empty landmark (review round 1). -->
      <nav
        aria-label="Main"
        class="{cart ? 'flex' : 'hidden md:flex'} items-center gap-6.5 md:pt-5.75"
      >
        {#each LINKS as link (link.href)}
          <a
            href={link.href}
            class="hidden text-[16px] leading-[1.5] font-light tracking-[0.48px] text-black hover:opacity-70 md:inline"
          >
            {link.label}
          </a>
        {/each}
        {#if cart}<span class="pt-4 md:pt-0"><CartIndicator /></span>{/if}
      </nav>
      <nav aria-label="Main, small screens" class="flex w-full gap-5 pb-2 md:hidden">
        {#each LINKS as link (link.href)}
          <a href={link.href} class="text-[15px] leading-[1.5] font-light text-black">
            {link.label}
          </a>
        {/each}
      </nav>
    </div>
  </header>
{/if}
