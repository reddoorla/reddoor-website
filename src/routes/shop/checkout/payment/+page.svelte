<script lang="ts">
  import { untrack } from "svelte";
  import { goto, pushState } from "$app/navigation";
  import { page } from "$app/state";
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
  import ReviewDetails from "$lib/components/shop/checkout/ReviewDetails.svelte";
  import { shopCart } from "$lib/shop/cart.svelte";
  import { checkoutDraft } from "$lib/shop/checkout-draft.svelte";
  import {
    placeStripeOrder,
    sendStripeDetails,
    startStripeCheckout,
    stopStripeCheckout,
    stripeCheckout,
  } from "$lib/shop/stripe-checkout.svelte";

  // Nicole's frame Shop 6: billing address and payment. Payment would reach a
  // processor, and none is connected: the methods and the card fields are
  // drawn as she drew them, disabled, with no value and no name to submit.
  // They sit outside the billing form, and the page sends nothing anywhere.
  // The billing form is checked like Shop 5's before Review Order moves on
  // (review round 1): a billing address the visitor chose to type is required.
  const paymentNote = "checkout-payment-closed";

  // With Stripe connected (P1-139) this page is live. Stripe's fields
  // (Express Checkout and the Payment Element) are mounted into the Payment
  // block, and frame Shop 7's review is a step of this same page, shown
  // above that block, because the card the visitor typed lives in Stripe's
  // frame and would be lost by leaving the page. The review step has its own
  // address (/shop/checkout/review, by shallow routing), so Back returns to
  // the payment step. Without Stripe nothing below loads anything.
  const live = $derived(shopCart.checkoutOpen);
  const reviewing = $derived(live && page.state.checkoutStep === "review");
  // What Shop 5 collected; a reload empties it (checkout-draft), and Stripe
  // needs the email and address before an order can be placed.
  const s = $derived(checkoutDraft.shipping);
  const detailsMissing = $derived(
    !checkoutDraft.email.trim() || !s.address1.trim() || !s.city.trim() || !s.zip.trim(),
  );
  let paymentMount: HTMLElement | undefined = $state();
  let expressMount: HTMLElement | undefined = $state();
  const cartId = $derived(shopCart.cart?.id ?? null);

  // A new session for each cart (a change made in the drawer gives the cart a
  // new id). One that starts while the review step is showing is handed the
  // details at once, or Place Order could never be confirmed (review round 1).
  $effect(() => {
    if (!live || detailsMissing || !cartId || !paymentMount || !expressMount) return;
    const now = untrack(() => (reviewing ? details() : null));
    void startStripeCheckout(cartId, { payment: paymentMount, express: expressMount }, now);
    return () => stopStripeCheckout();
  });

  const details = () => ({
    email: checkoutDraft.email,
    shipping: checkoutDraft.shipping,
    billing: checkoutDraft.billingSameAsShipping ? null : checkoutDraft.billing,
  });

  async function toReview() {
    pushState("/shop/checkout/review", { checkoutStep: "review" });
    window.scrollTo({ top: 0 });
    await sendStripeDetails(details());
  }

  async function placeOrder() {
    await placeStripeOrder(details());
  }
</script>

<CheckoutShell>
  <h1 class="font-serif text-[30px] leading-[1.25] font-normal text-primary">Order Details</h1>
  {#if live && detailsMissing}
    <p class="text-[16px] leading-[1.5] font-light text-[#545454]" data-details-missing>
      Your contact and shipping details are needed before payment.
      <a href="/shop/checkout" class="text-primary underline">Enter them</a>.
    </p>
  {:else if reviewing}
    <ReviewDetails />
  {:else}
    <p class="text-[11px] leading-[1.5] font-light text-[#545454]">* marks a required field.</p>
    <form
      id="billing-details"
      class="flex flex-col gap-2.5"
      aria-labelledby="billing-heading"
      onsubmit={(e) => {
        e.preventDefault();
        if (live) void toReview();
        else void goto("/shop/checkout/review");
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
  {/if}
  <div class="flex flex-col gap-2.5" hidden={live && detailsMissing}>
    <h2 class={h2Class} id="payment-heading">Payment</h2>
    {#if live}
      <!-- Stripe's fields, in Stripe's frames: the wallets, then cards and Link. -->
      <div bind:this={expressMount} data-stripe-express></div>
      <div bind:this={paymentMount} data-stripe-payment></div>
      {#if stripeCheckout.status === "loading"}
        <p class="text-[11px] leading-[1.5] font-light text-[#545454]">Loading payment…</p>
      {/if}
      {#if stripeCheckout.error}
        <p
          role="alert"
          class="text-[14px] leading-[1.5] font-light text-primary"
          data-payment-error
        >
          {stripeCheckout.error}
        </p>
      {/if}
      {#if stripeCheckout.status === "failed" && cartId}
        <button
          type="button"
          class="{redButton} self-start"
          onclick={() =>
            paymentMount &&
            expressMount &&
            cartId &&
            startStripeCheckout(
              cartId,
              { payment: paymentMount, express: expressMount },
              reviewing ? details() : null,
            )}
        >
          Try again
        </button>
      {/if}
    {:else}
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
              <CheckoutField
                label="Cardholder Name"
                required
                autocomplete="off"
                data-payment-field
              />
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
        <label
          class="{optionPanel} cursor-not-allowed items-center {body} tracking-[0.33px] uppercase"
        >
          <input
            type="radio"
            name="payment-method"
            value="apple-pay"
            class="size-4 accent-[#545454]"
          />
          Apple Pay
        </label>
      </fieldset>
      <NotOpen id={paymentNote}>
        Payment isn't open yet: no payment processor is connected, so nothing here can take a card.
      </NotOpen>
    {/if}
  </div>

  {#snippet summary()}
    <CheckoutSummary totals={live ? stripeCheckout.totals : null}>
      {#if reviewing}
        <div class="flex flex-col items-start gap-2.5">
          <button
            type="button"
            class={redButton}
            disabled={!stripeCheckout.canConfirm || stripeCheckout.confirming}
            onclick={placeOrder}
            data-place-order
          >
            {stripeCheckout.confirming ? "Placing order…" : "Place Order"}
          </button>
          <p class="text-[11px] leading-[1.5] font-light text-[#545454]">
            By placing your order, you agree to Reddoor Creative’s privacy notice and conditions of
            use.
          </p>
        </div>
      {:else if !(live && detailsMissing)}
        <button type="submit" form="billing-details" class="{redButton} self-start" data-next-step>
          Review Order
        </button>
      {/if}
    </CheckoutSummary>
  {/snippet}
</CheckoutShell>
