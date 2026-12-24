import { campaignFields } from "$lib/attribution";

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
  const utm = campaignFields(str(sent.utm)) || campaignFields(pageQuery);

  const landingPage = /^\/[^\s?#]*$/.test(str(sent.landingPage)) ? str(sent.landingPage) : "";
  const referrer = /^https?:\/\/[^\s?#]+$/.test(str(sent.referrer)) ? str(sent.referrer) : "";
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
