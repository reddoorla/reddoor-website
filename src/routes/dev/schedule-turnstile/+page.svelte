<script lang="ts">
  import SchedulePage from "$lib/components/funnel/SchedulePage.svelte";
  import { DEFAULT_FUNNEL_COPY } from "$lib/funnel-copy/copy";

  /** /schedule with a sitekey, for the smoke tests: the suite runs with none
   *  set. The key is Cloudflare's published always-passes test key. */
</script>

<SchedulePage copy={DEFAULT_FUNNEL_COPY} turnstileSiteKey="1x00000000000000000000AA" />
