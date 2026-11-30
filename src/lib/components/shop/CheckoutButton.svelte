<script lang="ts">
  import { cartActions, shopCart } from "$lib/shop/cart.svelte";
  import { formatAmount } from "$lib/shop/money";

  /**
   * "Checkout | $20.00": hands the cart to Shopify's checkout. With no store
   * connected it stays put and says the shop is not open yet; it never goes
   * to a stand-in checkout.
   */
  const empty = $derived(!shopCart.cart || shopCart.cart.lines.length === 0);
  const soldOutLine = $derived(shopCart.cart?.lines.some((l) => !l.availableForSale) ?? false);
</script>

<div class="flex flex-col items-start gap-2.5">
  <button
    type="button"
    class="rounded-[4px] border border-primary px-3.75 py-2.5 text-[14px] leading-[1.63] font-light tracking-wide text-primary transition-all duration-300 hover:bg-primary hover:text-white active:bg-black disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-primary aria-disabled:opacity-60"
    disabled={empty || soldOutLine}
    aria-disabled={shopCart.busy}
    onclick={() => !shopCart.busy && cartActions.checkout()}
    data-checkout
  >
    Checkout{#if shopCart.cart && !empty}&nbsp;|&nbsp;{formatAmount(shopCart.cart.subtotal)}{/if}
  </button>
  <p role="status" class="text-[11px] leading-[1.5] font-light text-[#545454]" data-not-open>
    {#if shopCart.notOpen}
      The shop isn't open yet, so checkout is closed for now. Nothing has been charged.
    {/if}
  </p>
</div>
