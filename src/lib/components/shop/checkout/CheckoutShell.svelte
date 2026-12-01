<script lang="ts">
  import type { Snippet } from "svelte";
  import ShopHeader from "$lib/components/shop/ShopHeader.svelte";
  import { shopCart } from "$lib/shop/cart.svelte";

  /**
   * The frame every checkout page shares (Nicole's Shop 5 to 9): the shop's
   * header bar, a 500px column of order details and the 240px order column
   * beside it, centred; stacked on a phone, order column last, as on the cart
   * page. An empty cart has nothing to check out, so it says so instead.
   */
  interface Props {
    /** Shop 9's column to the left: Return to Shopping. */
    lead?: Snippet;
    children: Snippet;
    summary: Snippet;
  }

  let { lead, children, summary }: Props = $props();

  const lines = $derived(shopCart.cart?.lines ?? []);
</script>

<ShopHeader variant="bar" />

<section
  class="mx-auto flex max-w-[1440px] flex-col gap-10 px-6 pt-6 pb-24 md:px-20 md:pt-8.5 lg:flex-row lg:justify-center lg:gap-5"
  data-checkout-page
>
  {#if lead}
    <div class="flex lg:w-59.5 lg:shrink-0">{@render lead()}</div>
  {/if}
  {#if !shopCart.loaded || (shopCart.busy && !shopCart.cart)}
    <div class="flex w-full flex-col gap-5 lg:w-125">
      <p class="text-[16px] leading-[1.5] font-light text-[#545454]">Loading your order…</p>
    </div>
  {:else if lines.length === 0}
    <div class="flex w-full flex-col items-start gap-4 lg:w-125" data-checkout-empty>
      <h1 class="font-serif text-[30px] leading-[1.25] font-normal text-primary">Order Details</h1>
      <p class="text-[16px] leading-[1.5] font-light text-[#545454]">
        Your cart is empty, so there is nothing to check out.
      </p>
      <a
        href="/shop"
        class="rounded-[4px] border border-primary px-3.75 py-2.5 text-[14px] font-light tracking-wide text-primary transition-all hover:bg-primary hover:text-white"
      >
        Continue shopping
      </a>
    </div>
  {:else}
    <div class="flex w-full min-w-0 flex-col gap-5 lg:w-125 lg:shrink-0">
      {@render children()}
    </div>
    {@render summary()}
  {/if}
</section>
