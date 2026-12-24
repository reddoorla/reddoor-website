import { describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  FORMS_INGEST_URL: undefined,
  FORMS_INGEST_TOKEN: undefined,
  CRM_FUNNEL_ACTIVE_TOKEN: undefined as string | undefined,
  STRIPE_SECRET_KEY: undefined as string | undefined,
  STRIPE_WEBHOOK_SECRET: undefined as string | undefined,
  RESEND_API_KEY: undefined as string | undefined,
}));
vi.mock("$app/env/private", () => env);
vi.mock("$app/env/public", () => ({ PUBLIC_TURNSTILE_SITE_KEY: undefined }));
vi.mock("$lib/prismicio", () => ({ isPlaceholderRepo: true, createClient: undefined }));
vi.mock("$lib/server/content-visibility", () => ({ currentlyShowsHidden: () => false }));
const { GET } = await import("./+server");

const integrations = async () =>
  (await (await GET({ fetch } as never)).json()).integrations as Record<string, boolean>;

describe("/health integrations", () => {
  it.each([
    ["crm", "CRM_FUNNEL_ACTIVE_TOKEN"],
    ["stripe", "STRIPE_SECRET_KEY"],
    ["stripeWebhook", "STRIPE_WEBHOOK_SECRET"],
    ["email", "RESEND_API_KEY"],
  ] as const)("%s says whether %s is set, and never its value", async (name, key) => {
    env[key] = undefined;
    expect((await integrations())[name]).toBe(false);
    env[key] = "value-to-hide";
    expect(await integrations()).toEqual({
      crm: false,
      stripe: false,
      stripeWebhook: false,
      email: false,
      [name]: true,
    });
    env[key] = undefined;
  });
});
