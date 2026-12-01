import { describe, expect, it } from "vitest";
import { addressLines, emptyAddress, fullName } from "./address";

describe("addressLines", () => {
  it("prints street, then city, state and zip, then country, as the review frames do", () => {
    const a = {
      ...emptyAddress(),
      address1: "208 East Franklin Avenue",
      address2: "Suite 2",
      city: "El Segundo",
      province: "CA",
      zip: "90245",
    };
    expect(addressLines(a)).toEqual([
      "208 East Franklin Avenue, Suite 2",
      "El Segundo, CA 90245",
      "United States",
    ]);
  });

  it("is empty when nothing was typed, so the page can say so instead of printing a lone country", () => {
    expect(addressLines(emptyAddress())).toEqual([]);
  });

  it("leaves out the parts not given", () => {
    expect(addressLines({ ...emptyAddress(), city: "El Segundo" })).toEqual([
      "El Segundo",
      "United States",
    ]);
  });
});

describe("fullName", () => {
  it("joins the names given, trimmed", () => {
    expect(fullName({ ...emptyAddress(), firstName: " Nicole ", lastName: "Bella" })).toBe(
      "Nicole Bella",
    );
    expect(fullName({ ...emptyAddress(), lastName: "Bella" })).toBe("Bella");
    expect(fullName(emptyAddress())).toBe("");
  });
});
