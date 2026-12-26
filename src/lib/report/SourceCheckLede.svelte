<script lang="ts">
  import { sourceCheckHasStatements, type ReportView } from "./model";

  // The one paragraph above SourceCheck. Its own component so that a test can
  // render the conditional it sits inside without the rest of the report: a
  // source-text assertion is blind to which way round a condition is, and every
  // one that guarded this paragraph passed with it inverted. It is not here to
  // be reused.
  //
  // What it promises is specific: statements were taken apart, and each one
  // sorted by where it came from. That is only true when there IS a statement,
  // so it asks `sourceCheckHasStatements` and not the weaker "an answer was
  // read" — with which it printed directly above SourceCheck's own "could not
  // pull a checkable statement out of them".

  let { view }: { view: ReportView } = $props();

  const who = $derived(view.businessName ?? "your business");
</script>

{#if sourceCheckHasStatements(view)}
  <p class="type-lede m-0 text-black">
    We asked an AI assistant about {who} and took its answer apart statement by statement. Each one is
    sorted by where it came from — not by whether it is true. We cannot know that; you can.
  </p>
{/if}
