<script lang="ts">
  import { goto } from "$app/navigation";
  import AddressFields from "$lib/components/shop/checkout/AddressFields.svelte";
  import CheckoutField from "$lib/components/shop/checkout/CheckoutField.svelte";
  import CheckoutShell from "$lib/components/shop/checkout/CheckoutShell.svelte";
  import CheckoutSummary from "$lib/components/shop/checkout/CheckoutSummary.svelte";
  import NotOpen from "$lib/components/shop/checkout/NotOpen.svelte";
  import {
    body,
    h2Class,
    h3Class,
    optionPanel,
    redButton,
  } from "$lib/components/shop/checkout/styles";
  import { checkoutDraft } from "$lib/shop/checkout-draft.svelte";

  // Nicole's frame Shop 6: billing address and payment. Payment would reach a
  // processor, and none is connected: the methods and the card fields are
  // drawn as she drew them, disabled, with no value and no name to submit.
  // They sit outside the billing form, and the page sends nothing anywhere.
  // The billing form is checked like Shop 5's before Review Order moves on
  // (review round 1): a billing address the visitor chose to type is required.
  const paymentNote = "checkout-payment-closed";
</script>

<CheckoutShell>
  <h1 class="font-serif text-[30px] leading-[1.25] font-normal text-primary">Order Details</h1>
  <p class="text-[11px] leading-[1.5] font-light text-[#545454]">* marks a required field.</p>
  <form
    id="billing-details"
    class="flex flex-col gap-2.5"
    aria-labelledby="billing-heading"
    onsubmit={(e) => {
      e.preventDefault();
      void goto("/shop/checkout/review");
    }}
    data-checkout-step="billing"
  >
    <h2 class={h2Class} id="billing-heading">Billing address</h2>
    <label class="flex items-center gap-1.25 {h3Class}">
      <input
        type="checkbox"
        class="size-4 shrink-0 accent-[#545454]"
        bind:checked={checkoutDraft.billingSameAsShipping}
        data-billing-same
      />
      Use my shipping address
    </label>
    {#if !checkoutDraft.billingSameAsShipping}
      <AddressFields kind="billing" bind:address={checkoutDraft.billing} />
    {/if}
  </form>
  <hr class="border-t border-[#545454]/60" />
  <div class="flex flex-col gap-2.5">
    <h2 class={h2Class} id="payment-heading">Payment</h2>
    <fieldset
      class="flex flex-col gap-2.5"
      disabled
      aria-labelledby="payment-heading"
      aria-describedby={paymentNote}
      data-payment-methods
    >
      <div class="{optionPanel} flex-col">
        <label
          class="flex cursor-not-allowed items-center gap-1.25 {body} tracking-[0.33px] uppercase"
        >
          <input
            type="radio"
            name="payment-method"
            value="card"
            checked
            class="size-4 accent-[#545454]"
          />
          Credit card
        </label>
        <div class="flex flex-col gap-2.5 pt-2.5 pl-5.25">
          <div class="flex gap-5">
            <CheckoutField label="Cardholder Name" required autocomplete="off" data-payment-field />
            <CheckoutField
              label="Card Number"
              required
              autocomplete="off"
              inputmode="numeric"
              data-payment-field
            />
          </div>
          <div class="flex gap-5">
            <CheckoutField
              label="Expiration: MM/YY"
              required
              autocomplete="off"
              data-payment-field
            />
            <CheckoutField
              label="Security Code"
              autocomplete="off"
              inputmode="numeric"
              data-payment-field
            />
          </div>
        </div>
      </div>
      {#each [["paypal", "PayPal"], ["apple-pay", "Apple Pay"]] as [value, name] (value)}
        <label
          class="{optionPanel} cursor-not-allowed items-center {body} tracking-[0.33px] uppercase"
        >
          <input type="radio" name="payment-method" {value} class="size-4 accent-[#545454]" />
          {name}
        </label>
      {/each}
    </fieldset>
    <NotOpen id={paymentNote}>
      Payment isn't open yet: no payment processor is connected, so nothing here can take a card.
    </NotOpen>
  </div>

  {#snippet summary()}
    <CheckoutSummary>
      <button type="submit" form="billing-details" class="{redButton} self-start" data-next-step>
        Review Order
      </button>
    </CheckoutSummary>
  {/snippet}
</CheckoutShell>
