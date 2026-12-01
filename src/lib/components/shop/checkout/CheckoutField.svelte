<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  /**
   * One of Nicole's checkout fields: a 0.5px #545454 box, 3px radius, 4px
   * padding, 11px light type, with the field's name as its placeholder
   * ("*First Name"; the asterisk marks a required one). The name is also a
   * real label. While the field is empty that label is hidden and the field
   * looks as she drew it; once something is typed the placeholder is gone, so
   * the label shows, small, on the field's top edge (review round 1: WCAG
   * 3.3.2; a departure for her review). Her placeholder grey, #BBBDBF, is
   * 1.9:1 on white; `muted` (5.0:1) stands in for it, as on the cart's Remove.
   */
  interface Props extends Omit<HTMLInputAttributes, "value"> {
    label: string;
    value?: string;
  }

  let { label, value = $bindable(""), required = false, ...rest }: Props = $props();
  const id = $props.id();
</script>

<div class="relative flex min-w-0 flex-1 flex-col">
  <label
    for={id}
    class={value
      ? "pointer-events-none absolute -top-[7px] left-1 bg-white px-0.5 text-[9px] leading-[1.2] font-light text-muted"
      : "sr-only"}
  >
    {label}
  </label>
  <input
    {id}
    {required}
    placeholder={`${required ? "*" : ""}${label}`}
    class="w-full rounded-[3px] border-[0.5px] border-[#545454] bg-white p-1 text-[11px] leading-[1.5] font-light text-[#545454] placeholder:text-muted autofill:shadow-[inset_0_0_0_100px_#fff] disabled:cursor-not-allowed disabled:opacity-50"
    bind:value
    {...rest}
  />
</div>
