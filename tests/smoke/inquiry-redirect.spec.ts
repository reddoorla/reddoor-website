import { test, expect } from "@playwright/test";

// /inquiry is the landing pad for A-102-1's abandoned-inquiry chase link.
//
// That message is composed inline in the workflow builder — unreadable and
// unwritable through any API — so the only part of it we control is the custom
// value it interpolates, `{{custom_values.sub_domain_url}}/inquiry?…`. The path
// is therefore fixed by something we cannot edit, and the site has to meet it.
//
// These assert the redirect itself rather than what the modal does on arrival:
// the Location header is the whole contract, and testing it at the HTTP level
// keeps them free of hydration timing and of whatever the published Prismic
// document currently says. The modal's half of the flow — opening straight into
// the questions with the fields already filled — is covered by the chase-link
// block in inquiry-modal.spec.ts.

/** Follow nothing: the header under test is on the first response. */
async function locationOf(request: import("@playwright/test").APIRequestContext, path: string) {
  const res = await request.get(path, { maxRedirects: 0 });
  expect(res.status()).toBe(302);
  return new URL(res.headers()["location"], "http://x");
}

const LEAD = "email=pat%40example.com&full_name=Pat%20Buyer";

test(
  "a chase link lands on the industry page with the lead's details",
  { tag: "@smoke" },
  async ({ request }) => {
    const to = await locationOf(request, `/inquiry?${LEAD}`);
    expect(to.pathname).toBe("/medtech");
    expect(to.searchParams.get("email")).toBe("pat@example.com");
    expect(to.searchParams.get("full_name")).toBe("Pat Buyer");
  },
);

test(
  "the phone carries through now the CRM sends the right one",
  { tag: "@smoke" },
  async ({ request }) => {
    // Dropped here until 2026-08-20, because the link shipped as
    // `phone={{user.phone}}` — the assigned user's number, not the lead's, and
    // confirmed as such in three delivered chase emails. The workflow now sends
    // `{{contact.phone}}`, verified by a probe SMS rather than assumed, so the
    // param is trustworthy and is forwarded. See src/routes/inquiry/+server.ts.
    const to = await locationOf(request, `/inquiry?${LEAD}&phone=(310)%20555-0101`);
    expect(to.searchParams.get("phone")).toBe("(310) 555-0101");
  },
);

test("a space in a rendered value survives the hop", { tag: "@smoke" }, async ({ request }) => {
  // The CRM does not URL-encode merge values: a phone arrives as
  // `(603) 531-1812` and a name as `Tucker Lemos`, spaces and all. Re-encoding
  // them correctly on the way out is this route's job, so the landing page
  // reads back what the CRM meant rather than a truncated fragment.
  const to = await locationOf(
    request,
    `/inquiry?email=pat%40example.com&full_name=Pat%20Buyer&phone=(310)%20555-0101`,
  );
  expect(to.searchParams.get("full_name")).toBe("Pat Buyer");
  expect(to.searchParams.get("phone")).toBe("(310) 555-0101");
  // Encoded in the emitted URL, not left raw.
  expect(to.search).not.toMatch(/=[^&]*\s/);
});

test("utm params survive the hop", { tag: "@smoke" }, async ({ request }) => {
  // The modal posts `location.href` as `sourceUrl` and the CRM builds its
  // attribution note from the utm_* it finds there, so dropping these here
  // would quietly unattribute every resumed lead.
  const to = await locationOf(request, `/inquiry?${LEAD}&utm_source=crm&utm_medium=email`);
  expect(to.searchParams.get("utm_source")).toBe("crm");
  expect(to.searchParams.get("utm_medium")).toBe("email");
});

