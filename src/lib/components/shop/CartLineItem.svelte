<script lang="ts">
  import QuantityStepper from "./QuantityStepper.svelte";
  import { cartActions } from "$lib/shop/cart.svelte";
  import { formatMoney } from "$lib/shop/money";
  import type { CartLine } from "$lib/shop/types";

  /** One cart line, as in the drawer and on the cart page (frames "checkout sidebar" and Shop 4). */
  interface Props {
    line: CartLine;
    /** The summary card's read-only copy: no stepper, no Remove. */
    compact?: boolean;
    /** "Qty 2" under the price, as the checkout frames' summary has it. */
    showQuantity?: boolean;
  }

  let { line, compact = false, showQuantity = false }: Props = $props();
</script>

<div class="flex items-start gap-4.75" data-cart-line={line.productHandle}>
  <div class="relative size-17.5 shrink-0 overflow-hidden bg-[#F3F5F1]">
    {#if line.image}
      <img
        src={line.image.url}
        alt=""
        width={line.image.width}
        height={line.image.height}
        class="absolute inset-0 size-full object-cover"
        loading="lazy"
        decoding="async"
      />
    {/if}
  </div>
  <div class="flex min-w-0 flex-col gap-2.5">
    <a
      href={`/shop/${line.productHandle}`}
      class="font-serif text-[18px] leading-[1.25] text-primary hover:underline"
    >
      {line.productTitle}
    </a>
    <span class="text-[11px] leading-[1.5] font-light text-[#545454]">
      {formatMoney(line.price)}
      {#if showQuantity}<br /><span data-line-quantity>Qty {line.quantity}</span>{/if}
    </span>
    {#if !line.availableForSale}
      <span class="text-[11px] leading-[1.5] font-light text-primary" data-line-sold-out>
        This has sold out. Remove it to check out.
      </span>
    {/if}
    {#if !compact}
      <div class="flex items-center gap-5">
        <QuantityStepper
          value={line.quantity}
          label={`Quantity of ${line.productTitle}`}
          disabled={!line.availableForSale}
          live={false}
          onchange={(q) => cartActions.step(line.id, q > line.quantity ? 1 : -1, line.productTitle)}
        />
        <!-- Nicole's #BBBDBF is 1.9:1 on white, under WCAG AA; muted is the
             site's nearest grey that passes (5.0:1). -->
        <button
          type="button"
          class="text-[11px] leading-[1.5] font-light text-muted hover:text-primary"
          onclick={async (e) => {
            // The line is about to unmount; focus goes to its list's heading.
            const button = e.currentTarget;
            const heading = button
              .closest("[data-cart-scope]")
              ?.querySelector<HTMLElement>("[data-cart-heading]");
            const removed = await cartActions.remove(line.id, line.productTitle);
            // Only if focus is still where it was: a Remove that waited behind
            // other saves must not pull focus from wherever the visitor went.
            const stayed =
              document.activeElement === button || document.activeElement === document.body;
            if (removed && stayed) heading?.focus();
          }}
          aria-label={`Remove ${line.productTitle}`}
        >
          Remove
        </button>
      </div>
    {/if}
  </div>
</div>
