<script lang="ts">
  import type { HTMLSelectAttributes } from "svelte/elements";
  import arrow from "$lib/assets/icons/shop/select-arrow.svg";

  /** Nicole's State and Country/Region fields: a field with a small arrow (frame Shop 5). */
  interface Props {
    label: string;
    value?: string;
    required?: boolean;
    autocomplete?: HTMLSelectAttributes["autocomplete"];
    options: readonly (readonly [string, string])[];
  }

  let { label, value = $bindable(""), required = false, autocomplete, options }: Props = $props();
  const id = $props.id();
</script>

<div class="relative flex min-w-0 flex-1 flex-col">
  <!-- Hidden until a choice is made, then on the top edge, as CheckoutField's. -->
  <label
    for={id}
    class={value
      ? "pointer-events-none absolute -top-[7px] left-1 bg-white px-0.5 text-[9px] leading-[1.2] font-light text-muted z-10"
      : "sr-only"}
  >
    {label}
  </label>
  <select
    {id}
    {required}
    {autocomplete}
    class="w-full appearance-none rounded-[3px] border-[0.5px] border-[#545454] bg-white p-1 pr-6 text-[11px] leading-[1.5] font-light {value
      ? 'text-[#545454]'
      : 'text-muted'}"
    bind:value
  >
    <option value="" disabled>{required ? "*" : ""}{label}</option>
    {#each options as [v, text] (v)}
      <option value={v}>{text}</option>
    {/each}
  </select>
  <!-- Nicole's arrow (np_arrow, a left chevron), turned -90deg to point down as in her frame. -->
  <img
    src={arrow}
    alt=""
    width="10"
    height="10"
    class="pointer-events-none absolute top-1/2 right-1.5 size-2.5 -translate-y-1/2 -rotate-90"
  />
</div>
