import { test, expect, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { settleAnimations } from "./settle-animations";

// The MedTech funnel's Meta Pixel ($lib/consent/metaPixel). What a visitor and
// Meta observe: on a funnel page, nothing goes to Facebook until Accept, then
// fbevents.js loads and Tim's pixel gets a PageView; off the funnel there is no
// ask and no request, consented or not. No test ever reaches Facebook: both
// hosts are answered here, and fbevents.js is replaced by an empty script, so
// the `fbq` queue the page built is what the assertions read.

const PIXEL_ID = "4257052441251456";
const FACEBOOK = /^https:\/\/(connect\.facebook\.net|www\.facebook\.com)\//;

async function watchFacebook(page: Page) {
  const requests: string[] = [];
  await page.route(FACEBOOK, (route) => {
    requests.push(route.request().url());
    // Like the real fbevents.js, the stand-in writes Meta's _fbp cookie, which
    // the page waits for before posting the server copy.
    const body = route.request().url().endsWith("/fbevents.js")
      ? 'document.cookie = "_fbp=fb.1.1794000000000.1; path=/";'
      : "";
    return route.fulfill({ status: 200, contentType: "text/javascript", body });
  });
  // The server copy of each event: answered here so that a developer's own
  // META_CAPI_ACCESS_TOKEN never sends a test PageView to Tim's pixel.
  // watchServerEvents (registered later, so matched first) records them.
  await page.route("**/api/meta-event", (route) => route.fulfill({ status: 204 }));
  // /schedule asks the CRM for slots on mount; answer that here too.
  await page.route("**/api/slots**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"slots":[]}' }),
  );
  return requests;
}

/** The bodies the page posts to /api/meta-event (the Conversions API copy). */
async function watchServerEvents(page: Page) {
  const bodies: Record<string, unknown>[] = [];
  await page.route("**/api/meta-event", (route) => {
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    return route.fulfill({ status: 204 });
  });
  return bodies;
}

async function gotoHydrated(page: Page, path: string) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });
}

const consentBar = (page: Page) => page.getByRole("region", { name: "Cookie consent" });

/** The `fbq` calls the page queued, or null when there is no `fbq` at all. */
const fbqCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { fbq?: { queue: unknown[][] } }).fbq?.queue ?? null);

/** How many PageViews the page has queued. Exact, so a double-fire is red. */
const pageViews = async (page: Page) =>
  ((await fbqCalls(page)) ?? []).filter((c) => c[0] === "track" && c[1] === "PageView").length;

/** A client-side navigation: SvelteKit's router takes any same-origin link click. */
async function clientNavigate(page: Page, path: string) {
  await page.evaluate((href) => {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = "test navigation";
    document.body.appendChild(a);
    a.click();
  }, path);
  await page.waitForURL((u) => u.pathname === path);
}

for (const path of [
  "/medtech",
  "/brand-friction-audit",
  "/schedule",
  "/not-a-fit",
  "/friction-score",
]) {
  test(
    `${path}: nothing reaches Facebook before Accept; after it, Tim's pixel gets a PageView`,
    { tag: "@smoke" },
    async ({ page }) => {
      const requests = await watchFacebook(page);
      await gotoHydrated(page, path);

      await expect(consentBar(page)).toBeVisible();
      expect(requests).toEqual([]);
      expect(await fbqCalls(page)).toBeNull();

      await consentBar(page).getByRole("button", { name: "Accept" }).click();
      await expect(consentBar(page)).toBeHidden();
      await expect.poll(() => requests).toContain("https://connect.facebook.net/en_US/fbevents.js");
      expect(await fbqCalls(page)).toContainEqual(["init", PIXEL_ID]);
      expect(await pageViews(page)).toBe(1);

      // Remembered: the next visit loads the pixel without asking again.
      await gotoHydrated(page, path);
      await expect(consentBar(page)).toBeHidden();
      await expect.poll(() => pageViews(page)).toBe(1);
      expect(await pageViews(page)).toBe(1);
    },
  );
}

