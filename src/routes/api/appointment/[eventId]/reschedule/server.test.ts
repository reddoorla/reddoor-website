import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The reschedule handler, driven against a fetch stub standing in for the CRM,
// for the one thing it must get right when the move is refused: only a taken
// slot is the visitor's to fix. screenSubmission stays REAL.
vi.mock("$app/env/private", () => ({ CRM_FUNNEL_ACTIVE_TOKEN: "crm-token" }));

const { POST } = await import("./+server");

const EVENT_ID = "test_event_000001";
const NEW_TIME = "2099-10-30T10:00:00-07:00";

/** `move` is the status the PUT answers with, or "down" for a CRM that never answers. */
function crm(move: number | "down") {
  const puts: Record<string, unknown>[] = [];
  const event = {
    id: EVENT_ID,
    calendarId: "kNRHivTnovXd07knBgu1",
    contactId: "contact_1",
    startTime: "2099-10-29T13:30:00-07:00",
    endTime: "2099-10-29T14:00:00-07:00",
    appointmentStatus: "confirmed",
  };
  const fetchStub = (async (_input: string, init?: RequestInit) => {
    if (init?.method !== "PUT") return new Response(JSON.stringify(event));
    puts.push(JSON.parse(String(init.body)));
    if (move === "down") throw new TypeError("fetch failed");
    return new Response(
      JSON.stringify(move < 400 ? { ...event, startTime: NEW_TIME } : { message: "refused" }),
      { status: move },
    );
  }) as unknown as typeof globalThis.fetch;
  return { fetchStub, puts };
}

async function reschedule(fetchStub: typeof globalThis.fetch) {
  const event = {
    params: { eventId: EVENT_ID },
    request: new Request(`https://site.test/api/appointment/${EVENT_ID}/reschedule`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ startTime: NEW_TIME, botField: "", ts: Date.now() - 10_000 }),
    }),
    fetch: fetchStub,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
  const res: Response = await POST(event);
  return { status: res.status, json: await res.json() };
}

describe("POST /api/appointment/[eventId]/reschedule", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it("moves the call to the chosen time", async () => {
    const { fetchStub, puts } = crm(200);
    const { status, json } = await reschedule(fetchStub);
    expect(status).toBe(200);
    expect(json).toEqual({ success: true, startTime: NEW_TIME });
    expect(puts).toHaveLength(1);
    expect(puts[0].startTime).toBe(NEW_TIME);
  });

  it.each([400, 409, 422])(
    "says the time was just taken on a %i, and has the page reload its times",
    async (move) => {
      const { status, json } = await reschedule(crm(move).fetchStub);
      expect(status).toBe(409);
      expect(json.error).toMatch(/just taken/);
      expect(json.refreshSlots).toBe(true);
    },
  );

  // Every slot would be refused alike, so "choose another" sends the visitor
  // round in circles.
  it.each([
    ["a token refused on the write", 401],
    ["a missing scope", 403],
    ["a missing calendar", 404],
    ["a rate limit", 429],
    ["a CRM error", 500],
    ["no answer at all", "down"],
  ] as const)("does not blame the time for %s", async (_, move) => {
    const { status, json } = await reschedule(crm(move).fetchStub);
    expect(status).toBe(502);
    expect(json.error).not.toMatch(/taken|choose another/i);
    expect(json.error).toMatch(/info@reddoorla\.com/);
    expect(json.refreshSlots).toBe(false);
  });
});
