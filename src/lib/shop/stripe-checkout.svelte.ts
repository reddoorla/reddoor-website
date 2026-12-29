// The browser's side of paying with Stripe (P1-139), on our own payment page.
// It asks our server for a Checkout Session (POST /api/shop/checkout, which
// prices the cart from Stripe), loads Stripe.js from Stripe (it can't be
// bundled), and mounts Stripe's payment fields into Nicole's payment frame:
// the Express Checkout Element (Apple Pay, Google Pay, Link) and the Payment
// Element (cards, and Link for a returning buyer). The email and addresses
// come from her own fields and are handed to the session; Place Order is
// `actions.confirm()`, which sends the buyer to our thank-you page.
//
// Stripe's names are from its Stripe.js reference for `ui_mode: "elements"`
// (docs.stripe.com/js/custom_checkout, read 2026-12-07). Nothing here runs
// unless the shop is on Stripe: without keys the payment page never imports
// anything from Stripe and draws Nicole's greyed-out fields instead.

import { STRIPE_JS_URL } from "./stripe-js";
import type { Address } from "./address";

/* eslint-disable @typescript-eslint/no-explicit-any -- Stripe.js has no types in this repo */
type Any = any;

declare global {
  interface Window {
    Stripe?: (publishableKey: string) => Any;
  }
}

export interface StripeTotals {
  shipping: string | null;
  tax: string | null;
  total: string;
}

export const stripeCheckout: {
  status: "idle" | "loading" | "ready" | "failed";
  /** Something the visitor should read: a failure to start, or a declined card. */
  error: string;
  totals: StripeTotals | null;
  /** Stripe's own word that the order can be placed now. */
  canConfirm: boolean;
  confirming: boolean;
} = $state({ status: "idle", error: "", totals: null, canConfirm: false, confirming: false });

let checkout: Any = null;
let actions: Any = null;
/** Bumped on every start and stop, so a slow start that was abandoned does nothing. */
let generation = 0;

let stripeJs: Promise<NonNullable<Window["Stripe"]>> | null = null;

/**
 * Loads Stripe.js once; it must come from js.stripe.com, never a bundle. A
 * failed load (a blocker, a dropped connection) removes its script, so Try
 * again loads it afresh rather than waiting on events that already fired.
 */
function loadStripeJs(): Promise<NonNullable<Window["Stripe"]>> {
  if (window.Stripe) return Promise.resolve(window.Stripe);
  stripeJs ??= new Promise<NonNullable<Window["Stripe"]>>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = (message: string) => {
      script.remove();
      stripeJs = null;
      reject(new Error(message));
    };
    script.addEventListener("load", () =>
      window.Stripe ? resolve(window.Stripe) : fail("Stripe.js did not load"),
    );
    script.addEventListener("error", () => fail("Stripe.js could not be loaded"));
    script.src = STRIPE_JS_URL;
    script.async = true;
    document.head.append(script);
  });
  return stripeJs;
}

function readTotals(session: Any): StripeTotals | null {
  const t = session?.total;
  if (!t) return null;
  // Stripe requires the page to show the total it computed (confirm throws
  // otherwise), so these strings are Stripe's own, formatted by Stripe.
  // A figure Stripe hasn't worked out yet (no address yet) stays null, and
  // the summary shows its "—" for it rather than a blank (review round 4).
  const amount = (a: Any) => (typeof a?.amount === "string" && a.amount ? a.amount : null);
  const total = amount(t.total);
  if (!total) return null;
  return {
    shipping: amount(t.shippingRate),
    tax: amount(t.taxExclusive),
    total,
  };
}

const FAILED = "Payment couldn't be started. Please try again.";
const NOT_COMPLETED = "Your payment couldn't be completed. Please try again.";
// On the review step, which has no Try again: going back and pressing Review
// Order hands the details over afresh.
const NOT_SAVED = "Your details couldn't be saved. Please go back and press Review Order again.";

/** Our own server's message for a failed start: written for the buyer, shown as it is. */
class ServerMessage extends Error {}

