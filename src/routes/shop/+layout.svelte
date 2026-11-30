<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import CartDrawer from "$lib/components/shop/CartDrawer.svelte";
  import { cartActions } from "$lib/shop/cart.svelte";
  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children?: Snippet } = $props();

  // The cart is the visitor's own, read in the browser: the pages stay
  // cacheable at the CDN and the header count is right after a reload.
  onMount(() => {
    cartActions.load();
  });
</script>

{@render children?.()}
<CartDrawer products={data.products} />
