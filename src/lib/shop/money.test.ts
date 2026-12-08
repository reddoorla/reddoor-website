import { describe, expect, it } from "vitest";
import { formatMoney, formatAmount, sumMoney, timesMoney, toCents, fromCents } from "./money";

describe("money", () => {
  it("reads Shopify's decimal strings as dollars, not cents", () => {
    expect(toCents({ amount: "20.0", currencyCode: "USD" })).toBe(2000);
    expect(toCents({ amount: "4.5", currencyCode: "USD" })).toBe(450);
    expect(toCents({ amount: "0.07", currencyCode: "USD" })).toBe(7);
    expect(toCents({ amount: "1250", currencyCode: "USD" })).toBe(125000);
    // Past two places, half rounds up, without float error ("0.145" * 100 is 14.499…).
    expect(toCents({ amount: "0.145", currencyCode: "USD" })).toBe(15);
    expect(toCents({ amount: "0.285", currencyCode: "USD" })).toBe(29);
    expect(toCents({ amount: "19.999", currencyCode: "USD" })).toBe(2000);
    expect(toCents({ amount: "-0.145", currencyCode: "USD" })).toBe(-15);
  });

  it("prints a price the way the frames do", () => {
    expect(formatMoney({ amount: "20.0", currencyCode: "USD" })).toBe("$20.00 USD");
    expect(formatAmount({ amount: "1250.5", currencyCode: "USD" })).toBe("$1,250.50");
  });

  it("adds and multiplies without float drift", () => {
    const a = { amount: "0.1", currencyCode: "USD" };
    const b = { amount: "0.2", currencyCode: "USD" };
    expect(sumMoney([a, b], "USD")).toEqual({ amount: "0.30", currencyCode: "USD" });
    expect(timesMoney({ amount: "19.99", currencyCode: "USD" }, 3)).toEqual({
      amount: "59.97",
      currencyCode: "USD",
    });
    expect(fromCents(5, "USD")).toEqual({ amount: "0.05", currencyCode: "USD" });
  });

  it("refuses an amount that is not a decimal number", () => {
    expect(() => toCents({ amount: "twenty", currencyCode: "USD" })).toThrow();
  });
});
