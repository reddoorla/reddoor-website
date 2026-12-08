<script lang="ts">
  import CheckoutShell from "$lib/components/shop/checkout/CheckoutShell.svelte";
  import CheckoutSummary from "$lib/components/shop/checkout/CheckoutSummary.svelte";
  import DraftLines from "$lib/components/shop/checkout/DraftLines.svelte";
  import PreviewBanner from "$lib/components/shop/checkout/PreviewBanner.svelte";
  import { h2Class, h3Class, redButton } from "$lib/components/shop/checkout/styles";
  import { addressLines } from "$lib/shop/address";
  import { cartActions } from "$lib/shop/cart.svelte";
  import { checkoutDraft } from "$lib/shop/checkout-draft.svelte";
  import { formatAmount } from "$lib/shop/money";
  import type { PageProps } from "./$types";

  // Nicole's frame Shop 8, "Thank you for your order!". With Stripe connected
  // (P1-139), Stripe sends the buyer here after paying, and the order shown is
  // Stripe's record of it, read on our server by the session id; the cart is
  // then forgotten. Without an order (no Stripe, or reached from the review
  // page's "Preview the next step") it is the design preview: the banner
  // says so first, and the confirmation number is her sample, marked as one.
  let { data }: PageProps = $props();
  const order = $derived(data.order);
  const usd = (amount: string) => formatAmount({ amount, currencyCode: "USD" });

  // The cart is done with once its order exists, paid or still processing
  // (review round 1), but only on the first arrival for that order: an old
  // thank-you link opened later must not empty a newer cart.
  const HANDLED = "reddoor-shop-orders-handled";
  $effect(() => {
    if (!order) return;
    let handled: unknown;
    try {
      handled = JSON.parse(localStorage.getItem(HANDLED) ?? "[]");
    } catch {
      handled = [];
    }
    if (!Array.isArray(handled)) handled = [];
    if ((handled as string[]).includes(order.number)) return;
    try {
      localStorage.setItem(
        HANDLED,
        JSON.stringify([...(handled as string[]), order.number].slice(-20)),
      );
    } catch {
      // Storage refused (a private window): the cart is still forgotten below.
    }
    void cartActions.forget();
  });
</script>

{#if order}
  <CheckoutShell standalone>
    <h1
      class="font-serif text-[40px] leading-[1.25] font-normal text-primary md:text-[60px]"
      data-thank-you
    >
      Thank you for your order!
    </h1>
    <div class="flex flex-col gap-2.5">
      <p class="flex flex-wrap gap-1.25 {h3Class}">
        Confirmation number: <span class="text-primary" data-order-number>#{order.number}</span>
      </p>
      <p class="text-[11px] leading-[1.5] font-light text-[#545454]">
        {#if order.paid}
          Your payment went through{order.email
            ? `, and a receipt is on its way to ${order.email}`
            : ""}.
        {:else}
          Your order is placed and your payment is still processing; you'll get a receipt by email
          once it clears.
        {/if}
        We will work on your order immediately. If you have any questions about it, please
        <a href="/contact" class="text-primary underline">contact us</a> with the confirmation number.
      </p>
    </div>
    <hr class="border-t border-[#545454]/60" />
    <div class="flex flex-wrap gap-5">
      <a href="/shop" class={redButton}>Return to Shopping</a>
    </div>

    {#snippet summary()}
      <aside
        class="flex h-fit w-full flex-col gap-5 rounded-[10px] border-2 border-[#F3F5F1] p-2.5 lg:w-60 lg:shrink-0"
        aria-label="Your order"
        data-order-summary
      >
        <h2
          class="font-sans text-[11px] leading-[1.5] font-light tracking-[0.33px] text-[#545454] uppercase"
        >
          Order details
        </h2>
        <ul class="flex flex-col gap-2.5 text-[11px] leading-[1.5] font-light text-[#545454]">
          {#each order.lines as line, i (i)}
            <li class="flex justify-between gap-2">
              <span>{line.description} × {line.quantity}</span><span>{usd(line.total)}</span>
            </li>
          {/each}
        </ul>
        {#if order.shippingAddress.length}
          <hr class="border-t border-[#545454]/40" />
          <div class="flex flex-col gap-2.5 text-[11px] leading-[1.5] font-light text-[#545454]">
            <h3 class={h2Class}>Shipping</h3>
            <DraftLines lines={order.shippingAddress} />
          </div>
        {/if}
        <hr class="border-t border-[#545454]/40" />
        <dl class="flex flex-col gap-2.5 text-[11px] leading-[1.5] font-light text-[#545454]">
          {#each [["Subtotal", order.subtotal], ["Shipping", order.shipping], ["Tax", order.tax]] as [label, amount] (label)}
            <div class="flex justify-between">
              <dt>{label}</dt>
              <dd>{usd(amount)}</dd>
            </div>
          {/each}
          <div class="flex justify-between border-t border-[#545454]/40 pt-2.5">
            <dt>Total</dt>
            <dd data-order-total>{usd(order.total)}</dd>
          </div>
        </dl>
      </aside>
    {/snippet}
  </CheckoutShell>
{:else if data.lookupFailed}
  <!-- Stripe couldn't be reached, or its answer couldn't be read: the buyer
       may have paid, so no retry is offered (review round 5), and the header
       carries no cart to pay for again (#431). -->
  <CheckoutShell standalone headerCart={false}>
    <h1
      class="font-serif text-[40px] leading-[1.25] font-normal text-primary md:text-[60px]"
      data-order-unconfirmed
    >
      We couldn't confirm your order just now
    </h1>
    <p class="text-[16px] leading-[1.5] font-light text-[#545454]">
      If your payment went through, your receipt email is on its way. Reload this page in a moment
      to see your order, or <a href="/contact" class="text-primary underline">contact us</a>.
    </p>
  </CheckoutShell>
{:else if data.lookedUp}
  <!-- Stripe sent the buyer back with no finished order: a redirect payment
       (Klarna, Cash App Pay) cancelled or declined, an expired session, or an
       unknown id. Never the sample thank-you (review round 4). The cart is
       kept. The details typed before live in the tab's memory, which the
       trip to Stripe cleared, so the way back starts at Shop 5; it is a full
       load so its policy admits Stripe (review round 5). -->
  <CheckoutShell standalone>
    <h1
      class="font-serif text-[40px] leading-[1.25] font-normal text-primary md:text-[60px]"
      data-order-missing
    >
      Your order didn't go through
    </h1>
    <p class="text-[16px] leading-[1.5] font-light text-[#545454]">
      No finished payment was found for it, and your cart is still here to try again. If you were
      charged, your receipt email has the details; please
      <a href="/contact" class="text-primary underline">contact us</a>.
    </p>
    <div class="flex flex-wrap gap-5">
      <a href="/shop/checkout" class={redButton} data-sveltekit-reload data-retry-payment>
        Back to Checkout
      </a>
      <a href="/shop" class={redButton}>Return to Shopping</a>
    </div>
  </CheckoutShell>
{:else}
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
{/if}
