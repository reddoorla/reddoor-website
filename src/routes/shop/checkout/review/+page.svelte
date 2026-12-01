<script lang="ts">
  import CheckoutShell from "$lib/components/shop/checkout/CheckoutShell.svelte";
  import CheckoutSummary from "$lib/components/shop/checkout/CheckoutSummary.svelte";
  import DraftLines from "$lib/components/shop/checkout/DraftLines.svelte";
  import NotOpen from "$lib/components/shop/checkout/NotOpen.svelte";
  import ReviewSection from "$lib/components/shop/checkout/ReviewSection.svelte";
  import { h3Class, redButton } from "$lib/components/shop/checkout/styles";
  import { addressLines, fullName } from "$lib/shop/address";
  import { checkoutDraft } from "$lib/shop/checkout-draft.svelte";

  // Nicole's frame Shop 7, the review: contact, shipping, billing and payment,
  // each as the visitor entered it, and Place Order. Placing an order needs
  // Shopify and a payment processor, neither connected: Place Order is
  // disabled and has no handler, and the page has no form to submit. The
  // next frame can still be seen, as a preview the page names as one.
  const s = $derived(checkoutDraft.shipping);
  const contact = $derived(
    [fullName(s), checkoutDraft.email.trim(), s.phone.trim()].filter(Boolean),
  );
  const orderNote = "checkout-order-closed";
</script>

<CheckoutShell>
  <h1 class="font-serif text-[30px] leading-[1.25] font-normal text-primary">Order Details</h1>
  <ReviewSection title="Contact Info" editHref="/shop/checkout">
    <DraftLines lines={checkoutDraft.email.trim() ? [checkoutDraft.email.trim()] : []} />
  </ReviewSection>
  <hr class="border-t border-[#545454]/60" />
  <ReviewSection title="Shipping" editHref="/shop/checkout">
    <DraftLines lines={contact} />
    {#if addressLines(s).length}<DraftLines lines={addressLines(s)} />{/if}
  </ReviewSection>
  <hr class="border-t border-[#545454]/60" />
  <ReviewSection title="Billing address">
    {#if checkoutDraft.billingSameAsShipping}
      <p class="flex items-center gap-1.25 {h3Class}">
        <!-- Frame Shop 7's ticked square: drawn, not a control, since nothing here changes. -->
        <span
          class="flex size-4 shrink-0 items-center justify-center border-[0.571px] border-[#BBBDBF]"
          aria-hidden="true"
        >
          <span class="size-[11.464px] bg-[#545454]"></span>
        </span>
        <span aria-hidden="true">Use my shipping address</span>
        <span class="sr-only">Same as the shipping address</span>
      </p>
    {:else}
      <DraftLines
        lines={[fullName(checkoutDraft.billing), ...addressLines(checkoutDraft.billing)].filter(
          Boolean,
        )}
      />
    {/if}
  </ReviewSection>
  <hr class="border-t border-[#545454]/60" />
  <ReviewSection title="Payment">
    <DraftLines lines={[]} empty="No card can be entered until the shop opens." />
  </ReviewSection>

  {#snippet summary()}
    <CheckoutSummary>
      <div class="flex flex-col items-start gap-2.5">
        <button
          type="button"
          class={redButton}
          disabled
          aria-describedby={orderNote}
          data-place-order
        >
          Place Order
        </button>
        <NotOpen id={orderNote}>
          Ordering isn't open yet, so no order can be placed and nothing is charged.
        </NotOpen>
        <a
          href="/shop/checkout/thank-you"
          class="text-[11px] leading-[1.5] font-light text-[#545454] underline hover:text-primary"
          data-preview-next
        >
          Preview the next step
        </a>
        <p class="text-[11px] leading-[1.5] font-light text-[#545454]">
          By placing your order, you agree to Reddoor Creative’s privacy notice and conditions of
          use.
        </p>
      </div>
    </CheckoutSummary>
  {/snippet}
</CheckoutShell>
