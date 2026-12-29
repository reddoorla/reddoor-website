import { describe, it, expect, vi, beforeEach } from "vitest";
import { SUBMISSION_FORM_TYPES } from "@reddoorla/maintenance/forms";
import { resetAlertLimit } from "$lib/server/lead-alert";

// The booking handler's own logic runs nowhere else — the smoke suite stubs
// /api/book wholesale. This drives it directly against a fetch stub standing in
// for the CRM, so the ordering (contact → appointment → tag → ingest) and the
// phone-conflict handling are exercised for real. screenSubmission stays REAL.
const submitToIngest = vi.fn();
const priv = vi.hoisted(() => ({ crm: "crm-token" as string | undefined }));
vi.mock("$app/env/private", () => ({
  get CRM_FUNNEL_ACTIVE_TOKEN() {
    return priv.crm;
  },
  FORMS_INGEST_URL: "https://ingest.test/api/forms/reddoor",
  FORMS_INGEST_TOKEN: "test-token",
  RESEND_API_KEY: "re_test",
}));
const pub = vi.hoisted(() => ({ key: "sitekey" as string | undefined }));
vi.mock("$app/env/public", () => ({
  get PUBLIC_TURNSTILE_SITE_KEY() {
    return pub.key;
  },
}));
vi.mock("@reddoorla/maintenance/forms", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@reddoorla/maintenance/forms")>();
  return { ...actual, submitToIngest: (opts: unknown) => submitToIngest(opts) };
});

const { POST } = await import("./+server");

type Call = { url: string; method: string; body: Record<string, unknown> };

/**
 * A CRM whose contact upsert returns whatever phone we tell it to. Returning an
 * EMPTY phone is the case under test: GHL does exactly that, on a clean 200,
 * when the number already sits on a different contact.
 */
function crm(
  opts: {
    storedPhone?: string;
    noteOk?: boolean;
    noEndTime?: boolean;
    noId?: boolean;
    noEndOnRead?: boolean;
    readFails?: boolean;
    /** The read of the appointment never answers; it ends only when aborted. */
    readHangs?: boolean;
    /** The status the appointment create answers with; 422 is a slot taken since page load. */
    appointmentStatus?: number;
    upsertFails?: boolean;
  } = {},
) {
  const calls: Call[] = [];
  const fetchStub = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    let body: Record<string, unknown> = {};
    try {
      body = init?.body ? JSON.parse(String(init.body)) : {};
    } catch {
      /* not json */
    }
    calls.push({ url, method, body });

    // Order matters: /notes is a sub-path of /contacts, so it is matched first.
    if (url.includes("/notes")) {
      return new Response(JSON.stringify({ note: { id: "note_1" } }), {
        status: opts.noteOk === false ? 500 : 201,
      });
    }
    if (url.includes("/tags")) return new Response(JSON.stringify({ tags: [] }), { status: 200 });
    // The read of one appointment (GET, by id), which carries the end the
    // create response leaves out unless `endOnRead` says the CRM has none.
    if (url.includes("/calendars/events/appointments/") && method === "GET") {
      if (opts.readHangs) {
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
        });
      }
      if (opts.readFails) return new Response(JSON.stringify({ message: "boom" }), { status: 500 });
      return new Response(
        JSON.stringify({
          appointment: {
            id: "appt_1",
            startTime: "2026-08-21T15:30:00Z",
            ...(opts.noEndOnRead ? {} : { endTime: "2026-08-21T16:00:00Z" }),
          },
        }),
        { status: 200 },
      );
    }
    if (url.includes("/calendars/events/appointments")) {
      if (opts.appointmentStatus && opts.appointmentStatus >= 400) {
        return new Response(JSON.stringify({ message: "slot unavailable" }), {
          status: opts.appointmentStatus,
        });
      }
      return new Response(
        JSON.stringify({
          ...(opts.noId ? {} : { id: "appt_1" }),
          startTime: "2026-08-21T15:30:00Z",
          ...(opts.noEndTime ? {} : { endTime: "2026-08-21T16:00:00Z" }),
        }),
        { status: 201 },
      );
    }
    if (url.includes("/contacts/upsert")) {
      if (opts.upsertFails) return new Response("{}", { status: 500 });
      return new Response(
        JSON.stringify({
          contact: { id: "contact_1", ...(opts.storedPhone ? { phone: opts.storedPhone } : {}) },
        }),
        { status: 200 },
      );
    }
    return new Response("{}", { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { fetchStub, calls };
}

function call(body: Record<string, unknown>, fetchStub: typeof globalThis.fetch) {
  const event = {
    request: new Request("https://site.test/api/book", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "vitest" },
      body: JSON.stringify(body),
    }),
    fetch: fetchStub,
    url: new URL("https://site.test/api/book"),
    getClientAddress: () => "203.0.113.7",
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
  return Promise.resolve(POST(event)).then(async (res: Response) => ({
    status: res.status,
    json: (await res.json().catch(() => ({}))) as Record<string, unknown>,
  }));
}