test(
  "client-side navigation: one PageView per funnel page, none after leaving the funnel",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const serverEvents = await watchServerEvents(page);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await expect.poll(() => pageViews(page)).toBe(1);

    // The inquiry hands over to /schedule with goto(): a SPA arrival.
    await clientNavigate(page, "/schedule");
    await expect.poll(() => pageViews(page)).toBe(2);
    await expect.poll(() => serverEvents.length).toBe(2);

    // A hash change on a funnel page is not a new page.
    await page.evaluate(() => (location.hash = "inquire"));
    await clientNavigate(page, "/");
    await clientNavigate(page, "/about");
    expect(await pageViews(page)).toBe(2);
    expect(serverEvents.length).toBe(2);
    // Back onto the funnel, no sleep: its PageView lands in the same flush as
    // the arrival, so a stray fire on / or /about would already have made it 4.
    await clientNavigate(page, "/not-a-fit");
    await expect.poll(() => pageViews(page)).toBe(3);
    await expect.poll(() => serverEvents.length).toBe(3);
    expect(await pageViews(page)).toBe(3);
    // Which pages, not only how many: a stray post for / or /about may land late.
    expect(serverEvents.map((e) => new URL(String(e.event_source_url)).pathname)).toEqual([
      "/medtech",
      "/schedule",
      "/not-a-fit",
    ]);
    // One server copy per browser PageView, each with its own id.
    expect(new Set(serverEvents.map((e) => e.event_id)).size).toBe(3);
  },
);

test(
  "Reject on the funnel loads nothing, then or on the next visit",
  { tag: "@smoke" },
  async ({ page }) => {
    const requests = await watchFacebook(page);
    const serverEvents = await watchServerEvents(page);
    await gotoHydrated(page, "/not-a-fit");
    await consentBar(page).getByRole("button", { name: "Reject" }).click();
    await expect(consentBar(page)).toBeHidden();

    await gotoHydrated(page, "/schedule");
    await expect(consentBar(page)).toBeHidden();
    expect(await fbqCalls(page)).toBeNull();
    expect(requests).toEqual([]);
    expect(serverEvents).toEqual([]);
  },
);

test(
  "after Accept, the server copy of the PageView carries the browser's eventID",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const serverEvents = await watchServerEvents(page);
    await gotoHydrated(page, "/brand-friction-audit");
    expect(serverEvents).toEqual([]);

    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await expect.poll(() => serverEvents.length).toBe(1);
    // Exactly one each way: a double post would make these differ.
    expect(serverEvents.length).toBe(await pageViews(page));

    const track = ((await fbqCalls(page)) ?? []).find(
      (c) => c[0] === "track" && c[1] === "PageView",
    );
    const eventID = (track?.[3] as { eventID?: string } | undefined)?.eventID;
    expect(eventID).toBeTruthy();
    expect(serverEvents[0]).toMatchObject({
      event_name: "PageView",
      event_id: eventID,
      consent: "accepted",
    });
    expect(new URL(String(serverEvents[0].event_source_url)).pathname).toBe(
      "/brand-friction-audit",
    );
  },
);

/**
 * The inquiry posts the modal makes, answered in order: `statuses[0]` for the
 * email step, then the application, and the last status repeats. Turnstile is
 * aborted, as the modal's own suite does, so the post never waits on it.
 * `counted` is whether the server says it took the application as a Lead.
 */
async function stubInquiryPosts(page: Page, statuses: number[] = [200], counted = true) {
  const posts: Record<string, unknown>[] = [];
  await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());
  await page.route("**/api/inquiry", (route) => {
    posts.push(route.request().postDataJSON() as Record<string, unknown>);
    const status = statuses[Math.min(posts.length - 1, statuses.length - 1)];
    return route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(
        status === 200
          ? { success: true, ...(posts.at(-1)?.metaLead && counted ? { lead: true } : {}) }
          : { error: "Something went wrong." },
      ),
    });
  });
  return posts;
}

/**
 * Opens the modal from its first inquiry trigger and walks the questions to the
 * contact frame. Returns the dialog, on the frame where "Submit Application" is.
 */
