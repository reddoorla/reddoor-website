<script lang="ts">
  import Img from "$lib/components/Img.svelte";
  import ProductTile from "$lib/components/shop/ProductTile.svelte";
  import ShopHeader from "$lib/components/shop/ShopHeader.svelte";
  import masthead from "$lib/assets/images/shop/masthead.jpg?as=run";
  import type { PageData } from "./$types";

  // Nicole's frame Shop 1: the masthead, then a two-column grid of tiles. Her
  // filter icon is left out (decision 4): its hidden row in the file holds the
  // portfolio's categories, and six products have nothing to filter.
  let { data }: { data: PageData } = $props();
</script>

<ShopHeader variant="overlay" />

<section class="relative h-[480px] w-full overflow-hidden bg-[#d9d9d9] md:h-150" data-shop-masthead>
  <Img src={masthead} alt="" class="absolute inset-0 size-full object-cover object-top" />
  <!-- A dark scrim under Nicole's wash, strongest behind the header and the
       tagline. Her frame sets white 17px type over the white playing cards,
       which measured 1.3:1 at its worst pixel; WCAG AA needs 4.5:1 there and
       3:1 for the large tagline. With this scrim the header's worst pixel is
       5.0:1 and the tagline's 3.9:1, at 390, 1280 and 1440px (11-30). -->
  <div
    class="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(20,0,0,0.8)_0%,rgba(20,0,0,0.66)_12%,rgba(20,0,0,0.5)_22%,rgba(20,0,0,0.42)_62%,rgba(20,0,0,0.15)_100%)]"
  ></div>
  <!-- The frame's red wash: rgba(215,0,0,.6) at 24% to clear at the top. -->
  <div
    class="absolute inset-0 bg-[linear-gradient(to_top,rgba(215,0,0,0.6)_24.07%,rgba(230,97,97,0.4)_72.99%,rgba(255,255,255,0)_100%)]"
  ></div>
  <div class="relative mx-auto h-full max-w-[1440px]">
    <p
      class="absolute top-28 right-6 left-6 text-[28px] leading-[1.4] font-extralight text-white md:top-41 md:left-[23.75%] md:w-[58%] md:text-[50px]"
    >
      Stay inspired with our collection of limited-edition Reddoor merch.
    </p>
    <h1
      class="absolute bottom-8 left-6 font-serif text-[72px] leading-none font-normal text-white md:top-99 md:bottom-auto md:left-20.5 md:text-[115px]"
    >
      Shop
    </h1>
  </div>
</section>

<section class="mx-auto max-w-[1440px] px-6 py-16 md:px-20 md:py-24" aria-label="Products">
  <div class="flex flex-col lg:flex-row">
    <div class="hidden shrink-0 lg:block lg:w-65"></div>
    {#if data.products.length > 0}
      <ul class="grid flex-1 grid-cols-1 gap-6 md:grid-cols-2">
        {#each data.products as product (product.handle)}
          <li><ProductTile {product} /></li>
        {/each}
      </ul>
    {:else}
      <p class="flex-1 text-[17.76px] leading-[1.4] font-light text-[#545454]">
        Nothing for sale right now. Check back soon.
      </p>
    {/if}
  </div>
</section>