const BOOKING = () => ({
  email: "pat@example.com",
  name: "Pat Buyer",
  phone: "(310) 555-0101",
  startTime: "2026-08-21T15:30:00Z",
  ts: Date.now() - 10_000,
  testMode: true,
});

beforeEach(() => {
  submitToIngest.mockReset();
  submitToIngest.mockResolvedValue({ ok: true, id: "sub_1" });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a booking from an audit report's buttons", () => {
  it("names the report's reference on the CRM contact", async () => {
    const { fetchStub, calls } = crm({ storedPhone: "+13105550101" });
    const sourceUrl =
      "https://site.test/schedule?utm_source=audit&utm_medium=report&utm_content=0a1b2c3d";
    const { status } = await call({ ...BOOKING(), sourceUrl }, fetchStub);
    expect(status).toBe(200);
    const notes = calls.filter((c) => c.url.includes("/notes"));
    expect(notes.map((n) => String(n.body.body))).toContain(
      "Booked from an audit report, reference 0a1b2c3d.",
    );
  });

  it("writes the note only after the appointment exists", async () => {
    const { fetchStub, calls } = crm({ storedPhone: "+13105550101" });
    const sourceUrl =
      "https://site.test/schedule?utm_source=audit&utm_medium=report&utm_content=0a1b2c3d";
    await call({ ...BOOKING(), sourceUrl }, fetchStub);
    const booked = calls.findIndex(
      (c) => c.url.includes("/calendars/events/appointments") && c.method === "POST",
    );
    const noted = calls.findIndex((c) => String(c.body.body).startsWith("Booked from an audit"));
    expect(booked).toBeGreaterThanOrEqual(0);
    expect(noted).toBeGreaterThan(booked);
  });

  it("writes no audit note when the slot was taken, so a retry leaves no false note", async () => {
    const { fetchStub, calls } = crm({ storedPhone: "+13105550101", appointmentStatus: 422 });
    const sourceUrl =
      "https://site.test/schedule?utm_source=audit&utm_medium=report&utm_content=0a1b2c3d";
    const { status } = await call({ ...BOOKING(), sourceUrl }, fetchStub);
    expect(status).toBe(409);
    expect(calls.find((c) => c.url.includes("/notes"))).toBeUndefined();
  });

  it("writes no audit note for a booking that did not come from a report", async () => {
    const { fetchStub, calls } = crm({ storedPhone: "+13105550101" });
    await call(
      { ...BOOKING(), sourceUrl: "https://site.test/schedule?utm_source=newsletter" },
      fetchStub,
    );
    expect(calls.find((c) => c.url.includes("/notes"))).toBeUndefined();
  });
});

