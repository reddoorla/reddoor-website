<script lang="ts">
  import type { Snippet } from "svelte";
  import { afterNavigate, beforeNavigate } from "$app/navigation";
  import CartDrawer from "$lib/components/shop/CartDrawer.svelte";
  import { cartActions, shopCart } from "$lib/shop/cart.svelte";
  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children?: Snippet } = $props();

  // The cart is the visitor's own, read in the browser: the pages stay
  // cacheable at the CDN and the header count is right after a reload.
  // Runs on the first page and after each navigation: a read that failed is
  // tried again, and one that succeeded is not repeated (review round 8).
  afterNavigate(() => {
    cartActions.load();
  });

  // A link inside the drawer (View cart, a product title) leads to a new page;
  // the drawer does not follow it there. Closed before navigating, because the
  // root layout cross-fades the two pages and both read the same cart state.
  // A cart message belongs to the page it was shown on.
  beforeNavigate(({ type }) => {
    // Focus goes to the page taking over, not back to the opener (#408).
    cartActions.closeDrawer({ leaving: true });
    if (type !== "leave") cartActions.leavePage();
  });
</script>

<!-- Inert behind the open drawer, so neither a pointer nor a screen reader's
     virtual cursor reaches the page under it. -->
<div inert={shopCart.drawerOpen}>
  <!-- The cart lives in the browser, so without JavaScript nothing can be
       added and the cart page cannot load: say so, rather than fail quietly.
       Pinned to the bottom, because the shop page's header overlays the top. -->
  <noscript>
    <!-- Only with scripts off: the notice would cover the page's last line. -->
    <style>
      footer {
        padding-bottom: 6rem;
      }
    </style>
    <p
      class="fixed inset-x-0 bottom-0 z-30 bg-[#F3F5F1] px-6 py-3 text-center text-[14px] leading-[1.5] font-light text-[#545454]"
    >
      The shop needs JavaScript to add items and show your cart. Please turn it on to shop.
    </p>
  </noscript>
  {@render children?.()}
</div>
<CartDrawer products={data.products} />
<!-- One place where every cart change is spoken: "Added Reddoor Playing
     Cards. Cart, 3 items." -->
<p class="sr-only" role="status" aria-live="polite">{shopCart.announcement}</p>
