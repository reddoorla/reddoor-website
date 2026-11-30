<script lang="ts">
  import { X } from "@lucide/svelte";
  import { fade, fly } from "svelte/transition";
  import { trapFocus } from "$lib/actions/trapFocus";
  import { cartActions, shopCart } from "$lib/shop/cart.svelte";
  import type { Product } from "$lib/shop/types";
  import CartLineItem from "./CartLineItem.svelte";
  import CheckoutButton from "./CheckoutButton.svelte";
  import UpsellCard from "./UpsellCard.svelte";

  /**
   * Nicole's "checkout sidebar": a 340px drawer from the right, opened by Add
   * to Cart. Full width on a phone.
   */
  interface Props {
    /** Every product, for "You may also like". */
    products: Product[];
  }

  let { products }: Props = $props();

  const lines = $derived(shopCart.cart?.lines ?? []);
  const count = $derived(shopCart.cart?.totalQuantity ?? 0);
  const upsell = $derived(
    products.find((p) => p.availableForSale && !lines.some((l) => l.productHandle === p.handle)),
  );
  // Follows the cart's saved note, and is edited locally until blur saves it.
  let note = $derived(shopCart.cart?.note ?? "");
</script>

{#if shopCart.drawerOpen}
  <div
    class="fixed inset-0 z-40 bg-black/20"
    transition:fade={{ duration: 200 }}
    onclick={cartActions.closeDrawer}
    aria-hidden="true"
  ></div>
  <div
    class="fixed top-0 right-0 z-50 flex h-dvh w-full flex-col justify-between overflow-y-auto bg-white px-5 py-17.5 shadow-[0_0_24px_rgba(0,0,0,0.08)] sm:w-85"
    role="dialog"
    aria-modal="true"
    aria-labelledby="cart-drawer-title"
    transition:fly={{ x: 340, duration: 300 }}
    use:trapFocus={{ onEscape: cartActions.closeDrawer }}
    data-cart-drawer
  >
    <div class="flex flex-col gap-5">
      <div class="flex items-center justify-between">
        <h2
          id="cart-drawer-title"
          class="font-sans text-[16px] leading-[1.5] font-light tracking-[0.48px] text-[#545454] uppercase"
        >
          Your cart ({count}
          {count === 1 ? "item" : "items"})
        </h2>
        <button
          type="button"
          class="text-[#545454] hover:text-black"
          onclick={cartActions.closeDrawer}
          aria-label="Close cart"
          data-autofocus
        >
          <X class="size-5" strokeWidth={1} />
        </button>
      </div>

      {#if lines.length === 0}
        <p class="text-[16px] leading-[1.5] font-light text-[#545454]">Your cart is empty.</p>
      {:else}
        {#each lines as line (line.id)}
          <CartLineItem {line} />
        {/each}
      {/if}

      {#if shopCart.error}
        <p role="alert" class="text-[11px] leading-[1.5] font-light text-primary">
          {shopCart.error}
        </p>
      {/if}

      {#if upsell}
        <hr class="border-t border-[#545454]/60" />
        <h3
          class="font-sans text-[16px] leading-[1.5] font-light tracking-[0.48px] text-[#545454] uppercase"
        >
          You may also like
        </h3>
        <UpsellCard product={upsell} />
      {/if}
    </div>

    <div class="mt-10 flex flex-col gap-2.5">
      <p class="text-[11px] leading-[1.5] font-light text-[#545454]">
        Taxes and shipping calculated at checkout
      </p>
      {#if lines.length > 0}
        <label for="cart-note" class="text-[11px] leading-[1.5] font-light text-[#545454]">
          Add note to your order:
        </label>
        <textarea
          id="cart-note"
          class="h-15 w-full resize-none border-[0.5px] border-[#545454] p-2 text-[11px] font-light"
          maxlength="1000"
          bind:value={note}
          onblur={() => cartActions.setNote(note)}></textarea>
      {/if}
      <CheckoutButton />
      <a href="/shop/cart" class="text-[11px] leading-[1.5] font-light text-[#545454] underline">
        View cart
      </a>
    </div>
  </div>
{/if}
