import type { Money } from "./types";

// Shopify sends money as a decimal string in major units ("20.0" is $20), never
// as cents. Arithmetic runs on integer cents so 0.1 + 0.2 stays 0.30.

const DECIMAL = /^-?\d+(\.\d+)?$/;

export function toCents(money: Money): number {
  const { amount } = money;
  if (!DECIMAL.test(amount)) throw new Error(`Not a decimal amount: ${JSON.stringify(amount)}`);
  const [whole, frac = ""] = amount.replace("-", "").split(".");
  // Integers only: the first two decimals are cents, the third rounds half up.
  const digits = (frac + "000").slice(0, 3);
  const cents = Number(whole) * 100 + Number(digits.slice(0, 2)) + (Number(digits[2]) >= 5 ? 1 : 0);
  return amount.startsWith("-") ? -cents : cents;
}

export function fromCents(cents: number, currencyCode: string): Money {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return {
    amount: `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`,
    currencyCode,
  };
}

export function sumMoney(values: Money[], currencyCode: string): Money {
  return fromCents(
    values.reduce((total, m) => total + toCents(m), 0),
    currencyCode,
  );
}

export function timesMoney(money: Money, quantity: number): Money {
  return fromCents(toCents(money) * quantity, money.currencyCode);
}

/** "$1,250.50": the summary's figures. */
export function formatAmount(money: Money): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: money.currencyCode,
  }).format(toCents(money) / 100);
}

/** "$20.00 USD": a price under a product, as Nicole's frames print it. */
export function formatMoney(money: Money): string {
  return `${formatAmount(money)} ${money.currencyCode}`;
}