async function reachContact(page: Page) {
  await page.locator('a[href$="#inquire"]').first().click();
  await page.locator("#inquiry-email").fill("buyer@example.com");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Inquire Now" }).click();
  await expect(
    dialog.getByRole("heading", { name: /What problems are you experiencing\?/ }),
  ).toBeVisible();
  for (let i = 0; i < 5; i++) await dialog.getByRole("button", { name: "Next" }).click();
  return dialog;
}

/** Opens the modal and submits a finished application. */
async function submitApplication(page: Page) {
  const dialog = await reachContact(page);
  await fillContact(page);
  return dialog;
}

/** Fills the contact frame and submits it. */
async function fillContact(page: Page) {
  const dialog = page.getByRole("dialog");
  await page.locator("#inquiry-name").fill("Pat Buyer");
  await page.locator("#inquiry-phone").fill("(555) 123-4567");
  await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
  await dialog.getByRole("button", { name: "Submit Application" }).click();
}

// The disclosure under the submit button, only where the Lead will fire.
const DISCLOSURE =
  "We share a hashed copy of your email and phone, plus your IP address, browser and cookie details, with Meta to measure our ads.";
// The survey asks for no phone, so its notice names none.
const SURVEY_DISCLOSURE =
  "We share a hashed copy of your email, plus your IP address, browser and cookie details, with Meta to measure our ads.";

test(
  "with consent on the funnel, the submit button is described by the Meta disclosure",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    await stubInquiryPosts(page);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await expect(consentBar(page)).toBeHidden();

    const dialog = await reachContact(page);
    const submit = dialog.getByRole("button", { name: "Submit Application" });
    await expect(submit).toHaveAccessibleDescription(DISCLOSURE);
    await expect(dialog.getByText(DISCLOSURE)).toBeVisible();
  },
);

test(
  "the disclosure under the submit button passes AA contrast",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    await stubInquiryPosts(page);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await expect(consentBar(page)).toBeHidden();

    const dialog = await reachContact(page);
    await expect(dialog.getByText(DISCLOSURE)).toBeVisible();
    // The modal's own scan: settled colours, WCAG 2 A and AA rules.
    await settleAnimations(page);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  },
);

test(
  "without consent on the funnel there is no disclosure",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    await stubInquiryPosts(page);
    // "false" is the stored rejection (readConsent): no Lead, so no disclosure.
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "false"));
    await gotoHydrated(page, "/medtech");

    const dialog = await reachContact(page);
    await expect(dialog.getByText(DISCLOSURE)).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: "Submit Application" }),
    ).not.toHaveAccessibleDescription(DISCLOSURE);
  },
);

test(
  "off the funnel there is no disclosure, even with consent",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    await stubInquiryPosts(page);
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "true"));
    await gotoHydrated(page, "/dev/a11y-fixtures");

    const dialog = await reachContact(page);
    await expect(dialog.getByText(DISCLOSURE)).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: "Submit Application" }),
    ).not.toHaveAccessibleDescription(DISCLOSURE);
  },
);

/** The Lead events the page queued on Tim's pixel. */
const leadCalls = async (page: Page) =>
  ((await fbqCalls(page)) ?? []).filter((c) => c[0] === "track" && c[1] === "Lead");

test(
  "a completed application on the funnel fires one Lead, under the id the server is sent",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const posts = await stubInquiryPosts(page);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await expect(consentBar(page)).toBeHidden();

    await submitApplication(page);
    await expect(page).toHaveURL(/\/schedule$/);

    // Email step, then the application: the application carries the Lead tag.
    expect(posts).toHaveLength(2);
    const metaLead = posts[1].metaLead as
      { eventId?: string; consent?: string; landedAt?: number } | undefined;
    expect(metaLead?.landedAt).toBe(await page.evaluate(() => Math.round(performance.timeOrigin)));
    expect(metaLead?.consent).toBe("accepted");
    expect(metaLead?.eventId).toBeTruthy();
    await expect.poll(() => leadCalls(page)).toHaveLength(1);
    expect(await leadCalls(page)).toEqual([["track", "Lead", {}, { eventID: metaLead?.eventId }]]);
  },
);

