import { test, expect, type Page } from "@playwright/test";

// Some addresses on this site are credentials: whoever holds an appointment id
// can move or cancel the booking. GA4 records `location.href` when it loads
// and again on every history change, so it must never run in a document that
// shows one of those addresses, whatever order the visitor browses in (#246,
// #247).
//
// The loader measures reddoorla.com only, so these tests open that host with
// every request answered by the local dev server, and a stand-in for gtag.js
// that records what the real one would report. Nothing leaves the machine.

const LIVE = "https://reddoorla.com";
const EVENT = "yeNIKuJ12o9bnPIUweNV";

/** Records location.href on load and on each history change, as GA4 does. */
const GTAG_STAND_IN = `
  const report = () => window.__reportHit(location.href);
  for (const name of ["pushState", "replaceState"]) {
    const original = history[name];
    history[name] = function (...args) {
      const result = original.apply(this, args);
      report();
      return result;
    };
  }
  addEventListener("popstate", report);
  report();
`;

async function openAsLive(page: Page, baseURL: string): Promise<string[]> {
  const hits: string[] = [];
  await page.exposeFunction("__reportHit", (href: string) => hits.push(href));
  await page.route(`${LIVE}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/event.ics")) {
      return route.fulfill({
        headers: { "content-type": "text/calendar", "content-disposition": "attachment" },
        body: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n",
      });
    }
    if (url.pathname.startsWith("/api/appointment/")) {
      return route.fulfill({
        json: {
          startTime: "2099-08-19T09:00:00-06:00",
          endTime: "2099-08-19T09:30:00-06:00",
          status: "confirmed",
          actionable: true,
        },
      });
    }
    // A request the page abandons by navigating away has nobody left to answer.
    // A real failure still shows: the page it belongs to never hydrates.
    try {
      const response = await route.fetch({ url: baseURL + url.pathname + url.search });
      await route.fulfill({ response });
    } catch {
      await route.abort().catch(() => {});
    }
  });
  // The dev server's hot-reload socket, which page.route does not cover.
  await page.routeWebSocket(/reddoorla\.com/, () => {});
  await page.route("https://www.googletagmanager.com/**", (route) =>
    route.fulfill({ contentType: "text/javascript", body: GTAG_STAND_IN }),
  );
  return hits;
}

const hydrated = (page: Page) =>
  expect(page.locator("html[data-hydrated]")).toBeAttached({ timeout: 30_000 });

test.describe("analytics and credential URLs", { tag: "@smoke" }, () => {
  test("a booking's address never reaches GA4, out to an ordinary page and Back", async ({
    page,
    baseURL,
  }) => {
    const hits = await openAsLive(page, baseURL!);

    await page.goto(`${LIVE}/calendar/${EVENT}`);
    await hydrated(page);
    await page.keyboard.press("Shift");
    await page.locator('footer a[href="/contact"]').click();
    await expect(page).toHaveURL(`${LIVE}/contact`);
    await hydrated(page);
    // The control: on an ordinary page the stand-in loads and reports.
    await page.keyboard.press("Shift");
    await expect.poll(() => hits).toContain(`${LIVE}/contact`);

    await page.goBack();
    await expect(page).toHaveURL(`${LIVE}/calendar/${EVENT}`);
    await hydrated(page);
    await page.keyboard.press("Shift");
    await page.goForward();
    await expect(page).toHaveURL(`${LIVE}/contact`);

    expect(hits.filter((href) => href.includes(EVENT))).toEqual([]);
  });

  test("nor after a calendar download, which SvelteKit never sees finish", async ({
    page,
    baseURL,
  }) => {
    const hits = await openAsLive(page, baseURL!);

    await page.goto(`${LIVE}/calendar/${EVENT}`);
    await hydrated(page);
    const download = page.waitForEvent("download");
    await page.locator('a[href$="/event.ics"]').click();
    await download;

    await page.locator('footer a[href="/contact"]').click();
    await expect(page).toHaveURL(`${LIVE}/contact`);
    await hydrated(page);
    await page.keyboard.press("Shift");
    await expect.poll(() => hits).toContain(`${LIVE}/contact`);
    await page.goBack();
    await expect(page).toHaveURL(`${LIVE}/calendar/${EVENT}`);
    await hydrated(page);

    expect(hits.filter((href) => href.includes(EVENT))).toEqual([]);
  });

  test("nor when an ordinary page that already runs GA4 links to one", async ({
    page,
    baseURL,
  }) => {
    const hits = await openAsLive(page, baseURL!);

    await page.goto(`${LIVE}/contact`);
    await hydrated(page);
    await page.keyboard.press("Shift");
    await expect.poll(() => hits).toContain(`${LIVE}/contact`);

    // What the booked state of /schedule does with its "reschedule" link.
    await page.evaluate((href) => {
      const link = document.createElement("a");
      link.href = href;
      link.textContent = "Move this call";
      document.querySelector("main")!.prepend(link);
    }, `/reschedule/${EVENT}`);
    // By keyboard: the site header lies over the top of <main>.
    await page.getByRole("link", { name: "Move this call" }).press("Enter");
    await expect(page).toHaveURL(`${LIVE}/reschedule/${EVENT}`);
    await hydrated(page);
    await page.keyboard.press("Shift");

    expect(hits.filter((href) => href.includes(EVENT))).toEqual([]);
  });
});
