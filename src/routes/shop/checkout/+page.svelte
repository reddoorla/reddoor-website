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
  import { shopCart } from "$lib/shop/cart.svelte";
  import { checkoutDraft } from "$lib/shop/checkout-draft.svelte";

  // Nicole's frame Shop 5, "Order Details": contact, shipping address and
  // shipping method. What is typed stays in this tab (checkout-draft). The
  // shipping methods are a carrier's rates, and no carrier is connected, so
  // without Stripe they are drawn as she drew them and disabled. With Stripe
  // (P1-139) shipping is one flat rate per order, so her three UPS rates give
  // way to that one, chosen; its amount comes from Stripe with the total on
  // the payment step. A departure from frame Shop 5, for her review.
  const METHODS = [
    { id: "ground", name: "UPS Ground", price: "Free" },
    { id: "second-day", name: "UPS 2nd day", price: "$20.00" },
    { id: "express", name: "UPS express", price: "$30.00" },
  ];
  const ratesNote = "checkout-rates-closed";
</script>

<CheckoutShell>
  <form
    class="flex flex-col gap-5"
    aria-labelledby="checkout-title"
    onsubmit={(e) => {
      e.preventDefault();
      void goto("/shop/checkout/payment");
    }}
    id="checkout-details"
    data-checkout-step="details"
  >
    <h1 id="checkout-title" class="font-serif text-[30px] leading-[1.25] font-normal text-primary">
      Order Details
    </h1>
    {#if !shopCart.checkoutOpen}
      <NotOpen>
        The shop isn't open yet. You can walk through checkout, but nothing here takes payment or
        places an order.
      </NotOpen>
    {/if}
    <p class="text-[11px] leading-[1.5] font-light text-[#545454]">* marks a required field.</p>
    <div class="flex flex-col gap-2.5">
      <h2 class={h3Class}>Contact Info</h2>
      <CheckoutField
        label="Email Address"
        required
        type="email"
        autocomplete="email"
        bind:value={checkoutDraft.email}
      />
    </div>
    <hr class="border-t border-[#545454]/60" />
    <div class="flex flex-col gap-2.5">
      <h2 class={h2Class}>Shipping Details</h2>
      <AddressFields kind="shipping" bind:address={checkoutDraft.shipping} />
      {#if shopCart.checkoutOpen}
        <fieldset class="flex flex-col gap-2.5" data-shipping-methods>
          <legend class="{h3Class} mb-2.5">Shipping method</legend>
          <label class="{optionPanel} items-start">
            <input
              type="radio"
              name="shipping-method"
              value="flat"
              checked
              class="mt-px size-4 shrink-0 accent-[#545454]"
            />
            <span class="flex flex-1 flex-col {body}">
              <span class="tracking-[0.33px] uppercase">Flat-rate shipping</span>
              <span class="text-muted">One rate per order, shown with your total at payment.</span>
            </span>
          </label>
        </fieldset>
      {:else}
        <fieldset
          class="flex flex-col gap-2.5"
          disabled
          aria-describedby={ratesNote}
          data-shipping-methods
        >
          <legend class="{h3Class} mb-2.5">Shipping methods</legend>
          {#each METHODS as method, i (method.id)}
            <label class="{optionPanel} cursor-not-allowed items-start">
              <input
                type="radio"
                name="shipping-method"
                value={method.id}
                checked={i === 0}
                class="mt-px size-4 shrink-0 accent-[#545454]"
              />
              <span class="flex flex-1 flex-col {body}">
                <span class="flex justify-between tracking-[0.33px] uppercase">
                  <span>{method.name}</span><span>{method.price}</span>
                </span>
                <span class="text-muted">4-8 Business Days</span>
              </span>
            </label>
          {/each}
        </fieldset>
        <NotOpen id={ratesNote}>
          Shipping rates come from the carrier once the shop opens, so these can't be chosen yet.
        </NotOpen>
      {/if}
    </div>
  </form>

  {#snippet summary()}
    <CheckoutSummary>
      <button type="submit" form="checkout-details" class="{redButton} self-start" data-next-step>
        Next: Payment
      </button>
    </CheckoutSummary>
  {/snippet}
</CheckoutShell>
