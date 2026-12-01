<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  /**
   * One of Nicole's checkout fields: a 0.5px #545454 box, 3px radius, 4px
   * padding, 11px light type, with the field's name as its placeholder
   * ("*First Name"; the asterisk marks a required one). The name is also a
   * real label, hidden, because a placeholder is gone once something is
   * typed. Her placeholder grey, #BBBDBF, is 1.9:1 on white; `muted`
   * (5.0:1) stands in for it, as on the cart's Remove.
   */
  interface Props extends Omit<HTMLInputAttributes, "value"> {
    label: string;
    value?: string;
  }

  let { label, value = $bindable(""), required = false, ...rest }: Props = $props();
  const id = $props.id();
</script>

<div class="flex min-w-0 flex-1 flex-col">
  <label for={id} class="sr-only">{label}{required ? " (required)" : ""}</label>
  <input
    {id}
    {required}
    placeholder={`${required ? "*" : ""}${label}`}
    class="w-full rounded-[3px] border-[0.5px] border-[#545454] bg-white p-1 text-[11px] leading-[1.5] font-light text-[#545454] placeholder:text-muted disabled:cursor-not-allowed disabled:opacity-50"
    bind:value
    {...rest}
  />
</div>
