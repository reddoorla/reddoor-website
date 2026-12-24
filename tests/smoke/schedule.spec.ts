import { test, expect, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { settleAnimations } from "./settle-animations";

// The booking step. Reached automatically on finishing the questionnaire (that
// hand-off is covered in inquiry-modal.spec.ts) and reachable cold, which is
// what these tests exercise.
//
// The thing worth pinning hardest is the timezone. The CRM's calendar runs on
// MOUNTAIN hours and returns slots carrying a -06:00 offset; almost every
// visitor reads them somewhere else. So the suite fixes the browser's zone and
// asserts the CONVERTED time, not the one the API sent.
const PATH = "/schedule";

// 09:00, 09:30 and 16:30 Mountain on Wed 19 Aug, plus 09:00 on the Thursday —
// the shape `free-slots` returns for this location.
const SLOTS = [
  "2026-08-19T09:00:00-06:00",
  "2026-08-19T09:30:00-06:00",
  "2026-08-19T16:30:00-06:00",
  "2026-08-20T09:00:00-06:00",
];

type BookBody = Record<string, unknown>;

/**
 * Stub both endpoints. /api/book especially: it creates a REAL appointment on a
 * real calendar the moment the dev server has a CRM token in its env, so no
 * test may ever be one forgotten route away from booking Tim a call.
 */
async function stubApi(
  page: Page,
  opts: {
    slots?: string[];
    slotsStatus?: number;
    bookStatus?: number;
    bookBody?: Record<string, unknown>;
  } = {},
) {
  const slotCalls: string[] = [];
  const bookCalls: BookBody[] = [];

  await page.route("**/api/slots**", async (route) => {
    slotCalls.push(route.request().url());
    const status = opts.slotsStatus ?? 200;
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(
        status === 200
          ? { slots: opts.slots ?? SLOTS }
          : { error: "We couldn’t load available times." },
      ),
    });
  });

  await page.route("**/api/book", async (route) => {
    bookCalls.push(JSON.parse(route.request().postData() ?? "{}"));
    const status = opts.bookStatus ?? 200;
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(
        opts.bookBody ?? (status === 200 ? { success: true } : { error: "Something went wrong." }),
      ),
    });
  });

  // Same guard as the modal suite: the browser must never talk to the CRM
  // directly. A reintroduced client-side fire fails loudly here.
  const strayCrmCalls: string[] = [];
  await page.route("**/*.leadconnectorhq.com/**", async (route) => {
    strayCrmCalls.push(route.request().url());
    await route.abort();
  });

  return { slotCalls, bookCalls, strayCrmCalls };
}

async function gotoHydrated(page: Page, path: string = PATH) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });
}

/** Seed the sessionStorage a finished questionnaire leaves behind. */
async function seedHandoff(page: Page, value: Record<string, unknown>) {
  await page.addInitScript((v) => {
    sessionStorage.setItem("reddoor:inquiry", JSON.stringify(v));
  }, value);
}