/**
 * What the buyer reads for a thrown error. Stripe's and the network's texts can
 * carry account detail (a key's id, a dashboard link), so they go to the
 * console and the buyer gets the plain line.
 */
function visible(err: unknown, plain: string): string {
  if (err instanceof ServerMessage && err.message) return err.message;
  console.error(err);
  return plain;
}

/**
 * The buyer's name, email and billing address come from Nicole's fields and
 * are passed to `confirm()`, so the Payment Element must not collect them as
 * well. In test mode on 12-08 Stripe refused the confirm otherwise: "You
 * passed billingAddress.name to confirm(), but Payment Element may also be
 * collecting this field. To avoid double collecting billing details, pass
 * fields.billingDetails.name=never when creating the Payment Element."
 * (reddoorla/reddoor-website#432).
 */
export const PAYMENT_ELEMENT_OPTIONS = {
  fields: { billingDetails: { name: "never", email: "never", address: "never" } },
} as const;

/**
 * Starts a session for this cart and mounts Stripe's fields into the two
 * elements given. Safe to call again (a retry): the last call wins.
 */
export async function startStripeCheckout(
  cartId: string,
  mounts: { payment: HTMLElement; express: HTMLElement },
  /**
   * Asked once the session is ready: the details to hand it when the review
   * step is showing by then (a restart, or Review Order pressed while it
   * loaded), or null on the payment step (review rounds 1 and 2).
   */
  detailsNow: () => CheckoutDetails | null,
): Promise<void> {
  const mine = ++generation;
  stopStripeCheckout(false);
  Object.assign(stripeCheckout, { status: "loading", error: "", totals: null, canConfirm: false });
  try {
    const res = await fetch("/api/shop/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cartId }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || typeof data?.clientSecret !== "string") {
      if (data?.error?.message) throw new ServerMessage(data.error.message);
      throw new Error(`/api/shop/checkout answered ${res.status} with no message`);
    }
    const Stripe = await loadStripeJs();
    if (mine !== generation) return;
    const stripe = Stripe(data.publishableKey);
    const instance = stripe.initCheckoutElementsSdk({
      clientSecret: data.clientSecret,
      elementsOptions: {
        appearance: {
          theme: "flat",
          variables: {
            colorPrimary: "#545454",
            colorText: "#545454",
            fontFamily: "system-ui, sans-serif",
            borderRadius: "4px",
          },
        },
      },
    });
    const loaded = await instance.loadActions();
    if (mine !== generation) {
      instance.destroy?.();
      return;
    }
    if (loaded?.type !== "success") {
      instance.destroy?.();
      throw new Error(loaded?.error?.message || FAILED);
    }
    checkout = instance;
    actions = loaded.actions;
    checkout.on("change", (session: Any) => {
      if (mine !== generation) return;
      stripeCheckout.totals = readTotals(session);
      stripeCheckout.canConfirm = !!session?.canConfirm;
    });
    const session = actions.getSession();
    stripeCheckout.totals = readTotals(session);
    stripeCheckout.canConfirm = !!session?.canConfirm;

    checkout.createPaymentElement(PAYMENT_ELEMENT_OPTIONS).mount(mounts.payment);
    const express = checkout.createExpressCheckoutElement();
    // A wallet collects its own email and addresses, and confirms here.
    // Stripe.js doesn't await this handler, so it settles every path itself:
    // a wallet sheet left unsettled spins, and a throw would go unseen
    // (review round 4). It confirms only the session it was mounted for.
    const sessionActions = actions;
    express.on("confirm", async (event: Any) => {
      if (stripeCheckout.confirming || mine !== generation) {
        event.paymentFailed?.({ reason: "fail" });
        return;
      }
      stripeCheckout.confirming = true;
      stripeCheckout.error = "";
      try {
        const result = await sessionActions.confirm({ expressCheckoutConfirmEvent: event });
        if (result?.type === "error" && mine === generation) {
          stripeCheckout.error = result.error?.message || NOT_COMPLETED;
        }
      } catch (err) {
        event.paymentFailed?.({ reason: "fail" });
        if (mine === generation) stripeCheckout.error = visible(err, NOT_COMPLETED);
      } finally {
        stripeCheckout.confirming = false;
      }
    });
    express.mount(mounts.express);
    stripeCheckout.status = "ready";
    const details = detailsNow();
    if (details) await sendStripeDetails(details);
  } catch (err) {
    if (mine !== generation) return;
    // A throw after the session was kept (a mount failing) must not leave
    // Place Order live against a half-mounted session (review round 3).
    stopStripeCheckout(false);
    stripeCheckout.canConfirm = false;
    stripeCheckout.status = "failed";
    stripeCheckout.error = visible(err, FAILED);
  }
}