describe("a phone the CRM silently refuses to store", () => {
  it("writes the number into a note so the record a human opens still has it", async () => {
    // Measured on a real staging booking: the visitor typed a phone, the
    // contact saved without one, and the CRM's reminder note read "Phone:  |
    // Email: …". A console line was the whole response, so the person Tim
    // would ring before the call had nothing to ring.
    const { fetchStub, calls } = crm({ storedPhone: "" });
    const { status } = await call(BOOKING(), fetchStub);
    expect(status).toBe(200);

    const note = calls.find((c) => c.url.includes("/notes"));
    expect(note, "a note should have been written").toBeDefined();
    expect(String(note?.body.body)).toContain("(310) 555-0101");
    expect(String(note?.body.body)).toContain("already on another record");
  });

  it("writes no note when the slot was taken, so no retry leaves one", async () => {
    const { fetchStub, calls } = crm({ storedPhone: "", appointmentStatus: 422 });
    const { status } = await call(BOOKING(), fetchStub);
    expect(status).toBe(409);
    expect(calls.find((c) => c.url.includes("/notes"))).toBeUndefined();
  });

  it("writes no note when the number did land", async () => {
    const { fetchStub, calls } = crm({ storedPhone: "+13105550101" });
    await call(BOOKING(), fetchStub);
    expect(calls.find((c) => c.url.includes("/notes"))).toBeUndefined();
  });

  it("writes no note when no number was given at all", async () => {
    // phoneWasDropped is false for an empty submission — nothing was lost, so a
    // note saying so would be noise on every phone-less booking.
    const { fetchStub, calls } = crm({ storedPhone: "" });
    await call({ ...BOOKING(), phone: "" }, fetchStub);
    expect(calls.find((c) => c.url.includes("/notes"))).toBeUndefined();
  });

  it("still books when the note itself fails", async () => {
    // The appointment is what the visitor came for. A note that will not write
    // is not a reason to fail it.
    const { fetchStub, calls } = crm({ storedPhone: "", noteOk: false });
    const { status, json } = await call(BOOKING(), fetchStub);
    expect(status).toBe(200);
    expect(json.error).toBeUndefined();
    expect(calls.some((c) => c.url.includes("/calendars/events/appointments"))).toBe(true);
  });

  it("books the appointment even so, and in the right order", async () => {
    // The contact must exist before an appointment can reference it, and the
    // note must not come between them.
    const { fetchStub, calls } = crm({ storedPhone: "" });
    await call(BOOKING(), fetchStub);
    const at = (frag: string) => calls.findIndex((c) => c.url.includes(frag));
    expect(at("/contacts/upsert")).toBeLessThan(at("/calendars/events/appointments"));
    expect(at("/calendars/events/appointments")).toBeGreaterThan(-1);
  });
});

describe("what the confirmation page is told", () => {
  it("returns the booking's id and end, so the page can link the calendar and change routes", async () => {
    const { fetchStub } = crm();
    const res = await call(BOOKING(), fetchStub);
    expect(res.status).toBe(200);
    expect(res.json.eventId).toBe("appt_1");
    expect(res.json.startTime).toBe("2026-08-21T15:30:00Z");
    expect(res.json.endTime).toBe("2026-08-21T16:00:00Z");
  });

  it("leaves the id out when the CRM did not send one, rather than an empty string", async () => {
    const { fetchStub } = crm({ noId: true });
    const res = await call(BOOKING(), fetchStub);
    expect(res.status).toBe(200);
    expect(res.json).not.toHaveProperty("eventId");
  });

  it("reads the end off the appointment when the booking response has none, as the live CRM's does", async () => {
    const { fetchStub, calls } = crm({ noEndTime: true });
    const res = await call(BOOKING(), fetchStub);
    expect(res.status).toBe(200);
    expect(res.json.endTime).toBe("2026-08-21T16:00:00Z");
    expect(calls.some((c) => c.method === "GET" && c.url.includes("/appointments/appt_1"))).toBe(
      true,
    );
  });

  it("does not read the appointment again when the booking response had the end", async () => {
    const { fetchStub, calls } = crm();
    await call(BOOKING(), fetchStub);
    expect(calls.some((c) => c.method === "GET" && c.url.includes("/appointments/"))).toBe(false);
  });

  it("still confirms the booking, without a length, when the read of its end fails", async () => {
    const { fetchStub } = crm({ noEndTime: true, readFails: true });
    const res = await call(BOOKING(), fetchStub);
    expect(res.status).toBe(200);
    expect(res.json.success).toBe(true);
    expect(res.json.eventId).toBe("appt_1");
    expect(res.json).not.toHaveProperty("endTime");
  });

  it("does not make a booked visitor wait out a CRM that stops answering", async () => {
    // Netlify cuts the function off at 10s, and the visitor would see an error
    // for a call that is booked. The steps before this read have used some of it.
    const { fetchStub } = crm({ noEndTime: true, readHangs: true });
    const started = performance.now();
    const res = await call(BOOKING(), fetchStub);
    expect(performance.now() - started).toBeLessThan(3000);
    expect(res.status).toBe(200);
    expect(res.json.eventId).toBe("appt_1");
    expect(res.json).not.toHaveProperty("endTime");
  });

  it("leaves the end out when neither the booking nor the appointment has one", async () => {
    const { fetchStub } = crm({ noEndTime: true, noEndOnRead: true });
    const res = await call(BOOKING(), fetchStub);
    expect(res.status).toBe(200);
    expect(res.json).not.toHaveProperty("endTime");
  });
});

