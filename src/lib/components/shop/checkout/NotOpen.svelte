<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * The line that says a greyed-out part of checkout is not connected yet,
   * in the frames' 11px type, the way the cart's "isn't open yet" used to.
   */
  let { id, children }: { id?: string; children: Snippet } = $props();
</script>

<p {id} class="text-[11px] leading-[1.5] font-light text-[#545454]" data-not-open>
  {@render children()}
</p>
