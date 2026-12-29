import { defineEnvVars } from "@sveltejs/kit/env";

// Kit 3 exposes ONLY the variables declared here, through `$app/env/private`
// and `$app/env/public`. `$env/dynamic/*` still resolves, but it is now a view
// of this same list: with no src/env.ts, `env.FORMS_INGEST_URL` is undefined
// even when Netlify sets it. The build says so in a warning ("will always be
// undefined"), and nothing fails, so a variable read anywhere in src/ and
// missing from this file is a form, a booking or a report that silently stops
// working. scripts/kit-config.test.ts fails on an undeclared read. Every one is
// optional: unset is a real state (dev, CI, a deploy context without it), and
// each reader already handles it.
const optional = (value: string | undefined) => value;

export const variables = defineEnvVars({
  FORMS_INGEST_URL: {
    schema: optional,
    description: "Central form-ingest endpoint the contact, inquiry and booking forms post to.",
  },
  FORMS_INGEST_TOKEN: {
    schema: optional,
    description: "Bearer token for the central form-ingest endpoint.",
  },
  PUBLIC_TURNSTILE_SITE_KEY: {
    public: true,
    schema: optional,
    description: "Cloudflare Turnstile sitekey; unset renders no widget.",
  },
  CRM_FUNNEL_ACTIVE_TOKEN: {
    schema: optional,
    description:
      "GoHighLevel token for the funnel: slots, booking, appointments, email preferences.",
  },
  PROSPECT_REPORT_URL: {
    schema: optional,
    description: "Base URL the /audit/[token] reports are read from.",
  },
  PROSPECT_EDIT_TOKEN: {
    schema: optional,
    description: "Token for writing audit report edits upstream.",
  },
  REPORT_EDIT_KEY: {
    schema: optional,
    description: "Key that unlocks /audit/[token]/edit and /api/audit-edit.",
  },
  MEETING_OUTCOME_KEY: {
    schema: optional,
    description: "Key that unlocks /api/meeting-outcome.",
  },
  FUNNEL_COPY_BUILTIN: {
    schema: optional,
    description:
      'Set to "1" by the Playwright smoke suite only: the booking funnel renders its built-in copy, whatever is published in Prismic.',
  },
  META_CAPI_ACCESS_TOKEN: {
    schema: optional,
    description:
      "Meta Conversions API token for the MedTech pixel (Events Manager > pixel > Settings > Conversions API); unset sends no server events. Set it for Netlify's Production context only.",
  },
  META_CAPI_TEST_EVENT_CODE: {
    schema: optional,
    description:
      "Meta Test Events code; set only while checking server events in Events Manager, then remove.",
  },
  STRIPE_SECRET_KEY: {
    schema: optional,
    description:
      "The shop's Stripe secret key (sk_live_… or sk_test_…). Server-side only. The shop runs on Stripe once this, STRIPE_PUBLISHABLE_KEY and STRIPE_SHIPPING_RATE are all set; with any of the three unset it serves its placeholder products and checkout says it is not open yet. On Stripe, the shop lists only Products whose metadata has shop = \"true\"; the account's other Products never appear.",
  },
  STRIPE_PUBLISHABLE_KEY: {
    schema: optional,
    description:
      "The Stripe publishable key (pk_live_… or pk_test_…) that loads Stripe's payment fields on the checkout's payment step. Not secret; handed to the page by the server only when the shop is on Stripe.",
  },
  STRIPE_SHIPPING_RATE: {
    schema: optional,
    description:
      "The id (shr_…) of the Stripe Shipping Rate charged once per order: the shop's flat rate.",
  },
  STRIPE_WEBHOOK_SECRET: {
    schema: optional,
    description:
      "The signing secret (whsec_…) of the Stripe webhook endpoint /api/shop/stripe-webhook. Unset, the endpoint refuses every delivery.",
  },
  RESEND_API_KEY: {
    schema: optional,
    description:
      "Resend API key (re_…) for the emails that tell info@reddoorla.com a shop order is paid, or that a website lead failed somewhere. Server-side only. Unset, neither is sent.",
  },
  STRIPE_AUTOMATIC_TAX: {
    schema: optional,
    description:
      'Set to "on" to turn on Stripe Tax for checkout (0.5% a sale, and it needs a tax registration in Stripe). Unset, no tax is charged.',
  },
  SHOPIFY_STORE_DOMAIN: {
    schema: optional,
    description:
      'Unused since the shop moved to Stripe (P1-139): the Shopify store, like "reddoor.myshopify.com", for the Shopify adapter kept in the code.',
  },
  SHOPIFY_STOREFRONT_TOKEN: {
    schema: optional,
    description:
      "Unused since the shop moved to Stripe (P1-139): a private Storefront API token for the Shopify adapter kept in the code.",
  },
  PRISMIC_HIDDEN_CONTENT: {
    schema: optional,
    description: 'Set to "show" on the staging site to show hide-tagged Prismic documents.',
  },
});
