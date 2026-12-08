<script lang="ts">
  import { cartActions, shopCart } from "$lib/shop/cart.svelte";
  import { formatAmount } from "$lib/shop/money";

  /**
   * "Checkout | $20.00". Checkout opens our checkout pages (Nicole's frames
   * Shop 5 to 9): live once Stripe is connected, with Stripe's payment fields
   * (cards, Link, Apple Pay, Google Pay) on the payment step, and greyed out
   * until then. Shop Pay stood beside it while the shop was to be Shopify's
   * (#414); it came out with the move to Stripe (P1-139), because Shop Pay
   * works only with Shopify's checkout.
   */
  const empty = $derived(!shopCart.cart || shopCart.cart.lines.length === 0);
  const soldOutLine = $derived(shopCart.cart?.lines.some((l) => !l.availableForSale) ?? false);
</script>

<div class="flex flex-col items-start gap-2.5">
  <button
    type="button"
    class="rounded-[4px] border border-primary px-3.75 py-2.5 text-[14px] leading-[1.63] font-light tracking-wide text-primary transition-all duration-300 hover:bg-primary hover:text-white active:bg-black disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-primary"
    disabled={empty || soldOutLine}
    onclick={() => cartActions.checkout()}
    data-checkout
  >
    Checkout{#if shopCart.cart && !empty}&nbsp;|&nbsp;{formatAmount(shopCart.cart.subtotal)}{/if}
  </button>
</div>