// The site used to send formType "booking", which central ingest refuses, so no
// booking ever had a row (B02-02). The type list is ingest's own, from the
// package, so this fails on any type it would refuse.
describe("the booking's row in Reddoor's store", () => {
  const real = () => ({ ...BOOKING(), testMode: false, turnstileToken: "tok-1" });
  const sent = () => submitToIngest.mock.calls[0]?.[0]?.payload as Record<string, unknown>;

  it("is sent as a type central ingest accepts, marked as a booking", async () => {
    const { fetchStub } = crm();
    const { status } = await call(real(), fetchStub);
    expect(status).toBe(200);
    expect(submitToIngest).toHaveBeenCalledTimes(1);
    expect(SUBMISSION_FORM_TYPES).toContain(sent().formType);
    expect(sent()).toMatchObject({
      name: "Pat Buyer",
      phone: "(310) 555-0101",
      extra: {
        kind: "booking",
        // What ingest's duplicate scan reads instead of the message, which is
        // the same for everyone booking the same time.
        composedMessage: true,
        visitorText: "Pat Buyer",
        booker: { email: "pat@example.com" },
        startTime: "2026-08-21T15:30:00Z",
        crm: { appointmentId: "appt_1", contactId: "contact_1" },
      },
    });
  });

  it("carries the Turnstile token, without which the row is spam and nobody is told", async () => {
    const { fetchStub } = crm();
    await call(real(), fetchStub);
    expect(sent()._meta).toMatchObject({ turnstileToken: "tok-1" });
  });

  it("gives ingest no address to reply to, so the visitor gets no second email", async () => {
    const { fetchStub } = crm();
    await call(real(), fetchStub);
    expect(sent()).not.toHaveProperty("email");
  });

  // Ingest's spam score reads the message and every top-level string in `extra`
  // as typed by the visitor, where an unusual domain or a random id adds up.
  it("keeps the address and the CRM's ids out of what ingest scores as typed", async () => {
    const { fetchStub } = crm();
    await call(real(), fetchStub);
    const { extra, message } = sent() as { extra: Record<string, unknown>; message: string };
    const scored = [message, ...Object.values(extra).filter((v) => typeof v === "string")].join(
      " ",
    );
    expect(scored).not.toMatch(/pat@example\.com|appt_1|contact_1/);
  });

  it("drops a token no browser could have been given, and still sends the row", async () => {
    const { fetchStub } = crm();
    await call({ ...real(), turnstileToken: "x".repeat(2049) }, fetchStub);
    expect(sent()._meta).not.toHaveProperty("turnstileToken");
  });

  it("is still sent when the page could not get a token", async () => {
    const { fetchStub } = crm();
    const { turnstileToken: _, ...noToken } = real();
    const { status } = await call(noToken, fetchStub);
    expect(status).toBe(200);
    expect(submitToIngest).toHaveBeenCalledTimes(1);
    expect(sent()._meta).not.toHaveProperty("turnstileToken");
  });

  it("is not sent for a slot that was already taken", async () => {
    const { fetchStub } = crm({ appointmentStatus: 422 });
    await call(real(), fetchStub);
    expect(submitToIngest).not.toHaveBeenCalled();
  });
});

it("stores where the visitor who booked came from", async () => {
  submitToIngest.mockResolvedValue({ ok: true, id: "sub_1" });
  const { fetchStub } = crm();
  await call(
    {
      ...BOOKING(),
      testMode: false,
      turnstileToken: "tok-1",
      source: { landingPage: "/medtech", utm: "utm_source=ig" },
    },
    fetchStub,
  );
  expect(submitToIngest.mock.lastCall![0].payload).toMatchObject({
    utm: "utm_source=ig",
    extra: { kind: "booking", source: { landingPage: "/medtech" } },
  });
});

