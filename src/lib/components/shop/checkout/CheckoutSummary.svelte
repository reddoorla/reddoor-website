<script lang="ts">
  import type { Snippet } from "svelte";
  import CartLineItem from "$lib/components/shop/CartLineItem.svelte";
  import { shopCart } from "$lib/shop/cart.svelte";
  import { formatAmount } from "$lib/shop/money";

  /**
   * The order column on the right of every checkout frame (Shop 5 to 9): the
   * cart's lines, then Subtotal, Shipping, Tax and Total. The lines and the
   * subtotal are the visitor's real cart. Shipping and tax come from a carrier
   * and from Shopify, which are not connected, so those rows and the total
   * say so instead of showing Nicole's sample $5.00, $2.00 and $27.00.
   */
  interface Props {
    /** "Your order (2 items)" in Shop 5 to 7 and 9; "Order details" in Shop 8. */
    heading?: string;
    /** Frame Shop 8's shipping address block, between the lines and the summary. */
    middle?: Snippet;
    /** Shop 8's "Payment  Credit card" in place of the "Summary" heading. */
    paymentLabel?: string;
    /** The button and its small print under the summary. */
    children?: Snippet;
  }

  let { heading, middle, paymentLabel, children }: Props = $props();

  const lines = $derived(shopCart.cart?.lines ?? []);
  const count = $derived(shopCart.cart?.totalQuantity ?? 0);
  const title = $derived(heading ?? `Your order (${count} ${count === 1 ? "item" : "items"})`);
  const notYet = "Not available until the shop opens";
</script>

<aside
  class="flex h-fit w-full flex-col gap-5 rounded-[10px] border-2 border-[#F3F5F1] p-2.5 lg:w-60 lg:shrink-0"
  aria-label="Your order"
  data-order-summary
>
  <div class="flex flex-col gap-2.5">
    <h2
      class="font-sans text-[11px] leading-[1.5] font-light tracking-[0.33px] text-[#545454] uppercase"
    >
      {title}
    </h2>
    {#each lines as line (line.id)}
      <CartLineItem {line} compact showQuantity />
    {/each}
  </div>
  {#if middle}
    <hr class="border-t border-[#545454]/40" />
    {@render middle()}
    <hr class="border-t border-[#545454]/40" />
  {/if}
  <div class="flex flex-col gap-2.5 text-[11px] leading-[1.5] font-light text-[#545454]">
    <div class="flex items-center justify-between gap-2">
      <h3 class="font-sans text-[16px] leading-[1.5] font-light tracking-[0.48px] uppercase">
        {paymentLabel ? "Payment" : "Summary"}
      </h3>
      {#if paymentLabel}
        <span class="tracking-[0.33px] uppercase">{paymentLabel}</span>
      {/if}
    </div>
    <div class="flex justify-between">
      <span>Subtotal</span>
      <span data-subtotal>{shopCart.cart ? formatAmount(shopCart.cart.subtotal) : ""}</span>
    </div>
    <div class="flex justify-between">
      <span>Shipping</span>
      <span data-not-connected>
        <span aria-hidden="true">—</span><span class="sr-only">{notYet}</span>
      </span>
    </div>
    <div class="flex justify-between">
      <span>Tax</span>
      <span data-not-connected>
        <span aria-hidden="true">—</span><span class="sr-only">{notYet}</span>
      </span>
    </div>
    <hr class="border-t border-[#545454]/40" />
    <div class="flex justify-between">
      <span>Total</span>
      <span data-not-connected>
        <span aria-hidden="true">—</span><span class="sr-only">{notYet}</span>
      </span>
    </div>
    <p class="text-[11px] leading-[1.5] font-light" data-rates-note>
      Shipping and tax are worked out once the shop opens.
    </p>
  </div>
  {@render children?.()}
</aside>
