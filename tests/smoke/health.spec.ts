import { test, expect } from "@playwright/test";

test(
  "/health reports whether this deploy shows hidden content",
  { tag: "@smoke" },
  async ({ request }) => {
    const res = await request.get("/health");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    // `vite dev` shows hidden content so the suite sees every published
    // document. Production answers "hidden"; the staging site answers "shown".
    expect(body.hiddenContent).toBe("shown");
  },
);

test(
  "/health says which integrations are set, and only that",
  { tag: "@smoke" },
  async ({ request }) => {
    const { integrations } = await (await request.get("/health")).json();
    expect(Object.keys(integrations).sort()).toEqual(["crm", "email", "stripe", "stripeWebhook"]);
    // Booleans only: /health is public.
    for (const v of Object.values(integrations)) expect(typeof v).toBe("boolean");
  },
);
