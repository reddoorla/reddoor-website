<script lang="ts">
  import CheckoutShell from "$lib/components/shop/checkout/CheckoutShell.svelte";
  import CheckoutSummary from "$lib/components/shop/checkout/CheckoutSummary.svelte";
  import DraftLines from "$lib/components/shop/checkout/DraftLines.svelte";
  import NotOpen from "$lib/components/shop/checkout/NotOpen.svelte";
  import ReviewDetails from "$lib/components/shop/checkout/ReviewDetails.svelte";
  import ReviewSection from "$lib/components/shop/checkout/ReviewSection.svelte";
  import { goto } from "$app/navigation";
  import { redButton } from "$lib/components/shop/checkout/styles";
  import { shopCart } from "$lib/shop/cart.svelte";

  // Nicole's frame Shop 7, the review: contact, shipping, billing and payment,
  // each as the visitor entered it, and Place Order. Placing an order needs
  // Shopify and a payment processor, neither connected: Place Order is
  // disabled and has no handler, and the page has no form to submit. The
  // next frame can still be seen, as a preview the page names as one.
  //
  // With Stripe connected (P1-139) the live review is a step of the payment
  // page, because Stripe's card fields must stay mounted until Place Order;
  // this address is then only the one that step shows, and a visit here
  // (a reload, a bookmark) goes to the payment step, where the card is.
  $effect(() => {
    if (shopCart.loaded && shopCart.checkoutOpen) {
      void goto("/shop/checkout/payment", { replaceState: true });
    }
  });
  const orderNote = "checkout-order-closed";
</script>

<CheckoutShell>
  <h1 class="font-serif text-[30px] leading-[1.25] font-normal text-primary">Order Details</h1>
  <ReviewDetails />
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