test(
  "an application the server refuses fires no Lead, and the visitor stays on the form",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const posts = await stubInquiryPosts(page, [200, 502]);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await expect(consentBar(page)).toBeHidden();

    const dialog = await submitApplication(page);
    await expect(dialog.getByRole("alert")).toBeVisible();
    expect(posts).toHaveLength(2);
    expect(await leadCalls(page)).toEqual([]);
  },
);

test(
  "an application the server does not count as a Lead fires none",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const posts = await stubInquiryPosts(page, [200], false);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await expect(consentBar(page)).toBeHidden();

    await submitApplication(page);
    await expect(page).toHaveURL(/\/schedule$/);
    expect(posts.at(-1)).toHaveProperty("metaLead");
    expect(await leadCalls(page)).toEqual([]);
  },
);

test(
  "consent given after the form was closed at its last step counts from the next opening",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const posts = await stubInquiryPosts(page);
    await gotoHydrated(page, "/medtech");
    const dialog = await reachContact(page);
    await expect(dialog.getByText(DISCLOSURE)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();

    await page.locator('a[href$="#inquire"]').first().click();
    await expect(dialog.getByText(DISCLOSURE)).toBeVisible();
    await fillContact(page);
    await expect(page).toHaveURL(/\/schedule$/);
    const { eventId } = posts.at(-1)?.metaLead as { eventId: string };
    await expect.poll(() => leadCalls(page)).toEqual([["track", "Lead", {}, { eventID: eventId }]]);
  },
);

test(
  "consent given in another tab while the last step is open sends no Lead without the notice",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const posts = await stubInquiryPosts(page);
    await gotoHydrated(page, "/medtech");
    const dialog = await reachContact(page);
    await page.evaluate(() => localStorage.setItem("cookieConsent", "true"));
    await expect(dialog.getByText(DISCLOSURE)).toHaveCount(0);
    await fillContact(page);
    await expect(page).toHaveURL(/\/schedule$/);
    expect(posts.at(-1)).toMatchObject({ name: "Pat Buyer" });
    expect(posts.at(-1)).not.toHaveProperty("metaLead");
  },
);

test(
  "two applications from one page are two Leads, each with its own id",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    await stubInquiryPosts(page);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await expect(consentBar(page)).toBeHidden();

    // Hold what the way to /schedule loads, so this page, and the form in it, stays.
    await page.route(
      (url) => /schedule/i.test(url.pathname) && !url.pathname.startsWith("/api/"),
      () => {},
    );
    for (const count of [1, 2]) {
      const dialog = await submitApplication(page);
      await expect(dialog).toBeHidden();
      await expect.poll(() => leadCalls(page)).toHaveLength(count);
      expect(new URL(page.url()).pathname).toBe("/medtech");
    }
    const ids = (await leadCalls(page)).map((c) => (c[3] as { eventID: string }).eventID);
    expect(new Set(ids).size).toBe(2);
  },
);

test(
  "a retried application keeps its Lead id, so Meta counts one Lead",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const posts = await stubInquiryPosts(page, [200, 502, 200]);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await expect(consentBar(page)).toBeHidden();

    const dialog = await submitApplication(page);
    await expect(dialog.getByRole("alert")).toBeVisible();
    await dialog.getByRole("button", { name: "Submit Application" }).click();
    await expect(page).toHaveURL(/\/schedule$/);

    // The first application was refused and its Lead never fired; the retry is
    // the same visitor's same application, so it carries the same id.
    expect(posts).toHaveLength(3);
    const first = (posts[1].metaLead as { eventId?: string } | undefined)?.eventId;
    const retry = (posts[2].metaLead as { eventId?: string } | undefined)?.eventId;
    expect(first).toBeTruthy();
    expect(retry).toBe(first);
    await expect.poll(() => leadCalls(page)).toHaveLength(1);
    expect(await leadCalls(page)).toEqual([["track", "Lead", {}, { eventID: first }]]);
  },
);

// /dev/a11y-fixtures, not /boise: it is off the funnel and carries the modal's
// full five-question survey, which /boise's survey does not (the walk-through
// has no fifth "Next" there). The inquiry-modal suite drives the same page.
test(
  "off the funnel the same application posts no Lead, even with consent",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const posts = await stubInquiryPosts(page);
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "true"));
    await gotoHydrated(page, "/dev/a11y-fixtures");

    await submitApplication(page);
    await expect(page).toHaveURL(/\/schedule$/);
    expect(posts).toHaveLength(2);
    expect(posts[1]).not.toHaveProperty("metaLead");
    expect(await leadCalls(page)).toEqual([]);
  },
);

