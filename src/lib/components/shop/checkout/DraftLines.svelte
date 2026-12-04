<script lang="ts">
  /** Lines of what the visitor typed, or a note that nothing was, in the frames' 11px type. */
  let { lines, empty = "Not entered yet." }: { lines: string[]; empty?: string } = $props();
</script>

<p class="text-[11px] leading-[1.5] font-light text-[#545454]">
  {#if lines.length}
    {#each lines as text, i (i)}{#if i > 0}<br />{/if}{text}{/each}
  {:else}
    <span class="text-muted">{empty}</span>
  {/if}
</p>