test.describe("in Los Angeles", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  test(
    "renders Mountain slots as Pacific times, with the zone named",
    { tag: "@smoke" },
    async ({ page }) => {
      const { strayCrmCalls } = await stubApi(page);
      await gotoHydrated(page);

      // The assertion the whole module exists for: 09:00 Mountain is 8:00 AM here.
      // A page that echoed the API would say 9:00 and be an hour wrong.
      await expect(page.getByRole("button", { name: "8:00 AM", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "8:30 AM", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "3:30 PM", exact: true })).toBeVisible();

      // Named, never the raw offset — "-06:00" tells a visitor nothing.
      await expect(page.getByText(/Times shown in your local time \(PDT\)/)).toBeVisible();
      expect(strayCrmCalls).toEqual([]);
    },
  );

  test(
    "the booked page says when, for how long, and links this booking's calendar and change routes",
    { tag: "@smoke" },
    async ({ page }) => {
      await stubApi(page, {
        // The CRM's own record, half an hour off the slot clicked: the page
        // must report what was booked, not what was asked for.
        bookBody: {
          success: true,
          startTime: "2026-08-19T10:00:00-06:00",
          endTime: "2026-08-19T10:30:00-06:00",
          eventId: "appt_Booked123",
        },
      });
      await gotoHydrated(page);
      await page.getByRole("button", { name: "8:30 AM", exact: true }).click();
      await page.locator("#book-name").fill("Pat Buyer");
      await page.locator("#book-email").fill("buyer@example.com");
      await page.getByRole("button", { name: "Confirm this time" }).click();

      await expect(page.getByRole("heading", { level: 1 })).toContainText("You’re on the calendar");
      await expect(page.getByText("Wednesday, August 19 at 9:00 AM PDT")).toBeVisible();
      // The length is the CRM's start to end, not a number on the page.
      const details = page.getByRole("status");
      await expect(details).toContainText("Duration");
      await expect(details).toContainText("30 minutes");
      await expect(page.getByRole("link", { name: "Add to Google Calendar" })).toHaveAttribute(
        "href",
        "/calendar/appt_Booked123/google",
      );
      await expect(
        page.getByRole("link", { name: "Add to iCal/Outlook Calendar" }),
      ).toHaveAttribute("href", "/calendar/appt_Booked123/event.ics");
      await expect(page.getByRole("link", { name: "Add to Outlook.com" })).toHaveAttribute(
        "href",
        "/calendar/appt_Booked123/outlook",
      );
      await expect(page.getByRole("link", { name: "Reschedule" })).toHaveAttribute(
        "href",
        "/reschedule/appt_Booked123",
      );
      await expect(page.getByRole("link", { name: "Cancel", exact: true })).toHaveAttribute(
        "href",
        "/cancel/appt_Booked123",
      );
    },
  );

  test(
    "with no booking id from the CRM, the booked page links nowhere it would have to guess",
    { tag: "@smoke" },
    async ({ page }) => {
      await stubApi(page, {
        bookBody: { success: true, startTime: "2026-08-19T09:30:00-06:00" },
      });
      await gotoHydrated(page);
      await page.getByRole("button", { name: "8:30 AM", exact: true }).click();
      await page.locator("#book-name").fill("Pat Buyer");
      await page.locator("#book-email").fill("buyer@example.com");
      await page.getByRole("button", { name: "Confirm this time" }).click();

      await expect(page.getByText("Wednesday, August 19 at 8:30 AM PDT")).toBeVisible();
      // By text, not role: an anchor with no href is not a link, so a role
      // query would also pass if dead buttons were drawn.
      await expect(page.getByText("Add to Google Calendar")).toHaveCount(0);
      await expect(page.getByText("Reschedule", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Duration", { exact: true })).toHaveCount(0);
    },
  );

  test(
    "switching day swaps the times and drops any selection",
    { tag: "@smoke" },
    async ({ page }) => {
      await stubApi(page);
      await gotoHydrated(page);

      await page.getByRole("button", { name: "8:00 AM", exact: true }).first().click();
      await expect(page.locator("#book-name")).toBeVisible();

      // Thursday has one slot; the form must not survive the switch still holding
      // Wednesday's time.
      await page.getByRole("button", { name: /Thu/ }).click();
      await expect(page.locator("#book-name")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "3:30 PM", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "8:00 AM", exact: true })).toBeVisible();
    },
  );

  test(
    "booking sends the CRM's own ISO string, not a re-rendered local one",
    { tag: "@smoke" },
    async ({ page }) => {
      const { bookCalls } = await stubApi(page);
      await gotoHydrated(page);

      await page.getByRole("button", { name: "8:30 AM", exact: true }).click();
      await page.locator("#book-name").fill("Pat Buyer");
      await page.locator("#book-email").fill("buyer@example.com");
      await page.getByRole("button", { name: "Confirm this time" }).click();

      await expect(page.getByRole("heading", { level: 1 })).toContainText("You’re on the calendar");
      // Echoed back to the visitor in THEIR zone…
      await expect(page.getByText("Wednesday, August 19 at 8:30 AM PDT")).toBeVisible();

      // …but sent to the CRM byte-identical to what free-slots returned. Sending a
      // reformatted local time would drift by the offset and book the wrong hour.
      expect(bookCalls).toHaveLength(1);
      expect(bookCalls[0].startTime).toBe("2026-08-19T09:30:00-06:00");
      expect(bookCalls[0].email).toBe("buyer@example.com");
      expect(bookCalls[0].name).toBe("Pat Buyer");
      // No campaign: utm/funnel are written when the application is submitted,
      // where the landing page is actually known. See the note in the page.
      expect(bookCalls[0].campaign).toBeUndefined();
      // The zone the page rendered every slot in, carried so the CRM sets it on
      // the contact. Without it GHL has no zone and renders its confirmation
      // email and SMS in the location's Mountain — reported 2026-08-19, a 10:30am
      // Central booking confirmed as "9:30 AM MDT".
      expect(bookCalls[0].timezone).toBe("America/Los_Angeles");
    },
  );

  test(
    "a slot taken mid-flight refetches instead of looping on a stale list",
    { tag: "@smoke" },
    async ({ page }) => {
      // The 409 path: the CRM rejected the time because someone else took it. The
      // page must go back for a fresh list — re-offering the same dead slot is the
      // loop this guards.
      let served = 0;
      await page.route("**/api/slots**", async (route) => {
        served += 1;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ slots: served === 1 ? SLOTS : SLOTS.slice(1) }),
        });
      });
      await page.route("**/api/book", (route) =>
        route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: "That time was just taken. Please choose another.",
            refreshSlots: true,
          }),
        }),
      );

      await gotoHydrated(page);
      await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
      await page.locator("#book-name").fill("Pat Buyer");
      await page.locator("#book-email").fill("buyer@example.com");
      await page.getByRole("button", { name: "Confirm this time" }).click();

      await expect(page.getByRole("alert")).toContainText("just taken");
      expect(served).toBe(2);
      // The dead slot is gone and the form is closed, so the only thing they can
      // do is pick a time that still exists.
      await expect(page.getByRole("button", { name: "8:00 AM", exact: true })).toHaveCount(0);
      await expect(page.locator("#book-name")).toHaveCount(0);
    },
  );

  test(
    "the form refuses to submit without a name and a real email",
    { tag: "@smoke" },
    async ({ page }) => {
      const { bookCalls } = await stubApi(page);
      await gotoHydrated(page);

      await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
      await page.locator("#book-email").fill("not-an-email");
      await page.getByRole("button", { name: "Confirm this time" }).click();

      await expect(page.locator("#book-name-error")).toContainText("name");
      expect(bookCalls).toEqual([]);
    },
  );

  test(
    "a finished application is greeted by name and never asked twice",
    { tag: "@smoke" },
    async ({ page }) => {
      const { bookCalls } = await stubApi(page);
      await seedHandoff(page, {
        email: "buyer@example.com",
        name: "Pat Buyer",
        phone: "(555) 123-4567",
        applied: true,
      });
      await gotoHydrated(page);

      await expect(page.getByRole("heading", { level: 1 })).toContainText("your application is in");
      await page.getByRole("button", { name: "8:00 AM", exact: true }).click();

      // "Never asked twice" means no fields at all — a prefilled input still
      // reads as something to check, one screen after they typed it.
      await expect(page.locator("#book-name")).toHaveCount(0);
      await expect(page.locator("#book-email")).toHaveCount(0);
      await expect(page.locator("#book-phone")).toHaveCount(0);

      const form = page.locator("form");
      await expect(form).toContainText("Booking as");
      await expect(form).toContainText("Pat Buyer");
      // The address the invite goes to is the one thing worth showing back.
      await expect(form).toContainText("buyer@example.com");
      await expect(form).toContainText("(555) 123-4567");

      // And the values still reach the server unretyped.
      await page.getByRole("button", { name: "Confirm this time" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toContainText("You’re on the calendar");
      expect(bookCalls).toHaveLength(1);
      expect(bookCalls[0]).toMatchObject({
        email: "buyer@example.com",
        name: "Pat Buyer",
        phone: "(555) 123-4567",
      });
    },
  );

  test(
    "a visitor arriving from the CRM's email is not asked again either",
    { tag: "@smoke" },
    async ({ page }) => {
      // The CRM's "Schedule Appointment" trigger link interpolates the contact
      // record into the query string. That visitor comes from an email, in a
      // browser that has never seen the modal, so sessionStorage is empty — the
      // path the handoff cannot serve.
      const { bookCalls } = await stubApi(page);
      await gotoHydrated(
        page,
        "/schedule?first_name=Pat&last_name=Buyer&email=buyer%40example.com&phone=%2B15551234567",
      );

      await page.getByRole("button", { name: "8:00 AM", exact: true }).click();

      const form = page.locator("form");
      await expect(form).toContainText("Booking as");
      await expect(form).toContainText("Pat Buyer");
      await expect(form).toContainText("buyer@example.com");
      await expect(page.locator("#book-email")).toHaveCount(0);

      await page.getByRole("button", { name: "Confirm this time" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toContainText("You’re on the calendar");
      expect(bookCalls[0]).toMatchObject({
        email: "buyer@example.com",
        name: "Pat Buyer",
        phone: "+15551234567",
      });
    },
  );

  test("the contact's address does not linger in the URL", { tag: "@smoke" }, async ({ page }) => {
    // An address in a URL is an address in the history, in a screenshot, and in
    // anything that reads location.href later — gtag.js among them, which is
    // deferred until first interaction and so must find this already cleaned.
    await stubApi(page);
    await gotoHydrated(page, "/schedule?first_name=Pat&last_name=Buyer&email=buyer%40example.com");

    await expect.poll(() => new URL(page.url()).search).toBe("");
    expect(page.url()).not.toContain("buyer@example.com");
    expect(page.url()).not.toContain("buyer%40example.com");
  });

  test(
    "a link carrying only a name still asks for the address",
    { tag: "@smoke" },
    async ({ page }) => {
      // Half a prefill is not a prefill: the summary claims we know where the
      // invite is going, so it may only appear when we actually do.
      await stubApi(page);
      await gotoHydrated(page, "/schedule?first_name=Pat&last_name=Buyer");

      await page.getByRole("button", { name: "8:00 AM", exact: true }).click();

      await expect(page.locator("#book-email")).toBeVisible();
      await expect(page.locator("#book-name")).toHaveValue("Pat Buyer");
      await expect(page.locator("form")).not.toContainText("Booking as");
    },
  );

  test("the summary can be corrected without retyping it", { tag: "@smoke" }, async ({ page }) => {
    const { bookCalls } = await stubApi(page);
    await seedHandoff(page, {
      email: "buyer@example.com",
      name: "Pat Buyer",
      phone: "(555) 123-4567",
      applied: true,
    });
    await gotoHydrated(page);

    await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
    await page.getByRole("button", { name: "Use different details" }).click();

    // Revealed already holding what the summary showed: the escape hatch is for
    // fixing a typo or booking on someone else's behalf, not starting over.
    await expect(page.locator("#book-name")).toHaveValue("Pat Buyer");
    await expect(page.locator("#book-email")).toHaveValue("buyer@example.com");
    await expect(page.locator("#book-phone")).toHaveValue("(555) 123-4567");
    await expect(page.locator("form")).not.toContainText("Booking as");

    await page.locator("#book-email").fill("someone.else@example.com");
    await page.getByRole("button", { name: "Confirm this time" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("You’re on the calendar");
    expect(bookCalls[0]).toMatchObject({ email: "someone.else@example.com" });
  });

  test(
    "a handoff without a usable email asks rather than assumes",
    { tag: "@smoke" },
    async ({ page }) => {
      await stubApi(page);
      // readHandoff accepts any non-empty string as an email. The summary may
      // only stand in for a value the submit would also take — otherwise the
      // visitor meets a validation error pointed at an input that is not on
      // screen, which is a dead end with no way to correct it.
      await seedHandoff(page, {
        email: "not-an-email",
        name: "Pat Buyer",
        phone: "",
        applied: true,
      });
      await gotoHydrated(page);

      await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
      await expect(page.locator("#book-email")).toHaveValue("not-an-email");
      await expect(page.locator("form")).not.toContainText("Booking as");
    },
  );

  test(
    "the in-flight button animates without changing its accessible name",
    { tag: "@nightly" },
    async ({ page }) => {
      // The suite runs with reduced motion emulated (shared Playwright base), and
      // SendingDots deliberately holds its dots still under that media query. This
      // test is about the dots MOVING, so it has to opt back into motion.
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await stubApi(page);
      // Hold the booking open, or the in-flight state never exists to be looked at.
      await page.route("**/api/book", async (route) => {
        await new Promise((r) => setTimeout(r, 2000));
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true }),
        });
      });
      await gotoHydrated(page);

      await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
      await page.locator("#book-name").fill("Pat Buyer");
      await page.locator("#book-email").fill("buyer@example.com");
      await page.getByRole("button", { name: "Confirm this time" }).click();

      // "Booking", not "Booking...": the dots are aria-hidden, so a screen reader
      // is never handed a name that mutates while it is speaking. aria-busy is
      // what carries the state assistively.
      const busy = page.getByRole("button", { name: "Booking", exact: true });
      await expect(busy).toBeVisible();
      await expect(busy).toHaveAttribute("aria-busy", "true");

      // And the dots are actually moving — a decorative element that silently
      // fails to animate is the whole point of this change, undone.
      const running = await busy
        .locator("span span")
        .first()
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return { name: s.animationName, state: s.animationPlayState };
        });
      expect(running.name).not.toBe("none");
      expect(running.state).toBe("running");
    },
  );

  test(
    "the in-flight button keeps its accessible name and says it is busy",
    { tag: "@smoke" },
    async ({ page }) => {
      await stubApi(page);
      // Held open until the assertions are done, so the in-flight state cannot
      // end under them.
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      await page.route("**/api/book", async (route) => {
        await held;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true }),
        });
      });
      await gotoHydrated(page);

      await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
      await page.locator("#book-name").fill("Pat Buyer");
      await page.locator("#book-email").fill("buyer@example.com");
      await page.getByRole("button", { name: "Confirm this time" }).click();

      const busy = page.getByRole("button", { name: "Booking", exact: true });
      await expect(busy).toBeVisible();
      await expect(busy).toHaveAttribute("aria-busy", "true");

      release();
      await expect(page.getByRole("heading", { level: 1 })).toContainText("You’re on the calendar");
    },
  );

  test("a cold visitor gets the cold headline", { tag: "@smoke" }, async ({ page }) => {
    await stubApi(page);
    await gotoHydrated(page);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Let’s find a time");
  });

  // The funnel's nav carries no site links and, off the industry pages, no CTA
  // either, so on a phone there is no menu to open (Tim's MarkUp 2026-12-14).
  test("on a phone the funnel offers no empty menu", { tag: "@smoke" }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubApi(page);
    await gotoHydrated(page);
    // The nav is there (its home link), so the count below is not read before it.
    await expect(
      page.getByRole("link", { name: "Reddoor Creative", exact: true }).first(),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Open menu" })).toHaveCount(0);
  });

  test(
    "an empty calendar offers a way through rather than a dead end",
    { tag: "@smoke" },
    async ({ page }) => {
      await stubApi(page, { slots: [] });
      await gotoHydrated(page);
      // Scoped to the message, so the query cannot pass on a mailto anywhere else
      // in the page whether or not this branch renders anything.
      const message = page.getByText(/nothing open in the next couple of weeks/);
      await expect(message).toBeVisible();
      await expect(message.getByRole("link", { name: "info@reddoorla.com" })).toBeVisible();
    },
  );

  test("a failed slot load can be retried in place", { tag: "@smoke" }, async ({ page }) => {
    let calls = 0;
    await page.route("**/api/slots**", async (route) => {
      calls += 1;
      await route.fulfill({
        status: calls === 1 ? 502 : 200,
        contentType: "application/json",
        body: JSON.stringify(
          calls === 1 ? { error: "We couldn’t load available times." } : { slots: SLOTS },
        ),
      });
    });
    await page.route("**/api/book", (route) => route.abort());

    await gotoHydrated(page);
    await expect(page.getByRole("alert")).toContainText("couldn’t load");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("button", { name: "8:00 AM", exact: true })).toBeVisible();
  });

  test("has no accessibility violations, once booked", { tag: "@smoke" }, async ({ page }) => {
    await stubApi(page, {
      bookBody: {
        success: true,
        startTime: "2026-08-19T09:30:00-06:00",
        endTime: "2026-08-19T10:00:00-06:00",
        eventId: "appt_Booked123",
      },
    });
    // As in the picker test below: reduced motion asked for here, and <main>'s
    // fade waited out, or every colour is measured mid-blend.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await gotoHydrated(page);
    await page.getByRole("button", { name: "8:30 AM", exact: true }).click();
    await page.locator("#book-name").fill("Pat Buyer");
    await page.locator("#book-email").fill("buyer@example.com");
    await page.getByRole("button", { name: "Confirm this time" }).click();
    await expect(page.getByRole("link", { name: "Add to Google Calendar" })).toBeVisible();
    await expect
      .poll(
        () =>
          page
            .locator("[data-page-transition]")
            .last()
            .evaluate((el) => Number(getComputedStyle(el).opacity)),
        { timeout: 15_000 },
      )
      .toBe(1);
    // The sections below the fold animate in as they are scrolled to.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await settleAnimations(page);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("has no accessibility violations, picker open", { tag: "@smoke" }, async ({ page }) => {
    await stubApi(page);
    // Set here rather than relied on from playwright.config.ts, whose
    // `use: { reducedMotion: "reduce" }` is NOT reaching the page — probed
    // 2026-08-18 on Playwright 1.62.1: matchMedia reports false and computed
    // transitionDuration is still 0.3s, while page.emulateMedia flips both. So
    // the selected button is caught mid-interpolation (white-on-red measured as
    // #d9d9d9 on #dd3b41, 3.1:1) unless this test asks for itself.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await gotoHydrated(page);
    await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
    await expect(page.locator("#book-name")).toBeVisible();

    // The layout also fades <main> in over 700ms after a 700ms delay, and that
    // fade is a Svelte JS transition — emulateMedia above cannot reach it, and
    // neither can the stylesheet. Measuring mid-fade blends every colour on the
    // page toward white. Same artifact industry-page.spec.ts documents for
    // animateIn, different mechanism.
    await expect
      .poll(
        () =>
          page
            .locator("[data-page-transition]")
            .last()
            .evaluate((el) => Number(getComputedStyle(el).opacity)),
        {
          timeout: 15_000,
        },
      )
      .toBe(1);

    await settleAnimations(page);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test(
    "has no accessibility violations, booking summary shown",
    { tag: "@smoke" },
    async ({ page }) => {
      await stubApi(page);
      await seedHandoff(page, {
        email: "buyer@example.com",
        name: "Pat Buyer",
        phone: "(555) 123-4567",
        applied: true,
      });
      // See the picker-open test above for why this is set per-test.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await gotoHydrated(page);
      await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
      await expect(page.getByRole("button", { name: "Use different details" })).toBeVisible();

      await expect
        .poll(
          () =>
            page
              .locator("[data-page-transition]")
              .last()
              .evaluate((el) => Number(getComputedStyle(el).opacity)),
          {
            timeout: 15_000,
          },
        )
        .toBe(1);

      await settleAnimations(page);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(results.violations).toEqual([]);
    },
  );
});

