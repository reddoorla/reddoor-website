<script lang="ts">
  import { cartActions, shopCart } from "$lib/shop/cart.svelte";
  import { formatMoney } from "$lib/shop/money";
  import type { Product } from "$lib/shop/types";

  /** "You may also like": a bordered card with a 50px photo and a small Add to Cart. */
  interface Props {
    product: Product;
  }

  let { product }: Props = $props();
  const image = $derived(product.images[0]);
  const variant = $derived(product.variants.find((v) => v.availableForSale));
</script>

<div class="flex flex-1 items-start gap-5 rounded-[5px] border-[1.5px] border-[#F3F5F1] p-2.5">
  <div class="relative size-12.5 shrink-0 overflow-hidden bg-[#F3F5F1]">
    {#if image}
      <img
        src={image.url}
        alt=""
        width={image.width}
        height={image.height}
        class="absolute inset-0 size-full object-cover"
        loading="lazy"
        decoding="async"
      />
    {/if}
  </div>
  <div class="flex flex-col gap-2.5">
    <a
      href={`/shop/${product.handle}`}
      class="font-serif text-[18px] leading-[1.25] text-primary hover:underline"
    >
      {product.title}
    </a>
    <span class="text-[11px] leading-[1.5] font-light text-[#545454]">
      {formatMoney(product.price)}
    </span>
    {#if variant}
      <button
        type="button"
        class="self-start bg-[#F3F5F1] px-2.5 py-1.25 text-[11px] leading-[1.5] font-light text-[#545454] transition-opacity hover:opacity-70 aria-disabled:opacity-40"
        aria-disabled={shopCart.busy}
        onclick={() => cartActions.add(variant.id, 1, product.title)}
        aria-label={`Add to Cart: ${product.title}`}
      >
        Add to Cart
      </button>
    {/if}
  </div>
</div>
