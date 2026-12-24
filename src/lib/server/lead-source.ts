import { campaignFields, storablePath } from "$lib/attribution";

const MAX = 500;

/**
 * The `source` a form sent ($lib/attribution), as fields for central ingest.
 * It comes from the browser, so it is checked rather than trusted, and a bad
 * one is dropped: a visitor cannot fix it.
 *
 * `extra` is nested on purpose. Ingest's spam score reads every top-level
 * string in `extra` as something the visitor typed, and there a referrer would
 * count as a pasted link.
 *
 * `pageUrl` is the page the form was sent from. Its campaign fields are the
 * fallback when the browser remembered none, or has no JavaScript.
 */
export function leadSource(
  raw: unknown,
  pageUrl: string,
): { utm?: string; extra: { source?: { landingPage?: string; referrer?: string } } } {
  const sent = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.length <= MAX ? v : "");

  let pageQuery = "";
  try {
    pageQuery = new URL(pageUrl).search;
  } catch {
    // Not a URL: no fallback.
  }
  // Not length-checked first: campaignFields sets its own bound, by whole fields.
  const utm =
    campaignFields(typeof sent.utm === "string" ? sent.utm : "") || campaignFields(pageQuery);

  const path = str(sent.landingPage);
  const landingPage = /^\/(?!\/)[^\s?#]*$/.test(path) ? storablePath(path) : undefined;
  let referrer: string | undefined;
  try {
    const from = new URL(str(sent.referrer));
    if (/^https?:$/.test(from.protocol)) referrer = from.origin;
  } catch {
    // None, or not a URL.
  }
  return {
    ...(utm ? { utm } : {}),
    extra:
      landingPage || referrer
        ? {
            source: {
              ...(landingPage ? { landingPage } : {}),
              ...(referrer ? { referrer } : {}),
            },
          }
        : {},
  };
}
