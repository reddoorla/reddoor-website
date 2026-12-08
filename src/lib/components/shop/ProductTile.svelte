<script lang="ts">
  import arrow from "$lib/assets/icons/shop/arrow-circle-tile.svg";
  import { formatMoney } from "$lib/shop/money";
  import type { Product } from "$lib/shop/types";

  /**
   * A shop-page tile (Nicole's "product", frame Shop 1): a 4:3 photo, the name
   * in red capitals, the price or SOLD OUT, and the circled arrow. A product
   * with no photo yet shows the frame's grey box. One link to its page.
   */
  interface Props {
    product: Product;
  }

  let { product }: Props = $props();
  const image = $derived(product.images[0]);
</script>

<a
  href={`/shop/${product.handle}`}
  class="group flex w-full flex-col gap-3.75"
  data-product-tile={product.handle}
>
  <div class="relative aspect-[497.3/372.975] w-full overflow-hidden bg-[#d9d9d9]">
    {#if image}
      <img
        src={image.url}
        alt=""
        width={image.width}
        height={image.height}
        class="absolute inset-0 size-full object-cover transition-opacity duration-500 group-hover:opacity-85"
        loading="lazy"
        decoding="async"
      />
    {/if}
  </div>
  <div class="flex w-full items-start gap-5">
    <div class="flex flex-1 flex-col gap-1 text-[17.76px] leading-[1.4] font-light">
      <span class="text-primary uppercase tracking-[0.18px]">{product.title}</span>
      <span class="text-[#545454]" data-price>
        {product.availableForSale ? formatMoney(product.price) : "SOLD OUT"}
      </span>
    </div>
    <img
      src={arrow}
      alt=""
      width="49"
      height="49"
      class="size-12.25 shrink-0 rotate-90 transition-[filter] group-hover:brightness-75"
    />
  </div>
</a>