test.describe("in New York", () => {
  test.use({ timezoneId: "America/New_York" });

  test("the same slots read three hours later", { tag: "@smoke" }, async ({ page }) => {
    await stubApi(page);
    await gotoHydrated(page);
    // 09:00 Mountain is 11:00 Eastern. Same payload, different page — which is
    // the only proof that nothing is being echoed from the API.
    await expect(page.getByRole("button", { name: "11:00 AM", exact: true })).toBeVisible();
    await expect(page.getByText(/Times shown in your local time \(EDT\)/)).toBeVisible();
  });

  test(
    "the booking carries THIS visitor's zone, not a baked-in one",
    { tag: "@smoke" },
    async ({ page }) => {
      // The companion to the Los Angeles assertion: the zone has to follow the
      // visitor. A constant would have passed there and still confirmed every
      // Eastern booking in Pacific.
      const { bookCalls } = await stubApi(page);
      await gotoHydrated(page);

      await page.getByRole("button", { name: "11:00 AM", exact: true }).click();
      await page.locator("#book-name").fill("Pat Buyer");
      await page.locator("#book-email").fill("buyer@example.com");
      await page.getByRole("button", { name: "Confirm this time" }).click();

      await expect(page.getByRole("heading", { level: 1 })).toContainText("You’re on the calendar");
      expect(bookCalls[0].timezone).toBe("America/New_York");
    },
  );
});

