<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { beforeNavigate } from "$app/navigation";
  import CartDrawer from "$lib/components/shop/CartDrawer.svelte";
  import { cartActions, shopCart } from "$lib/shop/cart.svelte";
  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children?: Snippet } = $props();

  // The cart is the visitor's own, read in the browser: the pages stay
  // cacheable at the CDN and the header count is right after a reload.
  onMount(() => {
    cartActions.load();
  });

  // A link inside the drawer (View cart, a product title) leads to a new page;
  // the drawer does not follow it there. Closed before navigating, because the
  // root layout cross-fades the two pages and both read the same cart state.
  beforeNavigate(() => cartActions.closeDrawer());
</script>

<!-- Inert behind the open drawer, so neither a pointer nor a screen reader's
     virtual cursor reaches the page under it. -->
<div inert={shopCart.drawerOpen}>
  {@render children?.()}
</div>
<CartDrawer products={data.products} />
<!-- One place where every cart change is spoken: "Added Reddoor Playing
     Cards. Cart, 3 items." -->
<p class="sr-only" role="status" aria-live="polite">{shopCart.announcement}</p>
