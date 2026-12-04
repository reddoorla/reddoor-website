<script lang="ts">
  import CheckoutShell from "$lib/components/shop/checkout/CheckoutShell.svelte";
  import CheckoutSummary from "$lib/components/shop/checkout/CheckoutSummary.svelte";
  import DraftLines from "$lib/components/shop/checkout/DraftLines.svelte";
  import PreviewBanner from "$lib/components/shop/checkout/PreviewBanner.svelte";
  import ReviewSection from "$lib/components/shop/checkout/ReviewSection.svelte";
  import { h3Class, redButton } from "$lib/components/shop/checkout/styles";
  import { addressLines, fullName } from "$lib/shop/address";
  import { checkoutDraft } from "$lib/shop/checkout-draft.svelte";

  // Nicole's frame Shop 9, the order status page, reached only from the
  // thank-you preview. No order exists: the banner opens the order details,
  // after the Return to Shopping column Nicole put on the left. Its number,
  // date and status are her samples, marked as such; "Track order" needs a
  // carrier and is greyed out; her "edit" links have nothing to edit after an
  // order and are left out (for her review).
  const s = $derived(checkoutDraft.shipping);
  const billing = $derived(checkoutDraft.billingSameAsShipping ? s : checkoutDraft.billing);
</script>

<CheckoutShell>
  {#snippet lead()}
    <a href="/shop" class="{redButton} h-fit">Return to Shopping</a>
  {/snippet}

  <PreviewBanner />
  <h1 class="font-serif text-[30px] leading-[1.25] font-normal text-primary">
    Order Details<span class="sr-only"> (design preview: no order was placed)</span>
  </h1>
  <dl class="flex flex-col gap-1.25 {h3Class}">
    <div class="flex flex-wrap gap-1.25">
      <dt>Confirmation number:</dt>
      <dd class="text-primary">#0000562 (sample)</dd>
    </div>
    <div class="flex flex-wrap justify-between gap-x-2.5">
      <dt>Placed on</dt>
      <dd>Sample date</dd>
    </div>
    <div class="flex flex-wrap justify-between gap-x-2.5">
      <dt>Order status</dt>
      <dd>
        Shipped (sample) <span aria-hidden="true">•</span>
        <span class="text-muted" data-not-connected>
          Track order<span class="sr-only"> (not available until the shop opens)</span>
        </span>
      </dd>
    </div>
  </dl>
  <hr class="border-t border-[#545454]/60" />
  <ReviewSection title="Contact Info">
    <DraftLines lines={checkoutDraft.email.trim() ? [checkoutDraft.email.trim()] : []} />
  </ReviewSection>
  <hr class="border-t border-[#545454]/60" />
  <ReviewSection title="Shipping">
    <DraftLines lines={[fullName(s), checkoutDraft.email.trim(), s.phone.trim()].filter(Boolean)} />
    {#if addressLines(s).length}<DraftLines lines={addressLines(s)} />{/if}
  </ReviewSection>
  <hr class="border-t border-[#545454]/60" />
  <ReviewSection title="Billing address">
    <DraftLines lines={[fullName(billing), ...addressLines(billing)].filter(Boolean)} />
  </ReviewSection>
  <hr class="border-t border-[#545454]/60" />
  <ReviewSection title="Payment">
    <DraftLines lines={[]} empty="No payment was taken." />
  </ReviewSection>

  {#snippet summary()}
    <CheckoutSummary />
  {/snippet}
</CheckoutShell>
