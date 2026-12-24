<script lang="ts">
  import { page } from "$app/state";
  import { canonicalUrl } from "$lib/indexing";
  import { SITE_URL } from "$lib/site";

  // A page's own `meta_robots` wins. Otherwise only a build that is not
  // production says noindex (src/lib/indexing.ts).
  const robots = $derived(
    page.data.meta_robots || (import.meta.env.VITE_NOINDEX ? "noindex" : undefined),
  );
  // Pages that ask to stay out of search, and errors, name no address. The audit
  // pages ask with a tag of their own; the dev pages are not public.
  const canonical = $derived(
    page.status < 400 && !page.data.meta_robots && !/^\/(audit|dev)\//.test(page.url.pathname)
      ? canonicalUrl(SITE_URL, page.url.pathname)
      : undefined,
  );
</script>

<svelte:head>
  {#if canonical}
    <link rel="canonical" href={canonical} />
  {/if}
  <!-- The appointment routes carry a bearer id in the path, so they set their own
       meta_robots, and meta_referrer in the layout: a leaked id is a booking
       someone else can move or cancel. -->
  {#if robots}
    <meta name="robots" content={robots} />
  {/if}
</svelte:head>