test.describe("in Shanghai", () => {
  test.use({ timezoneId: "Asia/Shanghai" });

  test("one Mountain day splits across two local days", { tag: "@smoke" }, async ({ page }) => {
    await stubApi(page);
    await gotoHydrated(page);
    // The calendar's 09:00-17:00 Mountain window straddles local midnight here,
    // so the CRM's single "2026-08-19" bucket has to be torn in two. Wednesday
    // keeps only the late-evening pair; the 16:30 Mountain slot belongs to
    // Thursday morning. Grouping on the API's own day key would file all three
    // under Wednesday and label a 6:30 AM slot with the wrong date.
    await expect(page.getByRole("button", { name: /Wed/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "11:00 PM", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "11:30 PM", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "6:30 AM", exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: /Thu/ }).click();
    await expect(page.getByRole("button", { name: "6:30 AM", exact: true })).toBeVisible();
  });
});

// Without a Turnstile token, central ingest files the booking's row as spam and
// tells nobody at Reddoor. The suite runs with no sitekey, so these use the
// fixture page that has one.
test.describe("the booking's Turnstile token", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  async function bookOnFixture(page: Page) {
    await gotoHydrated(page, "/dev/schedule-turnstile");
    await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
    await page.locator("#book-name").fill("Pat Buyer");
    await page.locator("#book-email").fill("buyer@example.com");
    await page.getByRole("button", { name: "Confirm this time" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("You’re on the calendar");
  }

  /** A widget that mints only when the test says so, through __mint. */
  async function stubSlowWidget(page: Page) {
    await page.addInitScript(() => {
      const w = window as unknown as { turnstile: unknown; __mint?: () => void };
      w.turnstile = {
        render(_: HTMLElement, opts: { callback?: (t: string) => void }) {
          w.__mint = () => opts.callback?.("tok-late");
          return "w1";
        },
        reset: () => {},
        remove: () => {},
      };
    });
  }

  test("is sent with the booking", { tag: "@smoke" }, async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { turnstile: unknown }).turnstile = {
        render(_: HTMLElement, opts: { callback?: (t: string) => void }) {
          setTimeout(() => opts.callback?.("tok-1"), 50);
          return "w1";
        },
        reset: () => {},
        remove: () => {},
      };
    });
    const { bookCalls } = await stubApi(page);
    await bookOnFixture(page);
    expect(bookCalls).toHaveLength(1);
    expect(bookCalls[0].turnstileToken).toBe("tok-1");
  });

  test("leaving the page during the wait books nothing", { tag: "@smoke" }, async ({ page }) => {
    await stubSlowWidget(page);
    const { bookCalls } = await stubApi(page);
    await gotoHydrated(page, "/dev/schedule-turnstile");
    await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
    await page.locator("#book-name").fill("Pat Buyer");
    await page.locator("#book-email").fill("buyer@example.com");
    await page.getByRole("button", { name: "Confirm this time" }).click();
    await expect(page.getByRole("button", { name: "Booking", exact: true })).toBeVisible();

    // The token arrives as the page starts to fade out, still mounted.
    await page.evaluate(() => {
      const w = window as unknown as { __mint: () => void };
      new MutationObserver((_, o) => {
        o.disconnect();
        w.__mint();
      }).observe(document.getElementById("main-content")!, { childList: true });
      document.querySelector<HTMLAnchorElement>('a[href="/contact"]')!.click();
    });
    await expect(page).toHaveURL(/\/contact$/);
    await expect(page.locator("[data-page-transition]")).toHaveCount(1);
    expect(bookCalls).toEqual([]);
  });

  // The wait comes before anything is sent, with the picker still live.
  test("a time given up during the wait is not booked", { tag: "@smoke" }, async ({ page }) => {
    await stubSlowWidget(page);
    const { bookCalls } = await stubApi(page);
    await gotoHydrated(page, "/dev/schedule-turnstile");
    await page.getByRole("button", { name: "8:00 AM", exact: true }).click();
    await page.locator("#book-name").fill("Pat Buyer");
    await page.locator("#book-email").fill("buyer@example.com");
    await page.getByRole("button", { name: "Confirm this time" }).click();
    await expect(page.getByRole("button", { name: "Booking", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "8:30 AM", exact: true }).click();
    await page.evaluate(() => (window as unknown as { __mint: () => void }).__mint());
    const confirm = page.getByRole("button", { name: "Confirm this time" });
    await expect(confirm).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("wasn’t booked");
    expect(bookCalls).toEqual([]);

    await confirm.click();
    await page.evaluate(() => (window as unknown as { __mint: () => void }).__mint());
    await expect(page.getByRole("heading", { level: 1 })).toContainText("You’re on the calendar");
    expect(bookCalls.map((b) => b.startTime)).toEqual(["2026-08-19T09:30:00-06:00"]);
  });

  test(
    "never stops a booking when Cloudflare is unreachable",
    { tag: "@smoke" },
    async ({ page }) => {
      await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());
      const { bookCalls } = await stubApi(page);
      await bookOnFixture(page);
      expect(bookCalls).toHaveLength(1);
      expect(bookCalls[0]).not.toHaveProperty("turnstileToken");
    },
  );
});