test(
  "off the funnel there is no ask and no pixel, even after consent",
  { tag: "@smoke" },
  async ({ page }) => {
    const requests = await watchFacebook(page);
    const serverEvents = await watchServerEvents(page);
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "true"));

    for (const path of ["/", "/boise", "/about"]) {
      await gotoHydrated(page, path);
      await expect(consentBar(page)).toHaveCount(0);
      expect(await fbqCalls(page), path).toBeNull();
    }
    expect(requests).toEqual([]);
    expect(serverEvents).toEqual([]);
  },
);

const cookieSettings = (page: Page) =>
  page.locator("footer").getByRole("button", { name: "Cookie settings" });

// Taking consent back must be as easy as giving it (#333). /medtech has the
// funnel's own footer, /friction-score the site's.
for (const path of ["/medtech", "/friction-score"]) {
  test(
    `${path}: "Cookie settings" takes the answer back and asks again`,
    { tag: "@smoke" },
    async ({ page, context }) => {
      await watchFacebook(page);
      await gotoHydrated(page, path);
      await consentBar(page).getByRole("button", { name: "Accept" }).click();
      await expect(consentBar(page)).toBeHidden();
      const metaCookies = async () =>
        (await context.cookies()).filter((c) => c.name.startsWith("_fb")).length;
      await expect.poll(metaCookies).toBe(1);

      await cookieSettings(page).click();
      await expect(consentBar(page)).toBeVisible();
      await expect(consentBar(page).getByRole("button", { name: "Accept" })).toBeFocused();
      expect(await metaCookies()).toBe(0);
      // The stand-in for Meta's script never empties the queue the real one
      // replays: no event may be left in it, and the revoke comes first.
      expect((await fbqCalls(page))?.map((c) => c[0])).toEqual(["consent", "set", "init"]);

      await consentBar(page).getByRole("button", { name: "Reject" }).click();
      await expect(consentBar(page)).toBeHidden();
      await expect(cookieSettings(page)).toBeFocused();
      await gotoHydrated(page, path);
      await expect(cookieSettings(page)).toBeVisible();
      await expect(consentBar(page)).toBeHidden();
      expect(await fbqCalls(page)).toBeNull();
    },
  );
}

test("a page without the tracker has no Cookie settings", { tag: "@smoke" }, async ({ page }) => {
  await gotoHydrated(page, "/about");
  await expect(page.locator("footer")).toBeVisible();
  await expect(cookieSettings(page)).toHaveCount(0);
});

test(
  "consent taken back with the application half done: no notice and no Lead",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const posts = await stubInquiryPosts(page);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    const dialog = await reachContact(page);
    await expect(dialog.getByText(DISCLOSURE)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await cookieSettings(page).click();
    await consentBar(page).getByRole("button", { name: "Reject" }).click();
    await page.locator('a[href$="#inquire"]').first().click();
    await expect(dialog.getByRole("button", { name: "Submit Application" })).toBeVisible();
    await expect(dialog.getByText(DISCLOSURE)).toHaveCount(0);

    await page.locator("#inquiry-name").fill("Pat Buyer");
    await page.locator("#inquiry-phone").fill("(555) 123-4567");
    await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
    await dialog.getByRole("button", { name: "Submit Application" }).click();
    await expect(page).toHaveURL(/\/schedule$/);
    expect(posts.at(-1)).toMatchObject({ name: "Pat Buyer" });
    expect(posts.at(-1)).not.toHaveProperty("metaLead");
    expect(await leadCalls(page)).toEqual([]);
  },
);