test(
  "the drip link's inquire=1 survives the hop, with its utm params",
  { tag: "@smoke" },
  async ({ request }) => {
    // Tim's drip links here with no lead details at all, and `inquire=1` is
    // what tells the landing page to open the pop-up (inquiry-modal.spec.ts,
    // "?inquire=1"). Dropped here, the link lands on the page with it closed.
    const to = await locationOf(
      request,
      `/inquiry?funnel=medtech&inquire=1&utm_source=email&utm_campaign=drip`,
    );
    expect(to.pathname).toBe("/medtech");
    expect(to.searchParams.get("inquire")).toBe("1");
    expect(to.searchParams.get("utm_source")).toBe("email");
    expect(to.searchParams.get("utm_campaign")).toBe("drip");
    expect(to.searchParams.get("email")).toBeNull();
  },
);

test(
  "inquire is carried only as the value that opens the pop-up",
  { tag: "@smoke" },
  async ({ request }) => {
    // The modal opens on "1" alone, so anything else stays behind rather than
    // reaching the landing page as a parameter nothing reads.
    const padded = await locationOf(request, `/inquiry?funnel=medtech&inquire=%201%20`);
    expect(padded.searchParams.get("inquire")).toBe("1");
    for (const other of ["true", "0", "", "x".repeat(2048)]) {
      const to = await locationOf(request, `/inquiry?funnel=medtech&inquire=${other}`);
      expect(to.searchParams.has("inquire")).toBe(false);
    }
  },
);

test(
  "the drip link opens the pop-up on the industry page it names",
  { tag: "@smoke" },
  async ({ page }) => {
    // The whole path Tim's readers take, redirect and mount together, against
    // the published page his drip links to. Not medtech: that is also the
    // fallback, so it would pass with the funnel ignored.
    await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());
    await page.goto(`/inquiry?funnel=brand-friction-audit&inquire=1&utm_source=email`);

    await expect(page).toHaveURL(/\/brand-friction-audit/);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(dialog.locator("#inquiry-email")).toHaveValue("");
    await expect.poll(() => new URL(page.url()).search).toBe("?utm_source=email");
  },
);

test(
  "an explicit funnel is honoured when it names a live industry",
  { tag: "@smoke" },
  async ({ request }) => {
    // The CRM holds the industry as `contact.funnel`, and A-102-1's reminder
    // emails have sent `&funnel={{contact.funnel}}` since 2026-09-15, so this
    // is the path a resumed lead actually takes.
    const to = await locationOf(request, `/inquiry?${LEAD}&funnel=medtech`);
    expect(to.pathname).toBe("/medtech");
  },
);

test(
  "a second industry routes on its own funnel, not medtech's",
  { tag: "@smoke" },
  async ({ request }) => {
    // The A-102-1 chase message must send `&funnel={{contact.funnel}}` for this
    // to matter in production; without it every abandoned lead, Boise included,
    // is chased back to /medtech. This is the code half of that fix.
    // The allowlist is built from every published industry document, so this is
    // the case that proves a second one is honoured, not only the first.
    const to = await locationOf(request, `/inquiry?${LEAD}&funnel=boise`);
    expect(to.pathname).toBe("/boise");
    expect(to.searchParams.get("email")).toBe("pat@example.com");
  },
);

test(
  "an unknown funnel falls back instead of redirecting anywhere it names",
  { tag: "@smoke" },
  async ({ request }) => {
    // The destination of a redirect is the wrong place to trust a query param.
    // The uid is checked against published industry documents, so these resolve
    // to the default rather than to themselves.
    for (const evil of ["//evil.example.com", "../../etc", "https://evil.example.com", "nope"]) {
      const to = await locationOf(request, `/inquiry?${LEAD}&funnel=${encodeURIComponent(evil)}`);
      expect(to.pathname).toBe("/medtech");
      expect(to.host).toBe("x");
    }
  },
);

test(
  "the response neither caches nor leaks the address onward",
  { tag: "@smoke" },
  async ({ request }) => {
    // A lead's email is in the URL that got them here, and this response is what
    // hands it to the next page.
    const res = await request.get(`/inquiry?${LEAD}`, { maxRedirects: 0 });
    expect(res.headers()["referrer-policy"]).toBe("no-referrer");
    expect(res.headers()["cache-control"]).toContain("no-store");
  },
);
