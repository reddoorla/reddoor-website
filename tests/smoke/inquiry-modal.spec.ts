import { test, expect } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { settleAnimations } from "./settle-animations";

// The two-form inquiry flow that industry landing-page CTAs open instead of
// navigating to /contact (MED-16 follow-up): an email-capture frame, then the
// five-question application wizard mirrored from the GHL survey.
//
// Exercised against /dev/a11y-fixtures rather than /medtech: the published
// document still points its CTAs at /contact until the content migration runs,
// so on the real page there is nothing to click yet. The fixture carries the
// same `#inquire` trigger the migrated content will.
const PATH = "/dev/a11y-fixtures";

// Pinned because this file asserts a wall-clock slot label ("8:00 AM"). The
// stubbed slot carries a MOUNTAIN offset, so the rendered time is whatever zone
// the browser is in: Pacific on the machines this was written on, UTC on a CI
// runner — where the same instant reads "3:00 PM" and the button is never
// found. Unpinned, the test asserted the author's timezone rather than the
// conversion, and passed locally for exactly that reason. schedule.spec.ts and
// appointment-links.spec.ts pin for the same reason; this file was the only
// zone-sensitive spec that did not.
test.use({ timezoneId: "America/Los_Angeles" });

// The modal opens on a click, so the page has to be hydrated first — a click
// dispatched before hydration is swallowed and the delegated listener never
// sees it. See the CI compile-storm note in the repo's other specs.
async function gotoHydrated(page: import("@playwright/test").Page, path: string = PATH) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });
}

/**
 * Wait out a client-side navigation. The layout crossfades routes (out 500ms,
 * in after a 700ms delay) and then scrolls to the top on a 600ms timer, so for
 * well over a second two copies of the page coexist and everything in them is
 * still moving — which Playwright reports as "element is not stable" or
 * "outside of the viewport" rather than as the transition it is.
 *
 * The overlapping pair used to be two <main> elements; `main` is now stable and
 * the keyed wrapper carrying `data-page-transition` is what doubles up and
 * fades. Waiting on `main` here would wait for nothing.
 */
async function settled(page: import("@playwright/test").Page) {
  await expect(page.locator("[data-page-transition]")).toHaveCount(1);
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
}

// Nothing here should ever reach central ingest. /api/inquiry is the modal's
// ONLY network call now — the CRM sync moved server-side behind that endpoint —
// so stubbing it is what keeps a test from producing a real lead. What the CRM
// receives is covered by src/lib/ghl/client.test.ts against a fetch stub; these
// tests own the browser's half of the contract: that the payload the endpoint
// needs actually goes up, in the right shapes.
//
// Turnstile's api.js is still aborted for determinism — the modal itself no
// longer mints CRM tokens, but nothing here should hit Cloudflare either.
async function stubInquiry(
  page: import("@playwright/test").Page,
  response: { status: number; body: Record<string, unknown> } = {
    status: 200,
    body: { success: true },
  },
) {
  const calls: Record<string, unknown>[] = [];
  await page.route("**/api/inquiry", async (route) => {
    calls.push(JSON.parse(route.request().postData() ?? "{}"));
    await route.fulfill({
      status: response.status,
      contentType: "application/json",
      body: JSON.stringify(response.body),
    });
  });

  await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());

  // A completed application now navigates to /schedule, which fetches slots on
  // mount. Stubbed so the suite never reaches the live calendar — and /api/book
  // with it, because that endpoint creates a REAL appointment on a real
  // person's calendar the moment a token is present in the dev server's env.
  await page.route("**/api/slots**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ slots: ["2026-08-19T09:00:00-06:00"] }),
    }),
  );
  const bookCalls: string[] = [];
  await page.route("**/api/book", async (route) => {
    bookCalls.push(route.request().url());
    await route.abort();
  });

  // A guard, not a fixture: the browser must never call the CRM directly again.
  // If the old widget fire is ever reintroduced, this fails the suite loudly
  // instead of quietly submitting a real lead from CI.
  const strayCrmCalls: string[] = [];
  await page.route("**/*.leadconnectorhq.com/**", async (route) => {
    strayCrmCalls.push(route.request().url());
    await route.abort();
  });

  return { calls, strayCrmCalls, bookCalls };
}

/**
 * Open the modal and submit a valid email, landing on question one. Returns the
 * dialog locator — the fixtures page renders every slice, so bare role queries
 * ("Next", "textbox"…) substring-match controls outside the modal (a
 * slideshow's "Next slide") and must stay scoped to it.
 */
async function throughStepOne(page: import("@playwright/test").Page, email = "buyer@example.com") {
  await page.getByRole("link", { name: "Open the inquiry modal" }).click();
  await page.locator("#inquiry-email").fill(email);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Inquire Now" }).click();
  await expect(
    dialog.getByRole("heading", { name: /What problems are you experiencing\?/ }),
  ).toBeVisible();
  return dialog;
}

