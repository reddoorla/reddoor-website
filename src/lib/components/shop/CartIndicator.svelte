<script lang="ts">
  import { ShoppingBag } from "@lucide/svelte";
  import { shopCart } from "$lib/shop/cart.svelte";
  import { itemCount } from "$lib/shop/cart-client";

  /**
   * The header's cart: a thin-line bag and the number of items, linking to the
   * cart page. Not in Nicole's frames; drawn in the kit's Lucide line style and
   * shown on /shop pages only (the operator, 11-30: decision 2A).
   */
  interface Props {
    tone?: "dark" | "light";
  }

  let { tone = "dark" }: Props = $props();
  const count = $derived(itemCount(shopCart.cart));
</script>

<a
  href="/shop/cart"
  class="relative flex items-center gap-1 transition-opacity hover:opacity-70 {tone === 'light'
    ? 'text-white'
    : 'text-black'}"
  aria-label={`Cart, ${count} ${count === 1 ? "item" : "items"}`}
  data-cart-indicator
>
  <ShoppingBag class="size-5.5" strokeWidth={1} aria-hidden="true" />
  <span class="min-w-3 text-[14px] leading-none font-light" aria-hidden="true" data-cart-count>
    {count}
  </span>
</a>