it("books from a page whose URL is long, and takes the campaign from it", async () => {
  submitToIngest.mockResolvedValue({ ok: true, id: "sub_1" });
  const { fetchStub } = crm();
  const sourceUrl = `https://reddoorla.com/medtech?utm_source=mail&x=${"x".repeat(2500)}`;
  const body = { ...BOOKING(), testMode: false, turnstileToken: "tok-1", sourceUrl };
  expect((await call(body, fetchStub)).status).toBe(200);
  const { payload } = submitToIngest.mock.lastCall![0];
  expect(payload.utm).toBe("utm_source=mail");
  expect(payload.sourceUrl).toBe(sourceUrl.slice(0, 2000));
});

// The call is booked whatever the store does, so the visitor hears success. The
// person who has to notice a missing row is at Reddoor.
describe("a booking the store did not take cleanly", () => {
  const real = () => ({ ...BOOKING(), testMode: false, turnstileToken: "tok-1" });
  const alerts = (calls: Call[]) => calls.filter((c) => c.url === "https://api.resend.com/emails");
  beforeEach(() => {
    resetAlertLimit();
    pub.key = "sitekey";
    submitToIngest.mockResolvedValue({ ok: true, id: "sub_1" });
  });

  it("emails Reddoor the booking when the store refuses it", async () => {
    submitToIngest.mockResolvedValue({ ok: false, status: 500, error: "boom" });
    const { fetchStub, calls } = crm();
    const { status, json } = await call(real(), fetchStub);
    expect(status).toBe(200);
    expect(json.success).toBe(true);
    expect(alerts(calls)).toHaveLength(1);
    expect(alerts(calls)[0].body.to).toEqual(["info@reddoorla.com"]);
    expect(String(alerts(calls)[0].body.text)).toMatch(
      /did not confirm the booking[^]*pat@example\.com[^]*Pat Buyer[^]*\(310\) 555-0101/,
    );
  });

  it("emails Reddoor when there was no token, so the row is in the spam bucket", async () => {
    const { fetchStub, calls } = crm();
    await call({ ...real(), turnstileToken: undefined }, fetchStub);
    expect(alerts(calls)).toHaveLength(1);
    expect(String(alerts(calls)[0].body.text)).toMatch(/filed the booking as spam/);
  });

  it.each([
    ["the contact", { upsertFails: true }],
    ["the appointment", { appointmentStatus: 500 }],
    ["its own token", { appointmentStatus: 401 }],
    ["a rate limit", { appointmentStatus: 429 }],
  ])("emails Reddoor when the CRM fails on %s, because nothing else keeps it", async (_, opts) => {
    const { fetchStub, calls } = crm(opts);
    expect((await call(real(), fetchStub)).status).toBe(502);
    expect(submitToIngest).not.toHaveBeenCalled();
    expect(alerts(calls)).toHaveLength(1);
    expect(String(alerts(calls)[0].body.text)).toMatch(/pat@example\.com[^]*2026-08-21T15:30:00Z/);
  });

  it.each([400, 422])(
    "sends nothing for a time just taken (%i): the visitor picks another",
    async (s) => {
      const { fetchStub, calls } = crm({ appointmentStatus: s });
      expect((await call(real(), fetchStub)).status).toBe(409);
      expect(alerts(calls)).toHaveLength(0);
    },
  );

  it("emails Reddoor when the site has no CRM token, and books nothing", async () => {
    priv.crm = undefined;
    const { fetchStub, calls } = crm();
    const { status } = await call(real(), fetchStub);
    priv.crm = "crm-token";
    expect(status).toBe(500);
    expect(alerts(calls)).toHaveLength(1);
  });

  it("does not blame a missing token on a deploy with no sitekey", async () => {
    pub.key = undefined;
    const { fetchStub, calls } = crm();
    await call({ ...real(), turnstileToken: undefined }, fetchStub);
    expect(alerts(calls)).toHaveLength(0);
  });

  it("sends nothing extra for a booking that was stored with its token", async () => {
    const { fetchStub, calls } = crm();
    await call(real(), fetchStub);
    expect(alerts(calls)).toHaveLength(0);
  });
});