// A forwarded follow-up link carries somebody else's details (#356).
for (const [what, phone, prefilled] of [
  ["left as the link filled it in", null, ["email", "phone"]],
  ["with the phone replaced", "(555) 987-6543", ["email"]],
] as const) {
  test(
    `a follow-up link's application ${what} tells the server what is not the visitor's`,
    { tag: "@smoke" },
    async ({ page }) => {
      await watchFacebook(page);
      const posts = await stubInquiryPosts(page);
      await page.addInitScript(() => localStorage.setItem("cookieConsent", "true"));
      await gotoHydrated(
        page,
        "/medtech?email=alex%40example.com&full_name=Alex%20Buyer&phone=(310)%20555-0101",
      );
      const dialog = page.getByRole("dialog");
      for (let i = 0; i < 5; i++) await dialog.getByRole("button", { name: "Next" }).click();
      if (phone) await page.locator("#inquiry-phone").fill(phone);
      await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
      await dialog.getByRole("button", { name: "Submit Application" }).click();
      await expect(page).toHaveURL(/\/schedule$/);
      expect(posts.at(-1)?.metaLead).toMatchObject({ consent: "accepted", prefilled });
      await expect.poll(() => leadCalls(page)).toHaveLength(1);
    },
  );
}

test(
  "consent taken back while the application is on its way: no Lead, and the pixel stays off",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    const posts = await stubInquiryPosts(page);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const dialog = await reachContact(page);
    // Registered last, so matched first: the application waits, then goes on.
    await page.route("**/api/inquiry", async (route) => {
      await held;
      await route.fallback();
    });
    await page.locator("#inquiry-name").fill("Pat Buyer");
    await page.locator("#inquiry-phone").fill("(555) 123-4567");
    await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
    const sent = page.waitForRequest("**/api/inquiry");
    await dialog.getByRole("button", { name: "Submit Application" }).click();
    await sent;
    await page.keyboard.press("Escape");
    await cookieSettings(page).click();
    await consentBar(page).getByRole("button", { name: "Reject" }).click();

    release();
    // The form moves on once it has dealt with the answer, the Lead included.
    await expect(page).toHaveURL(/\/schedule$/);
    expect(posts).toHaveLength(2);
    expect((await fbqCalls(page))?.map((c) => c[0])).toEqual(["consent", "set", "init"]);
  },
);

test(
  "consent taken back in one tab stops the pixel in the other",
  { tag: "@smoke" },
  async ({ page, context }) => {
    await watchFacebook(page);
    await gotoHydrated(page, "/medtech");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await expect.poll(() => pageViews(page)).toBe(1);

    const other = await context.newPage();
    await watchFacebook(other);
    await gotoHydrated(other, "/not-a-fit");
    await cookieSettings(other).click();
    // Asked again here too, and nothing more is tracked on the next page.
    await expect(consentBar(page)).toBeVisible();
    await consentBar(other).getByRole("button", { name: "Reject" }).click();
    await expect(consentBar(page)).toBeHidden();
    await clientNavigate(page, "/schedule");
    await expect(page.locator("[data-page-transition]")).toHaveCount(1);
    expect((await fbqCalls(page))?.map((c) => c[0])).toEqual(["consent", "set", "init"]);
  },
);

/** Answers the survey's 18 statements, up to the form in front of the score. */
async function reachSurveyForm(page: Page) {
  const cta = page.getByRole("link", { name: "Get My Friction Score" }).first();
  await cta.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Get Started" }).click();
  for (let i = 1; i <= 18; i++) {
    await expect(
      dialog.getByRole("heading", { name: new RegExp(`Statement ${i} of 18`) }),
    ).toBeVisible();
    await dialog.getByRole("radio", { name: /^1 / }).check();
    await dialog.getByRole("button", { name: i < 18 ? "Next Question" : "Finish" }).click();
  }
  return { cta, dialog };
}

async function fillSurveyForm(page: Page) {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("First name").fill("Ada");
  await dialog.getByLabel("Email").fill("ada@example.com");
  await dialog.getByLabel("Company", { exact: false }).first().fill("Lovelace Medical");
  await dialog.getByLabel("Your role").selectOption("Founder or CEO");
  await dialog.getByRole("button", { name: "Show my Scorecard" }).click();
}

