<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import ShopHeader from "$lib/components/shop/ShopHeader.svelte";
  import { redButton } from "./styles";
  import { cartActions, shopCart } from "$lib/shop/cart.svelte";

  /**
   * The frame every checkout page shares (Nicole's Shop 5 to 9): the shop's
   * header bar, a 500px column of order details and the 240px order column
   * beside it, centred; stacked on a phone, order column last, as on the cart
   * page. An empty cart has nothing to check out, so it says so instead.
   *
   * A state the frames do not draw (review round 1): a cart the shop could
   * not read says so, with a way to try again, rather than "Loading…" for
   * good. With Stripe connected these pages are the real checkout (P1-139);
   * without it they are the design walk-through, every integration greyed.
   */
  interface Props {
    /** Shop 9's column to the left: Return to Shopping. */
    lead?: Snippet;
    children: Snippet;
    /** Required on the cart's own pages; a standalone page may have none. */
    summary?: Snippet;
    /**
     * A thank-you page with Stripe's answer (P1-139): Stripe's record of the
     * order, not the cart, or word that no order was placed.
     */
    standalone?: boolean;
    /** False hides the header's cart (#431); see ShopHeader. */
    headerCart?: boolean;
  }

  let { lead, children, summary, standalone = false, headerCart = true }: Props = $props();

  const lines = $derived(shopCart.cart?.lines ?? []);

  // A failed read, and the visitor's retries of it (review round 3). The
  // failure shows while no read is under way, or through a retry the visitor
  // asked for: a stale failure never stands in for the "Loading" of a fresh
  // read. Its message is the last failure's, kept through the retry, and
  // re-mounted (so re-announced) only when a retry fails again. A retry that
  // works hands focus to the page's heading, where the button was.
  const FALLBACK = "Your cart couldn't be read. Please try again.";
  let retrying = $state(false);
  let attempt = $state(0);
  // The message a retry started from: the read clears the cart's message while
  // it runs, and the failure's own text must stay on screen until it ends (#416).
  let lastMessage = $state(FALLBACK);
  const failMessage = $derived(retrying ? lastMessage : shopCart.error || FALLBACK);

  let section: HTMLElement | undefined = $state();
  let tryButton: HTMLButtonElement | undefined = $state();

  async function retry() {
    if (retrying) return;
    lastMessage = failMessage;
    retrying = true;
    await cartActions.load();
    // Focus moves only from Try again, and only on this page: a visitor who
    // went elsewhere during the read, or left the page, keeps their place
    // (review round 4).
    const active = document.activeElement;
    const hadFocus = !active || active === document.body || active === tryButton;
    retrying = false;
    if (shopCart.loadFailed) {
      attempt += 1;
      return;
    }
    await tick();
    if (!hadFocus || !section?.isConnected) return;
    const heading = section.querySelector<HTMLElement>("h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }
</script>

<ShopHeader variant="bar" cart={headerCart} />

<section
  class="mx-auto flex max-w-[1440px] flex-col gap-10 px-6 pt-6 pb-24 md:px-20 md:pt-8.5 lg:flex-row lg:justify-center lg:gap-5"
  data-checkout-page
  bind:this={section}
>
  {#if lead}
    <div class="flex lg:w-59.5 lg:shrink-0">{@render lead()}</div>
  {/if}
  {#if standalone}
    <div class="flex w-full min-w-0 flex-col gap-5 lg:w-125 lg:shrink-0">
      {@render children()}
    </div>
    {@render summary?.()}
  {:else if shopCart.loadFailed && (!shopCart.loaded || retrying)}
    <!-- Stays up through a retry, so Try again keeps focus; aria-disabled,
         not disabled, for the same reason (review rounds 2 and 3). -->
    <div class="flex w-full flex-col items-start gap-4 lg:w-125" data-checkout-unreachable>
      <h1 class="font-serif text-[30px] leading-[1.25] font-normal text-primary">Order Details</h1>
      {#key attempt}
        <p role="alert" class="text-[16px] leading-[1.5] font-light text-primary">
          {failMessage}
        </p>
      {/key}
      <button
        type="button"
        class="{redButton} aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent aria-disabled:hover:text-primary aria-disabled:active:bg-transparent"
        aria-disabled={retrying}
        bind:this={tryButton}
        onclick={retry}
      >
        {retrying ? "Trying again…" : "Try again"}
      </button>
    </div>
  {:else if !shopCart.loaded || (shopCart.busy && !shopCart.cart)}
    <div class="flex w-full flex-col gap-5 lg:w-125">
      <p class="text-[16px] leading-[1.5] font-light text-[#545454]">Loading your order…</p>
    </div>
  {:else if lines.length === 0}
    <div class="flex w-full flex-col items-start gap-4 lg:w-125" data-checkout-empty>
      <h1 class="font-serif text-[30px] leading-[1.25] font-normal text-primary">Order Details</h1>
      <p class="text-[16px] leading-[1.5] font-light text-[#545454]">
        Your cart is empty, so there is nothing to check out.
      </p>
      <a
        href="/shop"
        class="rounded-[4px] border border-primary px-3.75 py-2.5 text-[14px] font-light tracking-wide text-primary transition-all hover:bg-primary hover:text-white"
      >
        Continue shopping
      </a>
    </div>
  {:else}
    <div class="flex w-full min-w-0 flex-col gap-5 lg:w-125 lg:shrink-0">
      {@render children()}
    </div>
    {@render summary?.()}
  {/if}
</section>
