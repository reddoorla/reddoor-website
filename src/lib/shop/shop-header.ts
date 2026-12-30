import type { Component } from "svelte";

type Variant = "overlay" | "bar";

/**
 * The header the root layout draws, from the page data the shop's loads set.
 * No cart where the page says so: a buyer who may already have paid must not be
 * led back to it (#431).
 */
export function shopHeaderFrom(data: Record<string, unknown>) {
  if (!data.shopHeader) return null;
  return {
    Header: data.shopHeader as Component<{ variant: Variant; cart: boolean }>,
    variant: (data.shopHeaderVariant ?? "bar") as Variant,
    cart: data.shopHeaderCart !== false,
  };
}
