<script lang="ts">
  import DraftLines from "./DraftLines.svelte";
  import ReviewSection from "./ReviewSection.svelte";
  import { h3Class } from "./styles";
  import { addressLines, fullName } from "$lib/shop/address";
  import { checkoutDraft } from "$lib/shop/checkout-draft.svelte";

  /**
   * Frame Shop 7's contact, shipping and billing blocks, as the visitor typed
   * them: on the review page, and on the live payment page's review step
   * (P1-139), where Stripe's payment fields must stay mounted under them.
   */
  const s = $derived(checkoutDraft.shipping);
  const contact = $derived(
    [fullName(s), checkoutDraft.email.trim(), s.phone.trim()].filter(Boolean),
  );
</script>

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