test("the modal is closed until a CTA is clicked", { tag: "@smoke" }, async ({ page }) => {
  await gotoHydrated(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test(
  "an #inquire link opens the modal and focuses the email field",
  { tag: "@smoke" },
  async ({ page }) => {
    await stubInquiry(page);
    await gotoHydrated(page);

    await page.getByRole("link", { name: "Open the inquiry modal" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    // trapFocus sends focus to [data-autofocus] — without it a keyboard user
    // lands at the top of the page behind the overlay.
    await expect(page.locator("#inquiry-email")).toBeFocused();
  },
);

test(
  "submitting the email advances to the questions and posts the lead",
  { tag: "@smoke" },
  async ({ page }) => {
    const { calls, strayCrmCalls } = await stubInquiry(page);
    await gotoHydrated(page);

    await throughStepOne(page);

    // Central ingest got the lead the moment frame one submitted — a visitor who
    // bails on the questions is still captured.
    expect(calls).toHaveLength(1);
    expect(calls[0].email).toBe("buyer@example.com");
    // `data-inquire-step` on the trigger, so a lead can be traced to the section
    // that produced it. Trailing colon trimmed — the CMS title is "The Diagnosis:".
    expect(calls[0].step).toBe("The Diagnosis");
    // Honeypot must go up empty from a real fill, or every genuine submission
    // would be screened out server-side.
    expect(calls[0].botField).toBe("");

    // Everything the server-side CRM sync needs rides on this one POST. The API
    // cannot write real attribution, so the landing URL and referrer are what the
    // CRM's attribution note is composed from — if they stop going up, the note
    // silently becomes useless.
    expect(calls[0].sourceUrl).toContain("/dev/a11y-fixtures");
    expect(typeof calls[0].referrer).toBe("string");
    expect(calls[0].campaign).toBeTruthy();
    // The survey id selects BOTH the question set shown and the custom fields the
    // server is willing to write, so a wrong/missing one silently drops answers.
    expect(calls[0].surveyId).toBe("VfiN5rugWcATPw47P20U");

    // The browser must not talk to the CRM any more.
    expect(strayCrmCalls).toEqual([]);
  },
);

test(
  "an invalid email is rejected client-side and never reaches the server",
  { tag: "@smoke" },
  async ({ page }) => {
    const { calls, strayCrmCalls } = await stubInquiry(page);
    await gotoHydrated(page);

    await page.getByRole("link", { name: "Open the inquiry modal" }).click();
    await page.locator("#inquiry-email").fill("not-an-email");
    await page.getByRole("button", { name: "Inquire Now" }).click();

    await expect(page.getByRole("alert")).toContainText("valid email");
    expect(calls).toHaveLength(0);
    expect(strayCrmCalls).toEqual([]);
    // The field is marked invalid and points at the message, so the error is
    // reachable by screen reader rather than colour-only.
    await expect(page.locator("#inquiry-email")).toHaveAttribute("aria-invalid", "true");
  },
);

test(
  "a server error is surfaced and the visitor is not advanced",
  { tag: "@smoke" },
  async ({ page }) => {
    const { strayCrmCalls } = await stubInquiry(page, {
      status: 502,
      body: { error: "Ingest is down." },
    });
    await gotoHydrated(page);

    await page.getByRole("link", { name: "Open the inquiry modal" }).click();
    await page.locator("#inquiry-email").fill("buyer@example.com");
    await page.getByRole("button", { name: "Inquire Now" }).click();

    await expect(page.getByRole("alert")).toContainText("Ingest is down.");
    await expect(page.getByRole("status")).toHaveCount(0);
    // Ingest is the system of record: when it rejects the lead the endpoint never
    // reaches its CRM sync at all, so nothing is left holding the only copy.
    // The visitor stays on the email frame rather than being marched onward.
    await expect(page.locator("#inquiry-email")).toBeVisible();
    expect(strayCrmCalls).toEqual([]);
  },
);

test(
  "the full application: five questions, contact details, both submissions",
  { tag: "@smoke" },
  async ({ page }) => {
    const { calls, strayCrmCalls } = await stubInquiry(page);
    await gotoHydrated(page);
    const dialog = await throughStepOne(page);

    // Q1 — problems (checkboxes; multiple allowed).
    await dialog.getByRole("checkbox", { name: "Outdated sales and marketing materials" }).check();
    await dialog
      .getByRole("checkbox", { name: "Using DIY tools with little or no success" })
      .check();
    await dialog.getByRole("button", { name: "Next" }).click();

    // Q2 — website (free text).
    await expect(dialog.getByRole("heading", { name: /check out your work/ })).toBeVisible();
    await dialog.getByRole("textbox").fill("https://buyer.example.com");
    await dialog.getByRole("button", { name: "Next" }).click();

    // Q3 — goals.
    await expect(dialog.getByRole("heading", { name: /goals for this project/ })).toBeVisible();
    await dialog.getByRole("checkbox", { name: "Confidence to compete in new markets" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();

    // Q4 — stakeholders (radio).
    await expect(dialog.getByRole("heading", { name: /anyone else involved/ })).toBeVisible();
    await dialog.getByRole("radio", { name: "My business partner" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();

    // Q5 — the budget gate (radio). "Yes" continues to the calendar; the "No"
    // path has its own test below.
    await expect(dialog.getByRole("heading", { name: /expect to pay/ })).toBeVisible();
    await dialog.getByRole("radio", { name: "Yes" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();

    // Contact frame.
    await expect(dialog.getByRole("heading", { name: /how do we reach you/ })).toBeVisible();
    await page.locator("#inquiry-name").fill("Pat Buyer");
    await page.locator("#inquiry-phone").fill("(555) 123-4567");
    await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
    await dialog.getByRole("button", { name: "Submit Application" }).click();

    // A finished application hands off to the calendar rather than stopping on a
    // thank-you: booking runs in PARALLEL with vetting, so the confirmation lands
    // as /schedule's own headline and the next action is already on screen.
    await expect(page).toHaveURL(/\/schedule$/);
    // By name, not by level: the layout crossfades between routes, so the old
    // page's <h1> is still in the DOM for the ~1.2s the transition takes and a
    // level-1 query resolves to both pages at once.
    await expect(page.getByRole("heading", { name: /your application is in/ })).toBeVisible();

    // Two ingest submissions: the step-one capture and the full application.
    expect(calls).toHaveLength(2);
    const application = calls[1];
    expect(application.email).toBe("buyer@example.com");
    expect(application.name).toBe("Pat Buyer");
    expect(application.phone).toBe("(555) 123-4567");
    expect(application.smsConsent).toBe(true);
    const answers = application.answers as { label: string; value: string | string[] }[];
    expect(answers).toHaveLength(5);
    expect(answers[0].value).toEqual([
      "Outdated sales and marketing materials",
      "Using DIY tools with little or no success",
    ]);
    expect(answers[1].value).toBe("https://buyer.example.com");
    expect(answers[4].value).toBe("Yes");

    // `fields` is the same answers keyed by CRM FIELD ID — the payload the server
    // turns into the contact's custom fields. Asserted by value shape, not by
    // substring: the CRM matches option strings byte-for-byte and stores checkbox
    // answers as arrays, so a checkbox arriving as a bare string would silently
    // unmap the answer from the contact record while any grep still passed.
    const fields = application.fields as Record<string, string | string[]>;
    // Checkboxes as arrays, in the order they were ticked…
    expect(fields["vlLzA6TsJhHkmvmf6ArR"]).toEqual([
      "Outdated sales and marketing materials",
      "Using DIY tools with little or no success",
    ]);
    expect(fields["K0obgvYezsY9MX088GFN"]).toEqual(["Confidence to compete in new markets"]);
    // …radios as a single string, not a one-element array…
    expect(fields["iRpYADswmWvMc0hnWtrT"]).toBe("My business partner");
    expect(fields["xW6eFrHUFBNQCijp1mOM"]).toBe("Yes");
    // …and free text as a string. `website` names a STANDARD contact field, so the
    // server routes it out of the custom-field write (see ghl/client).
    expect(fields["website"]).toBe("https://buyer.example.com");

    // Consent is NOT carried as a field value. The browser sends the boolean and
    // the server writes the CRM's exact stored sentence itself, so a client can
    // never assert consent on a visitor's behalf.
    expect(fields["K6hRBtIufgEo0ZuJfDPD"]).toBeUndefined();
    expect(application.smsConsent).toBe(true);

    // The details cross to the booking page in sessionStorage, so nobody is asked
    // for their name a third time in one sitting. Deliberately NOT query params —
    // those would put a real person's contact details into the browser history
    // and the Referer of every request the page makes.
    await page.getByRole("button", { name: "8:00 AM" }).click();
    // Scoped to the booking form by class: the layout crossfade keeps the
    // outgoing page — modal form and all — mounted for ~1.2s, so a bare `form`
    // matches two elements here.
    const booking = page.locator("form.details");
    await expect(booking).toContainText("Booking as");
    await expect(booking).toContainText("Pat Buyer");
    await expect(booking).toContainText("buyer@example.com");
    await expect(booking).toContainText("(555) 123-4567");
    // Not asked again at all — the whole point of carrying them across.
    await expect(page.locator("#book-name")).toHaveCount(0);
    // And nothing personal ended up in the URL on the way here.
    expect(page.url()).not.toContain("buyer@example.com");
    expect(page.url()).not.toContain("Pat");

    expect(strayCrmCalls).toEqual([]);
  },
);

test(
  "a No at the budget gate lands on /not-a-fit, not the calendar",
  { tag: "@smoke" },
  async ({ page }) => {
    const { calls, strayCrmCalls, bookCalls } = await stubInquiry(page);
    await gotoHydrated(page);
    const dialog = await throughStepOne(page);

    // Every other question skipped — they are optional, and the gate must route
    // on its own answer, not on how much else was filled in.
    for (let i = 0; i < 4; i++) await dialog.getByRole("button", { name: "Next" }).click();
    await expect(dialog.getByRole("heading", { name: /expect to pay/ })).toBeVisible();
    await dialog.getByRole("radio", { name: "No" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();

    await page.locator("#inquiry-name").fill("Pat Modest");
    await page.locator("#inquiry-phone").fill("(555) 123-4567");
    await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
    await dialog.getByRole("button", { name: "Submit Application" }).click();

    // The official page, not the scheduler.
    await expect(page).toHaveURL(/\/not-a-fit$/);
    await expect(page.getByRole("heading", { name: /straight with us/i })).toBeVisible();

    // The application still submitted in full — the No is an answer worth
    // recording, and the server marks the CRM record from it.
    expect(calls).toHaveLength(2);
    const fields = calls[1].fields as Record<string, string | string[]>;
    expect(fields["xW6eFrHUFBNQCijp1mOM"]).toBe("No");

    // No booking handoff was written: /schedule visited later in this tab must
    // treat them as a cold visitor, not offer to book the person who opted out.
    expect(await page.evaluate(() => sessionStorage.getItem("reddoor:inquiry"))).toBeNull();
    expect(bookCalls).toEqual([]);
    expect(strayCrmCalls).toEqual([]);
  },
);

test("the contact frame enforces name, phone and consent", { tag: "@smoke" }, async ({ page }) => {
  const { calls } = await stubInquiry(page);
  await gotoHydrated(page);
  const dialog = await throughStepOne(page);

  // Skip every question — they are optional, matching the survey.
  for (let i = 0; i < 5; i++) {
    await dialog.getByRole("button", { name: "Next" }).click();
  }
  await expect(dialog.getByRole("heading", { name: /how do we reach you/ })).toBeVisible();

  await dialog.getByRole("button", { name: "Submit Application" }).click();

  // All three messages, each tied to its field for AT.
  await expect(page.locator("#inquiry-name-error")).toContainText("name");
  await expect(page.locator("#inquiry-phone-error")).toContainText("ten-digit");
  await expect(page.locator("#inquiry-consent-error")).toContainText("consent");
  await expect(page.locator("#inquiry-name")).toHaveAttribute("aria-invalid", "true");

  // Nothing was submitted beyond the step-one capture.
  expect(calls).toHaveLength(1);
});

test("Back preserves what was already answered", { tag: "@smoke" }, async ({ page }) => {
  await stubInquiry(page);
  await gotoHydrated(page);
  const dialog = await throughStepOne(page);

  const first = page.getByRole("checkbox", {
    name: "Bigger companies are squeezing out small and medium-sized businesses",
  });
  await first.check();
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(dialog.getByRole("heading", { name: /check out your work/ })).toBeVisible();

  await dialog.getByRole("button", { name: "Back" }).click();
  await expect(first).toBeChecked();
});

test(
  "closing mid-wizard resumes where the visitor left off",
  { tag: "@smoke" },
  async ({ page }) => {
    await stubInquiry(page);
    await gotoHydrated(page);
    const dialog = await throughStepOne(page);

    await dialog.getByRole("button", { name: "Next" }).click();
    await expect(dialog.getByRole("heading", { name: /check out your work/ })).toBeVisible();

    // Escape closes; the email is already captured, so reopening must not march
    // the visitor back through frame one — that is how applications get abandoned.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("link", { name: "Open the inquiry modal" }).click();
    await expect(dialog.getByRole("heading", { name: /check out your work/ })).toBeVisible();
  },
);

test(
  "moving between frames lands focus on the new frame's heading",
  { tag: "@smoke" },
  async ({ page }) => {
    await stubInquiry(page);
    await gotoHydrated(page);
    const dialog = await throughStepOne(page);

    // Without this, a keyboard or screen-reader user is left on a button that
    // no longer exists after the frame swap.
    await expect(dialog.getByRole("heading", { name: /What problems/ })).toBeFocused();
    await dialog.getByRole("button", { name: "Next" }).click();
    await expect(dialog.getByRole("heading", { name: /check out your work/ })).toBeFocused();
  },
);

// The modal is ONE frame that says "you are at step one". The other two steps
// are drawn to place it in the framework, not to be picked. An earlier pass
// built them as a real tablist, which promised keyboard movement and panel
// switching the design never intended — this locks them back down to scenery.
test("the step row is decorative, not a set of controls", async ({ page }) => {
  await stubInquiry(page);
  await gotoHydrated(page);
  await page.getByRole("link", { name: "Open the inquiry modal" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".inquiry-step")).toHaveCount(1);
  // No tab semantics anywhere, and nothing in the row is reachable by keyboard.
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByRole("tabpanel")).toHaveCount(0);
  await expect(dialog.locator(".inquiry-steps button, .inquiry-steps a")).toHaveCount(0);
  // Nor does it invite a click it cannot answer. The `cursor: pointer` these
  // carried as tabs outlived the tabs themselves, which reads as three broken
  // buttons to anyone who moves a mouse across the row.
  for (const el of await dialog.locator(".inquiry-step").all()) {
    await expect(el).toHaveCSS("cursor", "auto");
  }
  // Hidden from AT: the copy below already names the step, so the run of
  // numbers and labels would only be read out in front of it.
  await expect(dialog.locator(".inquiry-steps")).toHaveAttribute("aria-hidden", "true");

  // Only step one is drawn as current: its subtitle and its chevron.
  await expect(dialog.locator(".inquiry-step.is-active")).toHaveCount(1);
  await expect(dialog.locator(".inquiry-step-arrow")).toHaveCount(1);
  await expect(dialog.locator(".inquiry-step-sub")).toHaveCount(1);

  // And the frame always shows step one's copy.
  await expect(dialog).toContainText("We audit your marketing deliverables");
});

test(
  "the step row offers no controls and is hidden from AT",
  { tag: "@smoke" },
  async ({ page }) => {
    await stubInquiry(page);
    await gotoHydrated(page);
    await page.getByRole("link", { name: "Open the inquiry modal" }).click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.locator(".inquiry-steps :is(button, a, [tabindex], [role=tab], [role=tabpanel])"),
    ).toHaveCount(0);
    await expect(dialog.locator(".inquiry-steps")).toHaveAttribute("aria-hidden", "true");
    await expect(dialog).toContainText("We audit your marketing deliverables");
  },
);

test("opening the modal arrests scroll without shifting the page sideways", async ({ page }) => {
  await stubInquiry(page);
  await gotoHydrated(page);

  // A wide element whose left edge would move if the reserved scrollbar space
  // collapsed when the bar was hidden.
  const probe = page.locator("h1").first();
  const before = await probe.evaluate((el) => el.getBoundingClientRect().left);

  await page.getByRole("link", { name: "Open the inquiry modal" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  const locked = await page.evaluate(() => ({
    overflow: getComputedStyle(document.body).overflow,
    gutter: document.documentElement.style.scrollbarGutter,
  }));
  expect(locked.overflow).toBe("hidden");
  // The gutter is what holds the layout still; on engines without it the
  // component pads the body instead, and the probe assertion below still binds.
  expect(locked.gutter).toBe("stable");

  const after = await probe.evaluate((el) => el.getBoundingClientRect().left);
  expect(after).toBe(before);

  // Scroll really is arrested. The layout's hydration afterNavigate can still
  // scroll to the top on its 600ms timer here, so the wheel must never take the
  // page further down; it may legitimately land at 0.
  const y0 = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(y0);

  // …and everything is put back on close.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.body).overflow))
    .not.toBe("hidden");
});

test(
  "the open modal holds the page still, and closing it lets the page scroll",
  { tag: "@smoke" },
  async ({ page }) => {
    await stubInquiry(page);
    await gotoHydrated(page);

    await page.getByRole("link", { name: "Open the inquiry modal" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    // A wheel is not awaited by Playwright, so an unchanged scrollY right after
    // one proves nothing; the lock itself is read instead.
    const bodyOverflow = () => page.evaluate(() => getComputedStyle(document.body).overflow);
    await expect.poll(bodyOverflow).toBe("hidden");

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(bodyOverflow).not.toBe("hidden");
    // Where the page sits after the click is not something to measure from: the
    // layout's afterNavigate also fires on hydration and scrolls to the top on a
    // 600ms timer, which can land between the click scrolling the trigger into
    // view and any read taken here, leaving scrollY at 0 with nowhere to wheel
    // up to. Start from the top instead. That timer only ever scrolls TO 0, so a
    // scrollY above 0 after a downward wheel is the wheel's doing and nothing else.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(async () => {
      await page.mouse.wheel(0, 600);
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    }).toPass();
  },
);

test(
  "Escape closes the modal and returns focus to the trigger",
  { tag: "@smoke" },
  async ({ page }) => {
    await stubInquiry(page);
    await gotoHydrated(page);

    const trigger = page.getByRole("link", { name: "Open the inquiry modal" });
    await trigger.click();
    await expect(page.getByRole("dialog")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // WCAG 2.4.3: focus must not be dumped at the top of the document.
    await expect(trigger).toBeFocused();
  },
);

// Axe over each distinct frame of the flow, not just the first one — the
// wizard's fieldsets, option rows and error wiring are exactly the markup a
// regression would land in.
test("no frame of the flow has axe violations", { tag: "@smoke" }, async ({ page }) => {
  await stubInquiry(page);
  await gotoHydrated(page);
  await page.getByRole("link", { name: "Open the inquiry modal" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  // `toBeVisible` resolves the moment the node is in the DOM and not
  // display:none — which, mid open-transition, is at an opacity near 0. Scanning
  // there measures blended colours (the red label reads #d9393f rather than
  // #D71920) and reports a contrast failure that does not exist once the modal
  // has settled. Wait for the real end state before auditing.
  await expect
    .poll(() =>
      page.locator(".inquiry-wrap").evaluate((el) => Number(getComputedStyle(el).opacity)),
    )
    .toBe(1);

  const scan = async () => {
    await settleAnimations(page);
    return new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
  };

  // Frame one (email).
  expect((await scan()).violations).toEqual([]);

  // A question frame, with an error-free selection in place.
  await page.locator("#inquiry-email").fill("buyer@example.com");
  await page.getByRole("button", { name: "Inquire Now" }).click();
  await expect(dialog.getByRole("heading", { name: /What problems/ })).toBeVisible();
  await dialog.getByRole("checkbox", { name: "Outdated sales and marketing materials" }).check();
  expect((await scan()).violations).toEqual([]);

  // The contact frame, including its validation-error state.
  for (let i = 0; i < 5; i++) await dialog.getByRole("button", { name: "Next" }).click();
  await expect(dialog.getByRole("heading", { name: /how do we reach you/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Submit Application" }).click();
  await expect(page.locator("#inquiry-name-error")).toBeVisible();
  expect((await scan()).violations).toEqual([]);
});

test("only step one is drawn, at full red", async ({ page }) => {
  await stubInquiry(page);
  await gotoHydrated(page);
  await page.getByRole("link", { name: "Open the inquiry modal" }).click();
  await expect
    .poll(() =>
      page.locator(".inquiry-wrap").evaluate((el) => Number(getComputedStyle(el).opacity)),
    )
    .toBe(1);

  const colors = await page
    .locator(".inquiry-step")
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).color));

  expect(colors).toEqual(["rgb(215, 25, 32)"]);
});

// A CTA can name the section it sits in via data-inquire-step, so a captured
// lead traces back to where it was opened. These two triggers on the fixture —
// one with a step that is deliberately NOT steps[0], one with no step at all —
// pin both halves of that: the attribute is read when present, and there is a
// sane fallback when it isn't.
test(
  "a CTA's data-inquire-step is the step sent to ingest, over the steps[0] fallback",
  { tag: "@smoke" },
  async ({ page }) => {
    const { calls } = await stubInquiry(page);
    await gotoHydrated(page);

    // This trigger carries data-inquire-step="The Rollout" — the LAST framework
    // step, chosen to differ from steps[0] ("The Diagnosis") so a pass proves the
    // attribute was read rather than the fallback happening to match.
    await page.getByRole("link", { name: "Open inquiry from the rollout step" }).click();
    await page.locator("#inquiry-email").fill("buyer@example.com");
    await page.getByRole("dialog").getByRole("button", { name: "Inquire Now" }).click();

    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0].step).toBe("The Rollout");
  },
);

test(
  "a CTA with no data-inquire-step falls back to the first framework step",
  { tag: "@smoke" },
  async ({ page }) => {
    const { calls } = await stubInquiry(page);
    await gotoHydrated(page);

    // The bare trigger names no step; the lead must still trace to the first
    // framework step rather than being attributed to nothing.
    await page.getByRole("link", { name: "Open inquiry with no step attribute" }).click();
    await page.locator("#inquiry-email").fill("buyer@example.com");
    await page.getByRole("dialog").getByRole("button", { name: "Inquire Now" }).click();

    await expect.poll(() => calls.length).toBe(1);
    // steps[0] is the iconColumns first title, "The Diagnosis:", colon trimmed.
    expect(calls[0].step).toBe("The Diagnosis");
  },
);

// The CRM sync lives behind /api/inquiry, so an ingest failure means the whole
// endpoint failed and nothing reached the CRM either — ingest is the system of
// record and the CRM must never hold an application it rejected. Step one
// succeeds (so the visitor reaches the wizard); the application POST fails.
test(
  "an application-step ingest failure surfaces the error and holds the visitor",
  { tag: "@smoke" },
  async ({ page }) => {
    const calls: Record<string, unknown>[] = [];
    await page.route("**/api/inquiry", async (route) => {
      calls.push(JSON.parse(route.request().postData() ?? "{}"));
      const failing = calls.length >= 2; // 1 = email capture (ok), 2 = application (fail)
      await route.fulfill({
        status: failing ? 502 : 200,
        contentType: "application/json",
        body: JSON.stringify(failing ? { error: "Ingest is down." } : { success: true }),
      });
    });
    await page.route("**/challenges.cloudflare.com/**", (route) => route.abort());
    const strayCrmCalls: string[] = [];
    await page.route("**/*.leadconnectorhq.com/**", async (route) => {
      strayCrmCalls.push(route.request().url());
      await route.abort();
    });

    await gotoHydrated(page);
    const dialog = await throughStepOne(page);

    for (let i = 0; i < 5; i++) await dialog.getByRole("button", { name: "Next" }).click();
    await page.locator("#inquiry-name").fill("Pat Buyer");
    await page.locator("#inquiry-phone").fill("(555) 123-4567");
    await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
    await dialog.getByRole("button", { name: "Submit Application" }).click();

    // The failure is surfaced and the visitor is held on the contact frame rather
    // than marched to the thank-you, so the application can be retried.
    await expect(dialog.getByRole("alert")).toContainText("Ingest is down.");
    await expect(dialog.getByRole("heading", { name: /how do we reach you/ })).toBeVisible();
    await expect(dialog.getByRole("status")).toHaveCount(0);
    // Both POSTs were attempted; neither reached the CRM from the browser.
    expect(calls).toHaveLength(2);
    expect(strayCrmCalls).toEqual([]);
  },
);

// The resume path is only for a mid-wizard abandon. A FINISHED application must
// reopen clean — otherwise the next visitor on a shared machine is greeted by
// the last one's thank-you, or worse, their half-filled contact frame.
test(
  "reopening after a completed application starts a fresh email frame",
  { tag: "@smoke" },
  async ({ page }) => {
    await stubInquiry(page);
    await gotoHydrated(page);
    const dialog = await throughStepOne(page);

    // Blow through the optional questions, fill contact, submit.
    for (let i = 0; i < 5; i++) await dialog.getByRole("button", { name: "Next" }).click();
    await page.locator("#inquiry-name").fill("Pat Buyer");
    await page.locator("#inquiry-phone").fill("(555) 123-4567");
    await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
    await dialog.getByRole("button", { name: "Submit Application" }).click();
    await expect(page).toHaveURL(/\/schedule$/);

    // Back to the landing page — the browser Back button after a booking hand-off
    // is an ordinary thing to do, and it is how a shared machine ends up showing
    // the next person whatever the last one left behind.
    await page.goBack();
    await settled(page);

    await page.getByRole("link", { name: "Open the inquiry modal" }).click();
    const reopened = page.getByRole("dialog");
    // Back at frame one with an empty field — not the thank-you, not the contact form.
    await expect(reopened.locator("#inquiry-email")).toBeVisible();
    await expect(reopened.locator("#inquiry-email")).toHaveValue("");
    await expect(reopened.getByText("your application is in")).toHaveCount(0);
  },
);

// ── Resuming from the CRM's chase link ────────────────────────────────────
//
// A-102-1 chases a lead who gave their email and never finished the questions.
// Its message links back with `?email=&full_name=&phone=`. The point of that
// chase is that step one ALREADY succeeded — so the link must not land them on
// the email field, and must not file their email a second time.

// A bare "no calls yet" can run before a wrong POST: the modal holds its own
// submit for its first 2.5s, and a sent one may still be on its way. So the
// clock (which the test installs) is run past that hold, and the page sends a
// marker of its own: any post it made before that is in the list returned.
async function postsSoFar(
  page: import("@playwright/test").Page,
  calls: Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  await page.clock.runFor(5_000);
  await page.evaluate(() =>
    fetch("/api/inquiry", { method: "POST", body: JSON.stringify({ marker: true }) }),
  );
  expect(calls.at(-1)).toEqual({ marker: true });
  return calls.slice(0, -1);
}

const CHASE = `${PATH}?email=pat%40example.com&full_name=Pat%20Buyer&phone=(310)%20555-0101`;

test("a chase link opens straight into the questions", { tag: "@smoke" }, async ({ page }) => {
  const { calls } = await stubInquiry(page);
  await page.clock.install();
  await gotoHydrated(page, CHASE);

  // Open, past the email frame, and on question one.
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator("#inquiry-email")).toHaveCount(0);
  await expect(page.getByText("What problems are you experiencing?")).toBeVisible();

  // And nothing was submitted on arrival — their email is already on record,
  // and re-posting it would file a second lead for the same person.
  expect(await postsSoFar(page, calls)).toEqual([]);
});

test("the address does not linger in the URL", { tag: "@smoke" }, async ({ page }) => {
  // gtag.js is deferred until first interaction, so it must find this already
  // cleaned — that ordering is the only thing keeping a lead's address out of
  // analytics.
  await stubInquiry(page);
  await gotoHydrated(page, CHASE);

  await expect.poll(() => new URL(page.url()).search).toBe("");
  expect(page.url()).not.toContain("pat@example.com");
  expect(page.url()).not.toContain("pat%40example.com");
});

test(
  "the name and phone carry through to the contact frame",
  { tag: "@smoke" },
  async ({ page }) => {
    const { calls } = await stubInquiry(page);
    await gotoHydrated(page, CHASE);
    const dialog = page.getByRole("dialog");

    // The same five questions the full-flow test walks, entered from the resume
    // point rather than through step one.
    await dialog.getByRole("checkbox", { name: "Outdated sales and marketing materials" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();
    await dialog.getByRole("textbox").fill("https://buyer.example.com");
    await dialog.getByRole("button", { name: "Next" }).click();
    await dialog.getByRole("checkbox", { name: "Confidence to compete in new markets" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();
    await dialog.getByRole("radio", { name: "My business partner" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();
    await dialog.getByRole("radio", { name: "Yes" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();

    // Arrived with both fields already filled — the whole point of the link.
    await expect(dialog.getByRole("heading", { name: /how do we reach you/ })).toBeVisible();
    await expect(page.locator("#inquiry-name")).toHaveValue("Pat Buyer");
    await expect(page.locator("#inquiry-phone")).toHaveValue("(310) 555-0101");

    await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
    // The submit is the first request the visitor makes, so waiting on it
    // proves nothing went up before it; the count then shows it is the only one.
    const posted = page.waitForResponse("**/api/inquiry");
    await dialog.getByRole("button", { name: "Submit Application" }).click();
    await posted;
    expect(calls).toHaveLength(1);

    // And the address from the link is what reaches the server, unretyped.
    expect(calls[0].email).toBe("pat@example.com");
    expect(calls[0].name).toBe("Pat Buyer");
  },
);

test("a link with no usable address just shows the page", { tag: "@smoke" }, async ({ page }) => {
  // No modal thrown over the page for a malformed link — but the params still
  // go, so a broken link leaves nothing behind either.
  await stubInquiry(page);
  await gotoHydrated(page, `${PATH}?email=not-an-address&phone=(310)%20555-0101`);

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).search).toBe("");
});

// ── A link that opens the pop-up with no address (`?inquire=1`) ──────────
//
// Tim's email drip (#rd-clients-by-design, 2026-12-04) links to the offer page
// and needs the questionnaire already up when it lands. Its readers have given
// us nothing yet, so there is no address to resume from: the link opens the
// pop-up on frame one, empty, the same as clicking an Inquire CTA would. Its
// CRM variant appends `&email={{contact.email}}`, which a test send renders as
// the literal merge tag, so an address that does not parse must still open.

const OPEN_LINK = `${PATH}?inquire=1&utm_source=email&utm_campaign=drip`;

test(
  "?inquire=1 opens the pop-up on its empty first frame",
  { tag: "@smoke" },
  async ({ page }) => {
    const { calls } = await stubInquiry(page);
    await gotoHydrated(page, OPEN_LINK);

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // Frame one, empty: where the visitor gives their address. Not the
    // questions, which are only for someone whose address we already have.
    await expect(dialog.locator("#inquiry-email")).toBeVisible();
    await expect(dialog.locator("#inquiry-email")).toHaveValue("");
    await expect(dialog.getByText("What problems are you experiencing?")).toHaveCount(0);
    // Keyboard users start in the field it asks for, and Escape gets them out.
    await expect(dialog.locator("#inquiry-email")).toBeFocused();
    // Opening is not submitting. The first request is the one the visitor
    // makes by pressing Inquire Now, and the count shows it is the only one.
    await dialog.locator("#inquiry-email").fill("buyer@example.com");
    const posted = page.waitForResponse("**/api/inquiry");
    await dialog.getByRole("button", { name: "Inquire Now" }).click();
    await posted;
    expect(calls).toHaveLength(1);
    expect(calls[0].email).toBe("buyer@example.com");

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  },
);

test("?inquire=1 opens exactly one pop-up, the page's own", { tag: "@smoke" }, async ({ page }) => {
  // The fixture mounts three instances, two of them keyed. The link names no
  // key, so only the unkeyed one answers it, as with a bare `#inquire` CTA.
  await stubInquiry(page);
  await gotoHydrated(page, OPEN_LINK);

  await expect(page.getByRole("dialog")).toHaveCount(1);
  // The A-101 question set is the unkeyed instance's; the keyed two run /digital's.
  const dialog = page.getByRole("dialog");
  await dialog.locator("#inquiry-email").fill("buyer@example.com");
  await dialog.getByRole("button", { name: "Inquire Now" }).click();
  await expect(
    dialog.getByRole("heading", { name: /What problems are you experiencing\?/ }),
  ).toBeVisible();
});

test(
  "?inquire=1 leaves the address bar, keeping only the utm params",
  { tag: "@smoke" },
  async ({ page }) => {
    // Stripped like the chase link's params, so a reload or a shared link does
    // not pop the dialog again; utm_* stay because the CRM's attribution note
    // is built from the `location.href` the modal posts.
    await stubInquiry(page);
    await gotoHydrated(page, OPEN_LINK);

    await expect(page.getByRole("dialog")).toBeVisible();
    await expect.poll(() => new URL(page.url()).search).toBe("?utm_source=email&utm_campaign=drip");
  },
);

// SvelteKit's own replaceState keeps the address the page arrived with in the
// history entry and goes back to that, so the pop-up opened again (#421).
test(
  "Back to an ?inquire=1 page does not open the pop-up again",
  { tag: "@smoke" },
  async ({ page }) => {
    await stubInquiry(page);
    await gotoHydrated(page, OPEN_LINK);
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.locator('footer a[href="/about"]').first().click();
    await page.waitForURL("**/about");
    await settled(page);
    await page.goBack();
    // The address changes before the page does; this link is only on the page.
    await expect(page.getByRole("link", { name: "Open the inquiry modal" })).toBeVisible();
    await settled(page);
    expect(new URL(page.url()).search).toBe("?utm_source=email&utm_campaign=drip");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  },
);

test(
  "?inquire=1 with an unrendered merge tag still opens, empty",
  { tag: "@smoke" },
  async ({ page }) => {
    // The CRM variant of the drip link, as a test send renders it. Without
    // `inquire` this address opens nothing (the chase-link block above); with
    // it, the visitor gets frame one and the tag is never shown to them.
    const { calls } = await stubInquiry(page);
    await gotoHydrated(page, `${PATH}?inquire=1&email=%7B%7Bcontact.email%7D%7D`);

    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("#inquiry-email")).toBeVisible();
    await expect(dialog.locator("#inquiry-email")).toHaveValue("");
    await expect.poll(() => new URL(page.url()).search).toBe("");

    // The first request is the visitor's own Inquire Now; the count shows it is the only one.
    await dialog.locator("#inquiry-email").fill("buyer@example.com");
    const posted = page.waitForResponse("**/api/inquiry");
    await dialog.getByRole("button", { name: "Inquire Now" }).click();
    await posted;
    expect(calls).toHaveLength(1);
    expect(calls[0].email).toBe("buyer@example.com");
  },
);

test(
  "?inquire=1 with a real address still resumes into the questions",
  { tag: "@smoke" },
  async ({ page }) => {
    // The CRM variant once the merge tag renders: the chase-link resume wins,
    // unchanged, so the address is not asked for twice or filed a second time.
    const { calls } = await stubInquiry(page);
    await page.clock.install();
    await gotoHydrated(page, `${PATH}?inquire=1&email=pat%40example.com`);

    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(page.locator("#inquiry-email")).toHaveCount(0);
    await expect(page.getByText("What problems are you experiencing?")).toBeVisible();
    expect(await postsSoFar(page, calls)).toEqual([]);
  },
);

// ── The /digital funnel ─────────────────────────────────────────────────────
//
// A second InquiryModal instance on the fixtures page, opened by its own
// trigger (`data-inquire="digital"`, not a bare `#inquire` link) so it never
// competes with the A-101 triggers exercised above. Proves the wizard posts
// /digital's own custom field ids and never medtech's budget-gate field
// (xW6eFrHUFBNQCijp1mOM) — a /digital submission can therefore never be
// routed to /not-a-fit, which reads that field to decide.

test(
  "the digital funnel submits its own fields and never the budget gate",
  { tag: "@smoke" },
  async ({ page }) => {
    const { calls, strayCrmCalls } = await stubInquiry(page);
    await gotoHydrated(page);

    await page.getByRole("button", { name: "Open the digital inquiry" }).click();
    const dialog = page.getByRole("dialog");
    await page.locator("#inquiry-email").fill("digital-smoke@example.test");
    await dialog.getByRole("button", { name: "Inquire Now" }).click();

    // Q1 — needs (checkbox).
    await expect(
      dialog.getByRole("heading", { name: /What do you need help with\?/ }),
    ).toBeVisible();
    await dialog.getByRole("checkbox", { name: "A new website" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();

    // Q2 — website (free text). Deliberately skipped: a startup has no site yet,
    // and the flow must allow it.
    await expect(
      dialog.getByRole("heading", { name: /Where can we see your current website\?/ }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Next" }).click();

    // Q3 — goal (radio).
    await expect(
      dialog.getByRole("heading", { name: /main job your website needs to do/ }),
    ).toBeVisible();
    await dialog.getByRole("radio", { name: "Bring in leads and calls" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();

    // Q4 — stakeholders (radio).
    await expect(dialog.getByRole("heading", { name: /anyone else involved/ })).toBeVisible();
    await dialog.getByRole("radio", { name: "Just myself" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();

    // Q5 — budget (radio). This is /digital's OWN budget question
    // (2gNEfoXr5XwltWMFhaxS), not medtech's $10k+ gate.
    await expect(dialog.getByRole("heading", { name: /budget for this project/ })).toBeVisible();
    await dialog.getByRole("radio", { name: "Under $5,000" }).check();
    await dialog.getByRole("button", { name: "Next" }).click();

    // Contact frame.
    await expect(dialog.getByRole("heading", { name: /how do we reach you/ })).toBeVisible();
    await page.locator("#inquiry-name").fill("Digital Smoke");
    await page.locator("#inquiry-phone").fill("(310) 555-0102");
    await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
    await dialog.getByRole("button", { name: "Submit Application" }).click();

    // The scheduler, never the medtech opt-out page — see the header comment.
    // Asserted as the URL it DOES reach: a `not.toHaveURL(/not-a-fit/)` would
    // pass instantly against the pre-navigation URL and could never fail.
    await expect(page).toHaveURL(/\/schedule$/);

    await expect.poll(() => calls.length).toBe(2);
    const application = calls[1];
    expect(application.surveyId).toBe("digital");

    const fields = application.fields as Record<string, string | string[]>;
    // Exactly the four custom ids the wizard answered — `website` is a standard
    // field routed out of this map server-side, and it was skipped besides.
    expect(Object.keys(fields).sort()).toEqual(
      [
        "6ADqYeIoiuoZYjNOVe65", // needs
        "LF7fDBprx9TnmuuE0r3Z", // goal
        "hFMs3VYZALF59mloih9F", // stakeholders
        "2gNEfoXr5XwltWMFhaxS", // budget
      ].sort(),
    );
    // The skipped website question submits nothing rather than an empty string.
    expect(fields.website).toBeUndefined();
    // A digital submission never carries medtech's budget-gate field.
    expect(fields["xW6eFrHUFBNQCijp1mOM"]).toBeUndefined();

    expect(strayCrmCalls).toEqual([]);
  },
);

// ── Turnstile ───────────────────────────────────────────────────────────────
//
// The reddoor site row requires Turnstile, so central ingest stores any
// submission without a token as spam and emails nobody, while the visitor sees
// success. Until 2026-11-03 this modal sent none, and every /medtech and /boise
// inquiry was lost that way (workspace reports/2026-11-03-forms-spam-review).
// The flow submits twice and a token verifies once, so each submit must carry
// its OWN token. Driven on the fixture instance that has a sitekey; the
// Cloudflare API is a stub that mints tok-1, tok-2, … on render and on reset.

async function stubTurnstile(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    let minted = 0;
    const widgets = new Map<string, { callback?: (t: string) => void }>();
    const mint = (id: string) =>
      setTimeout(() => widgets.get(id)?.callback?.(`tok-${++minted}`), 50);
    (window as unknown as { turnstile: unknown }).turnstile = {
      render(el: HTMLElement, opts: { sitekey: string; callback?: (t: string) => void }) {
        const id = `w${widgets.size + 1}`;
        widgets.set(id, opts);
        el.dataset.stubSitekey = opts.sitekey;
        mint(id);
        return id;
      },
      reset: (id: string) => mint(id),
      remove: (id: string) => widgets.delete(id),
    };
  });
}

async function throughTurnstileFlow(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Open the Turnstile inquiry" }).click();
  const dialog = page.getByRole("dialog");
  await page.locator("#inquiry-email").fill("turnstile-smoke@example.test");
  await dialog.getByRole("button", { name: "Inquire Now" }).click();
  // The digital questions are all optional; skip straight to the contact frame.
  for (let i = 0; i < 5; i++) {
    await dialog.getByRole("button", { name: "Next" }).click();
  }
  await expect(dialog.getByRole("heading", { name: /how do we reach you/ })).toBeVisible();
  await page.locator("#inquiry-name").fill("Turnstile Smoke");
  await page.locator("#inquiry-phone").fill("(310) 555-0103");
  await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
  await dialog.getByRole("button", { name: "Submit Application" }).click();
  await expect(page).toHaveURL(/\/schedule$/);
  return dialog;
}

test("each inquiry submit carries its own Turnstile token", { tag: "@smoke" }, async ({ page }) => {
  await stubTurnstile(page);
  const { calls } = await stubInquiry(page);
  await gotoHydrated(page);

  await page.getByRole("button", { name: "Open the Turnstile inquiry" }).click();
  // The widget is mounted inside the dialog with the instance's sitekey.
  await expect(page.getByRole("dialog").locator(".cf-turnstile")).toHaveAttribute(
    "data-stub-sitekey",
    "1x00000000000000000000AA",
  );
  await page.getByRole("button", { name: "Close" }).click();

  await throughTurnstileFlow(page);
  await expect.poll(() => calls.length).toBe(2);
  // Two real tokens, and not the same one twice: the second would fail
  // siteverify as a duplicate. (The open and close above minted one too, so
  // the numbers themselves are not the point.)
  expect(calls[0].turnstileToken).toMatch(/^tok-\d+$/);
  expect(calls[1].turnstileToken).toMatch(/^tok-\d+$/);
  expect(calls[1].turnstileToken).not.toBe(calls[0].turnstileToken);
});

test("an inquiry still submits when Turnstile cannot load", { tag: "@smoke" }, async ({ page }) => {
  // No stub: stubInquiry aborts challenges.cloudflare.com, so api.js fails.
  const { calls } = await stubInquiry(page);
  await gotoHydrated(page);

  await throughTurnstileFlow(page);
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[0]).not.toHaveProperty("turnstileToken");
  expect(calls[1]).not.toHaveProperty("turnstileToken");
});

// A widget that never mints: a submit waits on it. Closing the dialog tears the
// widget down; a tokenless send at that point is a lost lead on a gated site, so
// the submit must be abandoned, and say so when the visitor comes back.
for (const [when, beforeClose] of [
  ["while it waits for a token", 3_000],
  ["inside the minimum fill time, before the wait starts", 0],
] as const) {
  test(`closing the modal ${when} sends nothing tokenless`, { tag: "@smoke" }, async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { turnstile: unknown }).turnstile = {
        render: () => "w1",
        reset: () => {},
        remove: () => {},
      };
    });
    const { calls } = await stubInquiry(page);
    await page.clock.install();
    await gotoHydrated(page);

    const open = page.getByRole("button", { name: "Open the Turnstile inquiry" });
    await open.click();
    await page.locator("#inquiry-email").fill("turnstile-smoke@example.test");
    await page.getByRole("dialog").getByRole("button", { name: "Inquire Now" }).click();
    if (beforeClose) await page.clock.runFor(beforeClose);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Past the 2.5s minimum and the 15s token wait.
    await page.clock.runFor(20_000);

    // Positive evidence the abandon path ran (a tokenless send would have shown
    // no message), and the address is still there to retry with.
    await open.click();
    await expect(
      page.getByRole("dialog").getByText(/security check was interrupted/),
    ).toBeVisible();
    await expect(page.locator("#inquiry-email")).toHaveValue("turnstile-smoke@example.test");
    expect(calls).toEqual([]);
  });
}

// A widget that asks the visitor to click and has not been answered yet. The
// submit waits for as long as the challenge shows (never tokenless at 15s);
// an unanswered challenge times out and the widget is reset to mint again; and
// nothing ever spins on "Sending" past the 3-minute cap.
async function stubInteractiveTurnstile(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    type Opts = Record<string, ((t?: string) => void) | undefined>;
    const w = window as unknown as { turnstile: unknown; __widget?: Opts };
    w.turnstile = {
      render(_el: HTMLElement, opts: Opts) {
        w.__widget = opts;
        opts["before-interactive-callback"]?.();
        return "w1";
      },
      reset: () => setTimeout(() => w.__widget?.callback?.("tok-after-reset"), 50),
      remove: () => {},
    };
  });
}

async function submitStepOne(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Open the Turnstile inquiry" }).click();
  await page.locator("#inquiry-email").fill("turnstile-smoke@example.test");
  await page.getByRole("dialog").getByRole("button", { name: "Inquire Now" }).click();
}

test(
  "a challenge on screen is waited out, and a timed-out one is reset and retried",
  { tag: "@smoke" },
  async ({ page }) => {
    await stubInteractiveTurnstile(page);
    const { calls } = await stubInquiry(page);
    await page.clock.install();
    await gotoHydrated(page);
    await submitStepOne(page);

    // Well past the 15s that fails a non-interactive wait open: still waiting.
    await page.clock.runFor(20_000);
    await expect(page.getByRole("dialog").getByRole("button", { name: /Sending/ })).toBeVisible();
    expect(calls).toEqual([]);

    // The visitor never clicks; Cloudflare times the challenge out.
    await page.evaluate(() =>
      (window as unknown as { __widget: Record<string, () => void> }).__widget[
        "timeout-callback"
      ](),
    );
    await page.clock.runFor(1_000);
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0].turnstileToken).toBe("tok-after-reset");
  },
);

test(
  "an unanswered challenge stops at the cap with a retry message, sending nothing",
  { tag: "@smoke" },
  async ({ page }) => {
    await stubInteractiveTurnstile(page);
    const { calls } = await stubInquiry(page);
    await page.clock.install();
    await gotoHydrated(page);
    await submitStepOne(page);

    await page.clock.runFor(200_000);
    await expect(
      page.getByRole("dialog").getByText(/security check was interrupted/),
    ).toBeVisible();
    expect(calls).toEqual([]);
  },
);

test(
  "a challenge the visitor has clicked is waited on until its token arrives",
  { tag: "@smoke" },
  async ({ page }) => {
    // Turnstile fires after-interactive on the click, BEFORE verification mints
    // the token. A wait that treated that as "no challenge" would fail open at
    // its next 15s boundary and send tokenless, after the visitor did as asked.
    await stubInteractiveTurnstile(page);
    const { calls } = await stubInquiry(page);
    await page.clock.install();
    await gotoHydrated(page);
    await submitStepOne(page);

    type Widget = Record<string, (t?: string) => void>;
    await page.evaluate(() =>
      (window as unknown as { __widget: Widget }).__widget["after-interactive-callback"](),
    );
    await page.clock.runFor(40_000);
    await expect(page.getByRole("dialog").getByRole("button", { name: /Sending/ })).toBeVisible();
    expect(calls).toEqual([]);

    await page.evaluate(() =>
      (window as unknown as { __widget: Widget }).__widget.callback("tok-solved"),
    );
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0].turnstileToken).toBe("tok-solved");
  },
);

test(
  "a challenge that shows after a wait gave up is waited on by the next submit",
  { tag: "@smoke" },
  async ({ page }) => {
    // The email step waits 15s with no challenge and goes up tokenless (the
    // widget looked down). Cloudflare then shows a challenge. The application
    // must wait for it, not post tokenless while it is on screen.
    await page.addInitScript(() => {
      type Opts = Record<string, ((t?: string) => void) | undefined>;
      const w = window as unknown as { turnstile: unknown; __widget?: Opts };
      w.turnstile = {
        render(_el: HTMLElement, opts: Opts) {
          w.__widget = opts;
          return "w1";
        },
        reset: () => {},
        remove: () => {},
      };
    });
    const { calls } = await stubInquiry(page);
    await page.clock.install();
    await gotoHydrated(page);
    await submitStepOne(page);
    await page.clock.runFor(20_000);
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]).not.toHaveProperty("turnstileToken");

    type Widget = Record<string, (t?: string) => void>;
    await page.evaluate(() =>
      (window as unknown as { __widget: Widget }).__widget["before-interactive-callback"](),
    );
    const dialog = page.getByRole("dialog");
    for (let i = 0; i < 5; i++) await dialog.getByRole("button", { name: "Next" }).click();
    await page.locator("#inquiry-name").fill("Turnstile Smoke");
    await page.locator("#inquiry-phone").fill("(310) 555-0103");
    await dialog.getByRole("checkbox", { name: /I agree to receive text messages/ }).check();
    await dialog.getByRole("button", { name: "Submit Application" }).click();
    await page.clock.runFor(40_000);
    await expect(dialog.getByRole("button", { name: /Sending/ })).toBeVisible();
    expect(calls).toHaveLength(1);

    await page.evaluate(() =>
      (window as unknown as { __widget: Widget }).__widget.callback("tok-x"),
    );
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1].turnstileToken).toBe("tok-x");
  },
);
