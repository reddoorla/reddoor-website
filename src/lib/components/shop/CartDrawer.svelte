<script lang="ts">
  import { X } from "@lucide/svelte";
  import { fade, fly } from "svelte/transition";
  import { trapFocus } from "$lib/actions/trapFocus";
  import { cartActions, shopCart } from "$lib/shop/cart.svelte";
  import type { Product } from "$lib/shop/types";
  import CartLineItem from "./CartLineItem.svelte";
  import CheckoutButton from "./CheckoutButton.svelte";
  import UpsellCard from "./UpsellCard.svelte";

  /**
   * Nicole's "checkout sidebar": a 340px drawer from the right, opened by Add
   * to Cart. Full width on a phone.
   */
  interface Props {
    /** Every product, for "You may also like". */
    products: Product[];
  }

  let { products }: Props = $props();

  // Svelte's transitions run in JS, so the stylesheet's reduced-motion rule
  // does not reach them; InquiryModal does the same.
  const motion =
    typeof window !== "undefined" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 1
      : 0;

  const lines = $derived(shopCart.cart?.lines ?? []);
  const count = $derived(shopCart.cart?.totalQuantity ?? 0);
  const upsell = $derived(
    products.find((p) => p.availableForSale && !lines.some((l) => l.productHandle === p.handle)),
  );
  // A local draft of the order note. It follows the saved note only while the
  // field is not being typed in: every cart response replaces the cart, and a
  // derived value bound to the field would overwrite what is being typed.
  let note = $state("");
  let editingNote = $state(false);
  $effect(() => {
    // The unsaved one first: each page draws a new drawer, and the field has to
    // show what checkout will send.
    const saved = shopCart.unsavedNote ?? shopCart.cart?.note ?? "";
    if (!editingNote) note = saved;
  });
  // A cart that expired or was replaced takes its unsaved note with it: the
  // field starts over from the new cart's note, so what it shows is what
  // checkout sends (review round 8).
  let replacedSeen = shopCart.cartsReplaced;
  $effect(() => {
    if (shopCart.cartsReplaced === replacedSeen) return;
    replacedSeen = shopCart.cartsReplaced;
    editingNote = false;
  });

  // Lock the page behind the drawer, the way InquiryModal does: hide the
  // scrollbar with its gutter kept, so nothing jolts sideways.
  $effect(() => {
    if (!shopCart.drawerOpen) return;
    const root = document.documentElement;
    const body = document.body;
    const prev = { overflow: body.style.overflow, gutter: root.style.scrollbarGutter };
    if (typeof CSS !== "undefined" && CSS.supports?.("scrollbar-gutter", "stable")) {
      root.style.scrollbarGutter = "stable";
    }
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = prev.overflow;
      root.style.scrollbarGutter = prev.gutter;
    };
  });
</script>

{#if shopCart.drawerOpen}
  <div
    class="fixed inset-0 z-40 bg-black/20"
    transition:fade={{ duration: 200 * motion }}
    onclick={() => cartActions.closeDrawer()}
    aria-hidden="true"
  ></div>
  <div
    class="fixed top-0 right-0 z-50 flex h-dvh w-full flex-col justify-between overflow-y-auto scrollbar-designed bg-white px-5 py-17.5 shadow-[0_0_24px_rgba(0,0,0,0.08)] sm:w-85"
    role="dialog"
    aria-modal="true"
    aria-labelledby="cart-drawer-title"
    transition:fly={{ x: 340, duration: 300 * motion }}
    use:trapFocus={{ onEscape: cartActions.closeDrawer, restoreFocus: cartActions.returnFocus }}
    data-cart-drawer
  >
    <div class="flex flex-col gap-5" data-cart-scope>
      <div class="flex items-center justify-between">
        <h2
          id="cart-drawer-title"
          tabindex="-1"
          data-cart-heading
          class="font-sans text-[16px] leading-[1.5] font-light tracking-[0.48px] text-[#545454] uppercase"
        >
          Your cart ({count}
          {count === 1 ? "item" : "items"})
        </h2>
        <button
          type="button"
          class="-m-1 p-1 text-[#545454] hover:text-black"
          onclick={() => cartActions.closeDrawer()}
          aria-label="Close cart"
          data-autofocus
        >
          <X class="size-5" strokeWidth={1} />
        </button>
      </div>

      {#if lines.length === 0}
        <p class="text-[16px] leading-[1.5] font-light text-[#545454]">Your cart is empty.</p>
      {:else}
        {#each lines as line (line.id)}
          <CartLineItem {line} />
        {/each}
      {/if}

      {#if shopCart.error}
        <p role="alert" class="text-[11px] leading-[1.5] font-light text-primary">
          {shopCart.error}
        </p>
      {/if}
      {#if shopCart.notice}
        <p data-cart-notice class="text-[11px] leading-[1.5] font-light text-primary">
          {shopCart.notice}
        </p>
      {/if}

      {#if upsell}
        <hr class="border-t border-[#545454]/60" />
        <h3
          class="font-sans text-[16px] leading-[1.5] font-light tracking-[0.48px] text-[#545454] uppercase"
        >
          You may also like
        </h3>
        <!-- Keyed, so a focused button never turns into another product's. -->
        {#key upsell.handle}
          <UpsellCard product={upsell} />
        {/key}
      {/if}
    </div>

    <div class="mt-10 flex flex-col gap-2.5">
      <p class="text-[11px] leading-[1.5] font-light text-[#545454]">
        Taxes and shipping calculated at checkout
      </p>
      {#if lines.length > 0}
        <label for="cart-note" class="text-[11px] leading-[1.5] font-light text-[#545454]">
          Add note to your order:
        </label>
        <textarea
          id="cart-note"
          class="scrollbar-designed h-15 w-full resize-none border-[0.5px] border-[#545454] p-2 text-[11px] font-light"
          maxlength="1000"
          aria-invalid={shopCart.unsavedNote !== null}
          aria-describedby={shopCart.unsavedNote !== null ? "cart-note-error" : undefined}
          bind:value={note}
          onfocus={() => (editingNote = true)}
          onblur={async () => {
            // Stay in editing until the save lands, so the saved note never
            // replaces the draft mid-save, and a refused save keeps the text.
            if (await cartActions.setNote(note)) editingNote = false;
          }}></textarea>
        {#if shopCart.unsavedNote !== null}
          <p id="cart-note-error" class="text-[11px] leading-[1.5] font-light text-primary">
            {shopCart.noteRefusal ||
              "This note isn't saved yet. We'll try again when you check out."}
          </p>
        {/if}
      {/if}
      <CheckoutButton />
      <a href="/shop/cart" class="text-[11px] leading-[1.5] font-light text-[#545454] underline">
        View cart
      </a>
    </div>
  </div>
{/if}
