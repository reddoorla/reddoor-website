<script lang="ts">
  import type { Snippet } from "svelte";
  import { h2Class } from "./styles";

  /**
   * One block of the review frames (Shop 7 and 9): a 16px heading, an "edit"
   * link on the right where Nicole drew one, and the lines under it. Her
   * "edit" is #BBBDBF, 1.9:1 on white; `muted` stands in for it.
   */
  interface Props {
    title: string;
    /** Where "edit" goes; no link when absent. */
    editHref?: string;
    children: Snippet;
  }

  let { title, editHref, children }: Props = $props();
  const headingId = $props.id();
</script>

<section class="flex flex-col gap-1.25" aria-labelledby={headingId}>
  <div class="flex items-center justify-between">
    <h2 class={h2Class} id={headingId}>{title}</h2>
    {#if editHref}
      <a
        href={editHref}
        class="text-[11px] leading-[1.5] font-light tracking-[0.33px] text-muted uppercase hover:text-primary"
        aria-label={`Edit ${title.toLowerCase()}`}
      >
        Edit
      </a>
    {/if}
  </div>
  <div class="flex flex-col gap-1.25 text-[11px] leading-[1.5] font-light text-[#545454]">
    {@render children()}
  </div>
</section>
