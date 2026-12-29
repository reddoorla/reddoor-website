<script lang="ts">
  import arrow from "$lib/assets/icons/shop/arrow-circle-gallery.svg";
  import ProductTile from "$lib/components/shop/ProductTile.svelte";
  import QuantityStepper from "$lib/components/shop/QuantityStepper.svelte";
  import ShopHeader from "$lib/components/shop/ShopHeader.svelte";
  import { cartActions, shopCart } from "$lib/shop/cart.svelte";
  import { formatMoney } from "$lib/shop/money";
  import type { PageData } from "./$types";

  // Nicole's frame Shop 2. The left column holds the title, description,
  // price, stepper and Add to Cart; the photo runs 1018 by 573 beside it.
  let { data }: { data: PageData } = $props();

  const product = $derived(data.product);
  const variant = $derived(product.variants.find((v) => v.availableForSale) ?? product.variants[0]);
  const soldOut = $derived(!product.availableForSale || !variant?.availableForSale);

  let quantity = $state(1);
  let index = $state(0);
  $effect(() => {
    void product.handle;
    quantity = 1;
    index = 0;
  });
  // The index resets after the new product renders, so fall back to its first
  // photo for that one render rather than draw the grey box.
  const image = $derived(product.images[index] ?? product.images[0]);
  const step = (by: number) =>
    (index = (index + by + product.images.length) % product.images.length);
</script>

<ShopHeader variant="bar" />

<!-- The page's order is the order a phone shows it in: the back link and
     title, the photo, then the description and the buttons, so Tab follows
     the screen (#412; it used to reach the photo's arrows last). At lg a grid
     puts the text in a 260px column beside the photo, as in Nicole's frame;
     there Tab goes the back link, the photo's arrows, then the buttons, on
     purpose. -->
<section
  class="mx-auto flex max-w-[1440px] flex-col gap-6 px-6 pt-6 md:px-20 md:pt-8.5 lg:grid lg:grid-cols-[260px_minmax(0,1018px)] lg:grid-rows-[auto_1fr] lg:gap-0"
>
  <div class="flex flex-col gap-4 lg:col-start-1 lg:row-start-1 lg:pr-6">
    <!-- Not in Nicole's frame: the header's logo goes home, so this is the
         way back to the shop (P1-135 follow-up). The kit's small grey link
         (cf. "View cart" in the drawer), at 14px beside the title. -->
    <a
      href="/shop"
      class="self-start text-[14px] leading-[1.5] font-light text-[#545454] hover:underline focus-visible:underline"
    >
      <span aria-hidden="true">←</span> Back to shop
    </a>
    <h1 class="font-serif text-[30px] leading-[1.25] font-normal text-primary lg:w-53.5">
      {product.title}
    </h1>
  </div>

  <div
    class="relative aspect-[1018/573] w-full overflow-hidden bg-[#d9d9d9] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start"
  >
    {#if image}
      <img
        src={image.url}
        alt={image.altText}
        width={image.width}
        height={image.height}
        class="absolute inset-0 size-full object-cover"
        decoding="async"
      />
    {/if}
    {#if product.images.length > 1}
      <!-- A soft dark shadow keeps the white arrows readable over a pale
           photo. Measured as the white stroke against the 1-3px ring of pixels
           around it, over the hanging shirt's pale wall: 1.8:1 without it,
           3.7:1 (median) with it (WCAG 1.4.11 asks 3:1). -->
      <div
        class="absolute bottom-5.5 left-6.25 flex items-center gap-3.5 [filter:drop-shadow(0_0_1px_rgba(0,0,0,0.9))_drop-shadow(0_0_3px_rgba(0,0,0,0.7))]"
      >
        <button type="button" onclick={() => step(-1)} aria-label="Previous photo">
          <img src={arrow} alt="" width="25" height="25" class="size-6.25 -scale-y-100 rotate-90" />
        </button>
        <button type="button" onclick={() => step(1)} aria-label="Next photo">
          <img src={arrow} alt="" width="25" height="25" class="size-6.25 rotate-90" />
        </button>
      </div>
    {/if}
  </div>

  <!-- The title's gap to what follows is the frame's: 16px to a description,
       30px straight to the price. -->
  <div
    class={[
      "flex flex-col gap-7.5 lg:col-start-1 lg:row-start-2 lg:pr-6",
      product.description ? "lg:pt-4" : "lg:pt-7.5",
    ]}
  >
    {#if product.description}
      <p class="text-[16px] leading-[1.5] font-extralight text-black lg:w-58.75">
        {product.description}
      </p>
    {/if}
    <div class="flex flex-col items-start gap-5">
      <span
        class="text-[16px] leading-[1.5] font-light tracking-[0.48px] text-[#545454]"
        data-product-price
      >
        {soldOut ? "SOLD OUT" : formatMoney(variant.price)}
      </span>
      {#if !soldOut}
        <QuantityStepper value={quantity} label="Quantity" onchange={(q) => (quantity = q)} />
      {/if}
      <button
        type="button"
        class="rounded-[4px] border border-primary px-3.75 py-2.5 text-[14px] leading-[1.63] font-light tracking-wide text-primary transition-all duration-300 hover:bg-primary hover:text-white active:bg-black disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-primary"
        disabled={soldOut}
        onclick={() => cartActions.add(variant.id, quantity, product.title)}
        data-add-to-cart
      >
        {soldOut ? "Sold Out" : shopCart.adding === variant.id ? "Adding…" : "Add to Cart"}
      </button>
      {#if shopCart.error && !shopCart.drawerOpen}
        <p role="alert" class="text-[11px] leading-[1.5] font-light text-primary">
          {shopCart.error}
        </p>
      {/if}
      {#if shopCart.notice && !shopCart.drawerOpen}
        <p data-cart-notice class="text-[11px] leading-[1.5] font-light text-primary">
          {shopCart.notice}
        </p>
      {/if}
    </div>
  </div>
</section>

{#if data.related.length}
  <section
    class="mx-auto flex max-w-[1440px] flex-col gap-6 px-6 py-16 md:px-20 md:py-24 lg:flex-row lg:gap-0"
    aria-labelledby="related-heading"
  >
    <h2
      id="related-heading"
      class="font-sans text-[16px] leading-[1.5] font-light tracking-[0.48px] text-[#545454] uppercase lg:w-65 lg:shrink-0 lg:pr-12"
    >
      You might also be interested in…
    </h2>
    <ul class="grid flex-1 grid-cols-1 gap-6 md:grid-cols-2">
      {#each data.related as p (p.handle)}
        <li><ProductTile product={p} /></li>
      {/each}
    </ul>
  </section>
{/if}
