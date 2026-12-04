<script lang="ts">
  import CheckoutShell from "$lib/components/shop/checkout/CheckoutShell.svelte";
  import CheckoutSummary from "$lib/components/shop/checkout/CheckoutSummary.svelte";
  import DraftLines from "$lib/components/shop/checkout/DraftLines.svelte";
  import PreviewBanner from "$lib/components/shop/checkout/PreviewBanner.svelte";
  import { h2Class, h3Class, redButton } from "$lib/components/shop/checkout/styles";
  import { addressLines } from "$lib/shop/address";
  import { checkoutDraft } from "$lib/shop/checkout-draft.svelte";

  // Nicole's frame Shop 8, "Thank you for your order!", reached only from the
  // review page's "Preview the next step". No order exists: the banner says so
  // first, and the confirmation number is her sample, marked as one.
</script>

<CheckoutShell>
  <PreviewBanner />
  <h1
    class="font-serif text-[40px] leading-[1.25] font-normal text-primary md:text-[60px]"
    data-thank-you
  >
    Thank you for your order!<span class="sr-only"> (design preview: no order was placed)</span>
  </h1>
  <div class="flex flex-col gap-2.5">
    <p class="flex flex-wrap gap-1.25 {h3Class}">
      Confirmation number: <span class="text-primary">#0000562 (sample)</span>
    </p>
    <p class="text-[11px] leading-[1.5] font-light text-[#545454]">
      We will work on your order immediately. You’ll receive an email notification once it’s
      shipped. If you have any questions about your order, please
      <a href="/contact" class="text-primary underline">contact us</a>.
    </p>
  </div>
  <hr class="border-t border-[#545454]/60" />
  <div class="flex flex-wrap gap-5">
    <a href="/shop" class={redButton}>Return to Shopping</a>
    <a href="/shop/checkout/order" class={redButton} data-next-step>View Order Details</a>
  </div>

  {#snippet summary()}
    <CheckoutSummary heading="Order details" paymentLabel="Credit card (sample)">
      {#snippet middle()}
        <div class="flex flex-col gap-2.5 text-[11px] leading-[1.5] font-light text-[#545454]">
          <h3 class={h2Class}>Shipping</h3>
          <DraftLines lines={addressLines(checkoutDraft.shipping)} />
        </div>
      {/snippet}
    </CheckoutSummary>
  {/snippet}
</CheckoutShell>