/** Unmounts on leaving the payment page; a later visit starts afresh. */
export function stopStripeCheckout(bump = true) {
  if (bump) generation += 1;
  try {
    checkout?.destroy?.();
  } catch {
    // Already gone with the page.
  }
  checkout = null;
  actions = null;
}

function stripeAddress(a: Address) {
  return {
    name: [a.firstName, a.lastName]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(" "),
    address: {
      line1: a.address1.trim(),
      line2: a.address2.trim() || null,
      city: a.city.trim(),
      state: a.province.trim(),
      postal_code: a.zip.trim(),
      // The shop ships to the United States only (the session says so too).
      country: "US",
    },
  };
}

export interface CheckoutDetails {
  email: string;
  shipping: Address;
  /** Null when billing is the shipping address. */
  billing: Address | null;
}

/**
 * Hands Nicole's fields to the session when the visitor moves on to review,
 * as Stripe advises for "a distinct address collection step before
 * confirmation": the session can't be confirmed (`canConfirm`) until it has
 * an email, and Link needs the email to recognise a returning buyer.
 */
export async function sendStripeDetails(details: CheckoutDetails): Promise<void> {
  // The session these are for: a restart between the calls leaves them to
  // the new session's own start (review round 2).
  const a = actions;
  const mine = generation;
  if (!a) return;
  // A message from the last try goes: this is the retry it asked for.
  stripeCheckout.error = "";
  const shippingAddress = stripeAddress(details.shipping);
  const steps = [
    () => a.updateEmail(details.email.trim()),
    () => a.updateShippingAddress(shippingAddress),
    () =>
      a.updateBillingAddress(details.billing ? stripeAddress(details.billing) : shippingAddress),
  ];
  try {
    for (const step of steps) {
      const result = await step();
      if (mine !== generation) return;
      // Stripe's reference doesn't show what these return; an error is shown if one says so.
      if (result?.type === "error") stripeCheckout.error = result.error?.message || NOT_SAVED;
    }
  } catch (err) {
    if (mine !== generation) return;
    stripeCheckout.error = visible(err, NOT_SAVED);
  }
}

/**
 * Places the order with what the visitor typed on Nicole's pages. Stripe
 * sends the buyer to the thank-you page when it works; a message comes back
 * when it doesn't (a declined card, a missing field).
 */
export async function placeStripeOrder(details: CheckoutDetails): Promise<boolean> {
  if (!actions || stripeCheckout.confirming) return false;
  stripeCheckout.confirming = true;
  stripeCheckout.error = "";
  try {
    const shippingAddress = stripeAddress(details.shipping);
    const result = await actions.confirm({
      email: details.email.trim(),
      shippingAddress,
      billingAddress: details.billing ? stripeAddress(details.billing) : shippingAddress,
    });
    // Reached only when confirming failed at once; success leaves the page.
    if (result?.type === "error") {
      stripeCheckout.error = result.error?.message || NOT_COMPLETED;
      return false;
    }
    return true;
  } catch (err) {
    stripeCheckout.error = visible(err, NOT_COMPLETED);
    return false;
  } finally {
    stripeCheckout.confirming = false;
  }
}
