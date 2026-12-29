<script lang="ts">
  import CartLineItem from "$lib/components/shop/CartLineItem.svelte";
  import CheckoutButton from "$lib/components/shop/CheckoutButton.svelte";
  import ShopHeader from "$lib/components/shop/ShopHeader.svelte";
  import UpsellCard from "$lib/components/shop/UpsellCard.svelte";
  import { shopCart } from "$lib/shop/cart.svelte";
  import { formatAmount } from "$lib/shop/money";
  import type { PageData } from "./$types";

  // Nicole's frame Shop 4, "Order Summary". The summary card shows the
  // subtotal and her drawer's line, "Taxes and shipping calculated at
  // checkout", where the frame had Shipping, Tax and Total: Shopify works
  // those out inside its checkout (the operator, 11-30: decision 1A).
  let { data }: { data: PageData } = $props();

  const lines = $derived(shopCart.cart?.lines ?? []);
  const count = $derived(shopCart.cart?.totalQuantity ?? 0);
  // No count until the cart has loaded, the same condition as "Loading" (#410).
  const loading = $derived(!shopCart.loaded || (shopCart.busy && !shopCart.cart));
  const countLabel = $derived(loading ? "" : `(${count} ${count === 1 ? "item" : "items"})`);
  const upsells = $derived(
    data.products
      .filter((p) => p.availableForSale && !lines.some((l) => l.productHandle === p.handle))
      .slice(0, 2),
  );
</script>

<ShopHeader variant="bar" />

<section
  class="mx-auto flex max-w-[1440px] flex-col gap-10 px-6 pt-6 pb-24 md:px-20 md:pt-8.5 lg:flex-row lg:justify-center lg:gap-5"
>
  <div class="flex w-full flex-col gap-5 lg:w-124.75" data-cart-scope>
    <h1 class="font-serif text-[30px] leading-[1.25] font-normal text-primary">Order Summary</h1>
    <h2
      class="font-sans text-[16px] leading-[1.5] font-light tracking-[0.48px] text-[#545454] uppercase"
      tabindex="-1"
      data-cart-heading
    >
      Your cart {countLabel}
    </h2>

    {#if !shopCart.loaded || (shopCart.busy && !shopCart.cart)}
      <p class="text-[16px] leading-[1.5] font-light text-[#545454]">Loading your cart…</p>
    {:else if lines.length === 0}
      <div class="flex flex-col items-start gap-4" data-cart-empty>
        <p class="text-[16px] leading-[1.5] font-light text-[#545454]">Your cart is empty.</p>
        <a
          href="/shop"
          class="rounded-[4px] border border-primary px-3.75 py-2.5 text-[14px] font-light tracking-wide text-primary transition-all hover:bg-primary hover:text-white"
        >
          Continue shopping
        </a>
      </div>
    {:else}
      {#each lines as line (line.id)}
        <CartLineItem {line} />
      {/each}
    {/if}

    {#if shopCart.error}
      <p role="alert" class="text-[11px] leading-[1.5] font-light text-primary">{shopCart.error}</p>
    {/if}
    {#if shopCart.notice}
      <p data-cart-notice class="text-[11px] leading-[1.5] font-light text-primary">
        {shopCart.notice}
      </p>
    {/if}

    {#if upsells.length}
      <hr class="border-t border-[#545454]/60" />
      <h2
        class="font-sans text-[16px] leading-[1.5] font-light tracking-[0.48px] text-[#545454] uppercase"
      >
        You may also like
      </h2>
      <div class="flex flex-col gap-5 sm:flex-row">
        {#each upsells as product (product.handle)}
          <UpsellCard {product} />
        {/each}
      </div>
    {/if}
  </div>

  {#if lines.length > 0}
    <aside
      class="flex h-fit w-full flex-col gap-5 rounded-[10px] border-2 border-[#F3F5F1] p-2.5 lg:w-60"
      aria-label="Your order"
      data-order-summary
    >
      <h2
        class="font-sans text-[11px] leading-[1.5] font-light tracking-[0.33px] text-[#545454] uppercase"
      >
        Your order {countLabel}
      </h2>
      {#each lines as line (line.id)}
        <CartLineItem {line} compact />
      {/each}
      <div class="flex flex-col gap-2.5">
        <h3
          class="font-sans text-[16px] leading-[1.5] font-light tracking-[0.48px] text-[#545454] uppercase"
        >
          Summary
        </h3>
        <div class="flex justify-between text-[11px] leading-[1.5] font-light text-[#545454]">
          <span>Subtotal</span>
          <span data-subtotal>{shopCart.cart ? formatAmount(shopCart.cart.subtotal) : ""}</span>
        </div>
        <hr class="border-t border-[#545454]/40" />
        <p class="text-[11px] leading-[1.5] font-light text-[#545454]">
          Taxes and shipping calculated at checkout
        </p>
      </div>
      <CheckoutButton />
    </aside>
  {/if}
</section>
