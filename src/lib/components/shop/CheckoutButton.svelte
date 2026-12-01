<script lang="ts">
  import { cartActions, shopCart } from "$lib/shop/cart.svelte";
  import { formatAmount } from "$lib/shop/money";
  import { shopPayUrl } from "$lib/shop/shop-pay";
  import ShopPayButton from "./ShopPayButton.svelte";

  /**
   * "Checkout | $20.00", with "Buy with Shop Pay" beside it. Checkout hands
   * the cart to Shopify's checkout once a store is connected; until then it
   * opens Nicole's checkout pages (frames Shop 5 to 9), where every step that
   * would reach a payment processor, a carrier or Shopify is greyed out. Shop
   * Pay needs a store, so until then it is greyed out here.
   *
   * Nicole's frames have no Shop Pay button; its place to the right of
   * Checkout, wrapping under it where the column is narrow, is ours, for her
   * review.
   */
  const empty = $derived(!shopCart.cart || shopCart.cart.lines.length === 0);
  const soldOutLine = $derived(shopCart.cart?.lines.some((l) => !l.availableForSale) ?? false);
  const closedId = $props.id();
  // Why Shop Pay is greyed out, when it is and Checkout is not: no store yet,
  // or (with a store) a cart a permalink cannot carry. Not said mid-save,
  // when it is greyed out only for a moment.
  const shopPayNote = $derived.by(() => {
    if (empty || soldOutLine) return "";
    if (!shopCart.checkoutOpen)
      return "Shop Pay opens when the shop does. Nothing can be charged yet.";
    if (shopCart.busy || shopPayUrl(shopCart.cart, true)) return "";
    return "Shop Pay isn't available for this cart. Checkout still works.";
  });
</script>

<div class="flex flex-col items-start gap-2.5">
  <div class="flex flex-wrap items-center gap-2.5">
    <button
      type="button"
      class="rounded-[4px] border border-primary px-3.75 py-2.5 text-[14px] leading-[1.63] font-light tracking-wide text-primary transition-all duration-300 hover:bg-primary hover:text-white active:bg-black disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-primary"
      disabled={empty || soldOutLine}
      onclick={() => cartActions.checkout()}
      data-checkout
    >
      Checkout{#if shopCart.cart && !empty}&nbsp;|&nbsp;{formatAmount(shopCart.cart.subtotal)}{/if}
    </button>
    <ShopPayButton describedby={shopPayNote ? closedId : undefined} />
  </div>
  {#if shopPayNote}
    <p
      id={closedId}
      class="text-[11px] leading-[1.5] font-light text-[#545454]"
      data-shop-pay-closed
    >
      {shopPayNote}
    </p>
  {/if}
</div>