for (const counted of [true, false]) {
  test(
    `a finished survey ${counted ? "fires one Lead" : "the server does not count fires none"}`,
    { tag: "@smoke" },
    async ({ page }) => {
      await watchFacebook(page);
      await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());
      await page.route("**/api/friction-survey", (route) =>
        route.fulfill({ json: { success: true, ...(counted ? { lead: true } : {}) } }),
      );
      await page.addInitScript(() => localStorage.setItem("cookieConsent", "true"));
      await gotoHydrated(page, "/friction-score");
      const { dialog } = await reachSurveyForm(page);
      await fillSurveyForm(page);
      await expect(
        dialog.getByRole("heading", { name: "Your Brand Friction Scorecard" }),
      ).toBeVisible();
      // The Lead can come just after the heading does.
      if (counted) await expect.poll(async () => (await leadCalls(page)).length).toBe(1);
      expect(await leadCalls(page)).toHaveLength(counted ? 1 : 0);
    },
  );
}

test(
  "consent taken back at the survey's last step: no notice and no Lead",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());
    let posted: Record<string, unknown> | undefined;
    await page.route("**/api/friction-survey", (route) => {
      posted = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"success":true}',
      });
    });
    await gotoHydrated(page, "/friction-score");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    const { cta, dialog } = await reachSurveyForm(page);
    const notice = dialog.getByText(SURVEY_DISCLOSURE, { exact: true });
    await expect(notice).toBeVisible();
    await page.keyboard.press("Escape");
    await cookieSettings(page).click();
    await consentBar(page).getByRole("button", { name: "Reject" }).click();
    await cta.click();
    await expect(dialog).toBeVisible();
    await expect(notice).toHaveCount(0);
    await fillSurveyForm(page);
    await expect.poll(() => posted).toBeTruthy();
    expect(posted).not.toHaveProperty("metaLead");
    expect(await leadCalls(page)).toEqual([]);
  },
);

test(
  "consent given after the survey was closed at its last step counts from the next opening",
  { tag: "@smoke" },
  async ({ page }) => {
    await watchFacebook(page);
    await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());
    await page.route("**/api/friction-survey", (route) =>
      route.fulfill({ json: { success: true, lead: true } }),
    );
    await gotoHydrated(page, "/friction-score");
    const { cta, dialog } = await reachSurveyForm(page);
    const notice = dialog.getByText(SURVEY_DISCLOSURE, { exact: true });
    await expect(dialog.getByLabel("First name")).toBeVisible();
    await expect(notice).toHaveCount(0);
    await page.keyboard.press("Escape");
    await consentBar(page).getByRole("button", { name: "Accept" }).click();
    await cta.click();
    await expect(notice).toBeVisible();
    await fillSurveyForm(page);
    await expect.poll(() => leadCalls(page)).toHaveLength(1);
  },
);

for (const path of ["/medtech", "/schedule", "/not-a-fit"]) {
  test(
    `${path}: a follow-up link's email, name and phone leave the address before the page view`,
    { tag: "@smoke" },
    async ({ page }) => {
      await watchFacebook(page);
      // Notes the address as each event is tracked: Meta's script reports it.
      await page.addInitScript(() => {
        localStorage.setItem("cookieConsent", "true");
        const w = window as unknown as { fbq?: { queue: unknown[] }; __trackedAt: string[] };
        w.__trackedAt = [];
        let fbq: (typeof w)["fbq"];
        Object.defineProperty(window, "fbq", {
          get: () => fbq,
          set(v: { queue: unknown[] }) {
            fbq = v;
            const push = v.queue.push;
            v.queue.push = (...calls: unknown[]) => {
              if ((calls[0] as unknown[])[0] === "track") w.__trackedAt.push(location.href);
              return push.apply(v.queue, calls);
            };
          },
        });
      });
      await gotoHydrated(
        page,
        `${path}?utm_source=crm&email=alex%40example.com&first_name=Alex&full_name=Alex%20Buyer&phone=3105550101`,
      );
      const trackedAt = () =>
        page.evaluate(() => (window as unknown as { __trackedAt: string[] }).__trackedAt);
      await expect.poll(trackedAt).toHaveLength(1);
      const [address] = await trackedAt();
      expect(address).toContain("utm_source=crm");
      expect(address).not.toMatch(/alex|3105550101/i);
    },
  );
}
