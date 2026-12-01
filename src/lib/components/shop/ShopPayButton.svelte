<script lang="ts">
  import { shopCart } from "$lib/shop/cart.svelte";
  import { shopPayUrl } from "$lib/shop/shop-pay";
  import ShopPayLogo from "./ShopPayLogo.svelte";

  /**
   * "Buy with Shop Pay", beside Checkout (the operator, 12-01). Drawn the way
   * Shopify's own <shop-pay-button> draws itself (shop-js v2): the purple
   * rgb(84 51 235), its darker hover rgb(69 36 219), a 12px radius, 16 by 10px
   * padding, the white wordmark 88px wide, and 50% opacity when disabled. We do
   * not load Shopify's script: with no store connected it would have nothing to
   * open, and with one it would add a third-party script to every shop page
   * for a plain link.
   *
   * With a store connected it is a link to the Shop Pay cart permalink (see
   * shop-pay.ts). Without one it is greyed out and disabled, and says so.
   */
  interface Props {
    /** The id of the line that says why it is greyed out, while it is. */
    describedby?: string;
  }
  let { describedby }: Props = $props();

  const url = $derived(shopPayUrl(shopCart.cart, shopCart.checkoutOpen, shopCart.busy));

  const base =
    "inline-flex h-10.25 shrink-0 items-center justify-center rounded-[12px] bg-[rgb(84_51_235)] px-4 text-white";
</script>

{#if url}
  <a
    href={url}
    class="{base} transition-all hover:bg-[rgb(69_36_219)] focus-visible:ring-2 focus-visible:ring-[rgb(84_51_235)] focus-visible:ring-offset-2 focus-visible:outline-none"
    data-shop-pay
  >
    <span class="sr-only">Buy with Shop Pay</span>
    <ShopPayLogo class="h-auto w-22" />
  </a>
{:else}
  <button
    type="button"
    class="{base} cursor-not-allowed opacity-50"
    disabled
    aria-describedby={describedby}
    data-shop-pay
  >
    <span class="sr-only">Buy with Shop Pay</span>
    <ShopPayLogo class="h-auto w-22" />
  </button>
{/if}
