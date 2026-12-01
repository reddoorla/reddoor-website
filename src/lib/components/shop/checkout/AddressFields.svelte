<script lang="ts">
  import { US_STATES } from "$lib/shop/address";
  import type { HTMLInputAttributes } from "svelte/elements";
  import type { Address } from "$lib/shop/address";
  import CheckoutField from "./CheckoutField.svelte";
  import CheckoutSelect from "./CheckoutSelect.svelte";
  import { h3Class } from "./styles";

  /**
   * Frame Shop 5's address rows: name, phone, then "Enter your shipping
   * address", street and suite, zip and city, state and country. Reused for a
   * billing address that is not the shipping one (Shop 6 draws only the
   * checkbox; the fields behind it are ours, for Nicole's review).
   *
   * Nicole's row of Email and Phone repeats the contact email above it; one
   * email field is kept, so Phone sits alone in that row (for her review).
   */
  interface Props {
    address: Address;
    /** "shipping" or "billing": the autocomplete section and the small heading. */
    kind: "shipping" | "billing";
  }

  let { address = $bindable(), kind }: Props = $props();
  const ac = (field: string): HTMLInputAttributes["autocomplete"] =>
    `section-${kind} ${kind} ${field}` as HTMLInputAttributes["autocomplete"];
</script>

<div class="flex gap-5">
  <CheckoutField
    label="First Name"
    required
    autocomplete={ac("given-name")}
    bind:value={address.firstName}
  />
  <CheckoutField
    label="Last Name"
    required
    autocomplete={ac("family-name")}
    bind:value={address.lastName}
  />
</div>
<div class="flex gap-5">
  <CheckoutField
    label="Phone: (000) 000-0000"
    required
    type="tel"
    autocomplete={ac("tel")}
    bind:value={address.phone}
  />
  <div class="flex-1" aria-hidden="true"></div>
</div>
<h3 class={h3Class}>Enter your {kind} address</h3>
<div class="flex gap-5">
  <CheckoutField
    label="Street Address (No P.O. Box)"
    required
    autocomplete={ac("address-line1")}
    bind:value={address.address1}
  />
  <CheckoutField
    label="Apt / Floor / Suite"
    autocomplete={ac("address-line2")}
    bind:value={address.address2}
  />
</div>
<div class="flex gap-5">
  <CheckoutField
    label="Zip Code"
    required
    inputmode="numeric"
    autocomplete={ac("postal-code")}
    bind:value={address.zip}
  />
  <CheckoutField
    label="City"
    required
    autocomplete={ac("address-level2")}
    bind:value={address.city}
  />
</div>
<div class="flex gap-5">
  <CheckoutSelect
    label="State"
    required
    autocomplete={ac("address-level1")}
    options={US_STATES}
    bind:value={address.province}
  />
  <CheckoutSelect
    label="Country/Region"
    required
    autocomplete={ac("country-name")}
    options={[["United States", "United States"]]}
    bind:value={address.country}
  />
</div>
