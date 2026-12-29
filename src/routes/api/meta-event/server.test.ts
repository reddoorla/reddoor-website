import { beforeEach, describe, expect, it, vi } from "vitest";

// /api/meta-event: the server half of the MedTech funnel's Meta Pixel. The
// browser posts here once per pixel event it tracks; this forwards it to the
// Conversions API. Graph is stubbed through the event's `fetch`, so what Meta
// would receive is what these assertions read.

const env = vi.hoisted(() => ({
  META_CAPI_ACCESS_TOKEN: "test-token" as string | undefined,
  META_CAPI_TEST_EVENT_CODE: undefined as string | undefined,
}));
vi.mock("$app/env/private", () => env);

const { POST } = await import("./+server");
const { PAGE_VIEW_LIMIT, resetLeadLimit, takeLeadSlot } = await import("$lib/server/leadLimit");

const EVENT_ID = "4f1c2a9e-7b1d-4c55-9a0e-1f2e3d4c5b6a";
const ORIGIN = "https://reddoorla.com";

const good = () => ({
  event_name: "PageView",
  event_id: EVENT_ID,
  event_source_url: `${ORIGIN}/medtech`,
  consent: "accepted",
});

let graph: ReturnType<typeof vi.fn>;

function call(body: unknown, cookies: Record<string, string> = {}) {
  const event = {
    request: new Request(`${ORIGIN}/api/meta-event`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (vitest)" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    url: new URL(`${ORIGIN}/api/meta-event`),
    fetch: graph,
    getClientAddress: () => "203.0.113.7",
    cookies: { get: (name: string) => cookies[name] },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
  return Promise.resolve(POST(event));
}

/** The one event Meta received. */
function sentEvent() {
  expect(graph).toHaveBeenCalledTimes(1);
  const init = graph.mock.calls[0][1] as RequestInit;
  return JSON.parse(String(init.body)).data[0];
}

beforeEach(() => {
  resetLeadLimit();
  env.META_CAPI_ACCESS_TOKEN = "test-token";
  env.META_CAPI_TEST_EVENT_CODE = undefined;
  graph = vi.fn(async () => new Response('{"events_received":1}', { status: 200 }));
});

describe("POST /api/meta-event", () => {
  it("forwards a consented PageView with the browser's event_id, request data and Meta cookies", async () => {
    const res = await call(good(), {
      _fbp: "fb.1.1794000000000.123456789",
      _fbc: "fb.1.1794000000000.AbCdEf",
    });
    expect(res.status).toBe(204);
    const ev = sentEvent();
    expect(ev.event_id).toBe(EVENT_ID);
    expect(ev).toMatchObject({
      event_name: "PageView",
      action_source: "website",
      event_source_url: `${ORIGIN}/medtech`,
      user_data: {
        client_ip_address: "203.0.113.7",
        client_user_agent: "Mozilla/5.0 (vitest)",
        fbp: "fb.1.1794000000000.123456789",
        fbc: "fb.1.1794000000000.AbCdEf",
      },
    });
    expect(Math.abs(ev.event_time - Date.now() / 1000)).toBeLessThan(60);
  });

  it.each([["rejected"], [null], [undefined], ["true"]])(
    "sends nothing to Meta when consent is %j",
    async (consent) => {
      const res = await call({ ...good(), consent });
      expect(res.status).toBe(204);
      expect(graph).not.toHaveBeenCalled();
    },
  );

  it("sends nothing and does not throw when the access token is unset", async () => {
    env.META_CAPI_ACCESS_TOKEN = undefined;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await call(good());
    expect(res.status).toBe(204);
    expect(graph).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("passes the Test Events code through when it is set", async () => {
    env.META_CAPI_TEST_EVENT_CODE = "TEST123";
    await call(good());
    const init = graph.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(init.body)).test_event_code).toBe("TEST123");
  });

  it("ignores any email or phone in the body: a PageView carries no customer data", async () => {
    await call({ ...good(), email: "tim@example.com", phone: "3105550142" });
    const ud = sentEvent().user_data;
    expect(ud).not.toHaveProperty("em");
    expect(ud).not.toHaveProperty("ph");
  });

  it.each([
    ["an event the browser pixel does not send", { event_name: "Purchase" }],
    ["a missing event_id", { event_id: undefined }],
    ["a malformed event_id", { event_id: "<script>" }],
    ["a page off the funnel", { event_source_url: `${ORIGIN}/boise` }],
    ["another site's page", { event_source_url: "https://evil.test/medtech" }],
    ["a URL that does not parse", { event_source_url: "not a url" }],
  ])("refuses %s and sends nothing", async (_label, patch) => {
    const res = await call({ ...good(), ...patch });
    expect(res.status).toBe(400);
    expect(graph).not.toHaveBeenCalled();
  });

  it("refuses a body that is not JSON", async () => {
    const res = await call("{nope");
    expect(res.status).toBe(400);
    expect(graph).not.toHaveBeenCalled();
  });

  it("builds fbc from the landing URL's fbclid when fbevents.js has not set _fbc yet", async () => {
    await call({ ...good(), event_source_url: `${ORIGIN}/medtech?fbclid=IwAR1x_y-Z` });
    expect(sentEvent().user_data.fbc).toMatch(/^fb\.1\.\d{13}\.IwAR1x_y-Z$/);
  });

  it("sends Meta only the page's origin and path: a CRM link's email or phone in the query never leaves", async () => {
    await call({
      ...good(),
      event_source_url: `${ORIGIN}/schedule?first_name=Ann&email=ann%40x.com&phone=3105550142&fbclid=IwAR9#inquire`,
    });
    const init = graph.mock.calls[0][1] as RequestInit;
    const ev = sentEvent();
    expect(ev.event_source_url).toBe(`${ORIGIN}/schedule`);
    expect(ev.user_data.fbc).toMatch(/\.IwAR9$/);
    for (const leak of ["ann", "3105550142", "first_name"]) {
      expect(String(init.body)).not.toContain(leak);
    }
  });

  it("refuses an oversized body without reading it into a Graph call", async () => {
    const res = await call({ ...good(), pad: "x".repeat(8_000) });
    expect(res.status).toBe(400);
    expect(graph).not.toHaveBeenCalled();
  });

  it("dates that click from when the visitor landed", async () => {
    const landedAt = Date.now() - 600_000;
    await call({ ...good(), event_source_url: `${ORIGIN}/medtech?fbclid=Click9`, landedAt });
    expect(sentEvent().user_data.fbc).toBe(`fb.1.${landedAt}.Click9`);
  });

  it("keeps the _fbc cookie when it is for the same click as the URL's fbclid", async () => {
    await call(
      { ...good(), event_source_url: `${ORIGIN}/medtech?fbclid=sameClick` },
      { _fbc: "fb.1.1794000000000.sameClick" },
    );
    expect(sentEvent().user_data.fbc).toBe("fb.1.1794000000000.sameClick");
  });

  it("uses a fresh fbclid over an older ad click's _fbc cookie", async () => {
    await call(
      { ...good(), event_source_url: `${ORIGIN}/medtech?fbclid=newClick` },
      { _fbc: "fb.1.1794000000000.lastWeeksClick" },
    );
    expect(sentEvent().user_data.fbc).toMatch(/^fb\.1\.\d{13}\.newClick$/);
  });

  it("sends nothing without a user agent, which Meta requires for website events", async () => {
    const event = {
      request: new Request(`${ORIGIN}/api/meta-event`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(good()),
      }),
      url: new URL(`${ORIGIN}/api/meta-event`),
      fetch: graph,
      getClientAddress: () => "203.0.113.7",
      cookies: { get: () => undefined },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any;
    const res = await POST(event);
    expect(res.status).toBe(204);
    expect(graph).not.toHaveBeenCalled();
  });

  it("drops a cookie that is not Meta's format instead of forwarding it", async () => {
    await call(good(), { _fbp: "x".repeat(500), _fbc: "fb.1.1794000000000.AbCdEf" });
    const ud = sentEvent().user_data;
    expect(ud).not.toHaveProperty("fbp");
    expect(ud.fbc).toBe("fb.1.1794000000000.AbCdEf");
  });

  it("stops copying one client's page views to Meta past the limit, and still answers 204", async () => {
    for (let i = 0; i < PAGE_VIEW_LIMIT + 5; i++) expect((await call(good())).status).toBe(204);
    expect(graph).toHaveBeenCalledTimes(PAGE_VIEW_LIMIT);
    // Its Leads are counted apart, so a flood of page views costs none.
    expect(takeLeadSlot("203.0.113.7")).toBe(true);
  });

  it("still answers 204 when Meta is down", async () => {
    graph = vi.fn(async () => {
      throw new Error("down");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call(good());
    expect(res.status).toBe(204);
    error.mockRestore();
  });
});
