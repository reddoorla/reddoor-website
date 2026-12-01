<script lang="ts">
  /**
   * Nicole's stepper: two 25px squares on #F3F5F1 either side of the number.
   * The site had no form inputs to copy, so this is new, in the kit's thin
   * Pragmatica. `label` names what is being counted, for screen readers.
   *
   * The buttons are never `disabled`: a browser drops focus from a button that
   * becomes disabled, so a keyboard user reaching the minimum or the maximum
   * would land on <body>. At a limit they are `aria-disabled`, and the click is
   * ignored instead. Presses while the cart saves are queued by the cart.
   */
  interface Props {
    value: number;
    label: string;
    min?: number;
    max?: number;
    disabled?: boolean;
    /** Speak the number when it changes. Off in the cart, which announces itself. */
    live?: boolean;
    onchange: (value: number) => void;
  }

  let {
    value,
    label,
    min = 1,
    max = 99,
    disabled = false,
    live = true,
    onchange,
  }: Props = $props();

  const canDown = $derived(!disabled && value > min);
  const canUp = $derived(!disabled && value < max);
</script>

<div class="flex items-center gap-0.5" role="group" aria-label={label}>
  <button
    type="button"
    class="flex size-6.25 items-center justify-center bg-[#F3F5F1] text-[17.76px] leading-none font-light text-[#545454] transition-opacity hover:opacity-70 aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
    aria-label="Decrease quantity"
    aria-disabled={!canDown}
    onclick={() => canDown && onchange(value - 1)}
  >
    &ndash;
  </button>
  <span
    class="w-12.5 text-center text-[11px] leading-[1.5] font-light text-[#545454]"
    aria-live={live ? "polite" : undefined}
    data-quantity
  >
    {value}
  </span>
  <button
    type="button"
    class="flex size-6.25 items-center justify-center bg-[#F3F5F1] text-[17.76px] leading-none font-light text-[#545454] transition-opacity hover:opacity-70 aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
    aria-label="Increase quantity"
    aria-disabled={!canUp}
    onclick={() => canUp && onchange(value + 1)}
  >
    +
  </button>
</div>
