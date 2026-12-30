import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { verifyStripeSignature } from "$lib/server/stripe-webhook";
import {
  completedEvent,
  PAYMENT_INTENT,
  RESEND_ERROR,
  RESEND_SENT,
  SESSION_COMPLETE,
  SESSION_ID,
  SESSION_TAXED,
} from "$lib/shop/stripe-recorded";

const SECRET = "whsec_recorded_test_secret";

/** A header Stripe would send for this body, built as its webhooks page describes. */
function signStripePayload(rawBody: string, secret: string, t: number): string {
  const sig = createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest("hex");
  return `t=${t},v1=${sig}`;
}
const envMock = vi.hoisted(() => ({
  STRIPE_WEBHOOK_SECRET: "whsec_recorded_test_secret" as string | undefined,
  STRIPE_SECRET_KEY: undefined as string | undefined,
  RESEND_API_KEY: undefined as string | undefined,
}));
vi.mock("$app/env/private", () => envMock);

const { POST } = await import("./+server");

const now = () => Math.floor(Date.now() / 1000);

/** No test reaches Stripe or Resend: a delivery given no fake fetch has none to use. */
const noNetwork = (async (input: unknown) => {
  throw new Error(`a test reached the network: ${String(input)}`);
}) as typeof globalThis.fetch;

function deliver(
  body: string,
  signature: string | null,
  fetch: typeof globalThis.fetch = noNetwork,
) {
  const headers = new Headers({ "content-type": "application/json" });
  if (signature !== null) headers.set("stripe-signature", signature);
  const request = new Request("http://localhost/api/shop/stripe-webhook", {
    method: "POST",
    headers,
    body,
  });
  return POST({ request, fetch } as Parameters<typeof POST>[0]);
}

afterEach(() => {
  envMock.STRIPE_WEBHOOK_SECRET = SECRET;
  envMock.STRIPE_SECRET_KEY = undefined;
  envMock.RESEND_API_KEY = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the Stripe signature check", () => {
  const body = JSON.stringify(completedEvent());

  it("accepts Stripe's own signature, among other entries in any order", () => {
    const t = now();
    const real = signStripePayload(body, SECRET, t).split(",")[1];
    const header = `v0=6ffbb5, ${real}, t=${t}, v1=${"0".repeat(64)}, destination=we_1`;
    const check = verifyStripeSignature(body, header, SECRET);
    expect(check.ok).toBe(true);
  });

  it("refuses a body changed after signing, a wrong secret, a stale timestamp and no secret", () => {
    const t = now();
    const header = signStripePayload(body, SECRET, t);
    expect(verifyStripeSignature(body + " ", header, SECRET)).toEqual({
      ok: false,
      reason: "mismatch",
    });
    expect(verifyStripeSignature(body, signStripePayload(body, "whsec_other", t), SECRET)).toEqual({
      ok: false,
      reason: "mismatch",
    });
    const old = t - 301;
    expect(verifyStripeSignature(body, signStripePayload(body, SECRET, old), SECRET)).toEqual({
      ok: false,
      reason: "stale",
    });
    expect(verifyStripeSignature(body, header, undefined)).toEqual({
      ok: false,
      reason: "no-secret",
    });
    expect(verifyStripeSignature(body, `t=${t}`, SECRET)).toEqual({
      ok: false,
      reason: "bad-header",
    });
  });
});

describe("POST /api/shop/stripe-webhook", () => {
  it("acknowledges a signed paid order and logs it without the buyer", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const body = JSON.stringify(completedEvent());
    const res = await deliver(body, signStripePayload(body, SECRET, now()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0][0]);
    expect(line).toContain("order paid");
    expect(line).toContain("70.00 USD");
    expect(line).not.toContain("buyer@example.com");
    // The session id reads the buyer's details back; the log has the short number only.
    expect(line).not.toContain("cs_test_");
    expect(line).toContain(
      "#" + "cs_test_a1B2c3D4e5F6g7H8i9J0kLmNoPqRsTuVwXyZ".slice(-8).toUpperCase(),
    );
  });

  it("refuses a delivery with a bad signature, and logs no order", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = JSON.stringify(completedEvent());
    const forged = signStripePayload(body, "whsec_not_ours", now());
    expect((await deliver(body, forged)).status).toBe(400);
    expect((await deliver(body, null)).status).toBe(400);
    expect((await deliver(body, `t=${now()},v1=${"a".repeat(64)}`)).status).toBe(400);
    expect(info).not.toHaveBeenCalled();
  });

  it("refuses everything, as a server fault, while no signing secret is set", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    envMock.STRIPE_WEBHOOK_SECRET = undefined;
    const body = JSON.stringify(completedEvent());
    expect((await deliver(body, signStripePayload(body, SECRET, now()))).status).toBe(503);
  });

  it("acknowledges a signed event with no object instead of failing it", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const body = JSON.stringify({ ...completedEvent(), data: { object: null } });
    expect((await deliver(body, signStripePayload(body, SECRET, now()))).status).toBe(200);
  });

  it("does not call a completed but unpaid session paid", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const body = JSON.stringify(completedEvent({ id: "cs_test_x", payment_status: "unpaid" }));
    await deliver(body, signStripePayload(body, SECRET, now()));
    expect(String(log.mock.calls[0][0])).toContain("payment pending");
  });
});

describe("the order email (POST /api/shop/stripe-webhook, with RESEND_API_KEY set)", () => {
  const RESEND_KEY = "re_recorded_test_key";
  const STRIPE_KEY = "sk_test_recorded";
  const NUMBER = SESSION_ID.slice(-8).toUpperCase();
  /** What no function log line may hold: the buyer, and the id that reads the buyer back. */
  const BUYER = [
    "buyer@example.com",
    "Ada",
    "Lovelace",
    "123 Main St",
    "Suite 4",
    "90012",
    "Gift wrap",
    SESSION_ID,
    PAYMENT_INTENT,
  ];

  interface Sent {
    signal: AbortSignal | null | undefined;
    headers: Headers;
    body: { from: string; to: string[]; subject: string; text: string; html: string };
  }

  /**
   * A fetch that answers as Stripe and Resend do, from the recorded responses.
   * Anything else is refused, so a test cannot reach the network.
   */
  function fakeServices(
    opts: {
      resend?: Response | (() => Response);
      stripe?: Response;
      session?: object;
      lines?: object;
    } = {},
  ) {
    const sent: Sent[] = [];
    const stripeCalls: string[] = [];
    const stripeSignals: (AbortSignal | null | undefined)[] = [];
    const fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input));
      if (url.origin === "https://api.resend.com") {
        expect(url.pathname).toBe("/emails");
        expect(init.method).toBe("POST");
        sent.push({
          signal: init.signal,
          headers: new Headers(init.headers),
          body: JSON.parse(String(init.body)),
        });
        if (opts.resend) return typeof opts.resend === "function" ? opts.resend() : opts.resend;
        return new Response(JSON.stringify(RESEND_SENT), { status: 200 });
      }
      if (url.origin === "https://api.stripe.com") {
        stripeCalls.push(url.pathname);
        stripeSignals.push(init.signal);
        expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${STRIPE_KEY}`);
        if (opts.stripe) return opts.stripe;
        if (url.pathname === `/v1/checkout/sessions/${SESSION_ID}`) {
          const session = { ...SESSION_COMPLETE, ...opts.session, line_items: undefined };
          return new Response(JSON.stringify(session), { status: 200 });
        }
        if (url.pathname === `/v1/checkout/sessions/${SESSION_ID}/line_items`) {
          return new Response(JSON.stringify(opts.lines ?? SESSION_COMPLETE.line_items), {
            status: 200,
          });
        }
      }
      throw new Error(`a test reached the network: ${url}`);
    }) as typeof globalThis.fetch;
    return { fetch, sent, stripeCalls, stripeSignals };
  }

  /** Every line the handler writes to the function log, at any level. */
  function functionLog() {
    const lines: string[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(" "));
      });
    }
    return lines;
  }

  function expectNoBuyer(lines: string[]) {
    for (const line of lines) for (const detail of BUYER) expect(line).not.toContain(detail);
  }

  function paid(type = "checkout.session.completed", object: object = {}) {
    const event = completedEvent({ ...SESSION_COMPLETE, line_items: undefined, ...object });
    const body = JSON.stringify({ ...event, type });
    return { body, signature: signStripePayload(body, SECRET, now()) };
  }

  function configure() {
    envMock.RESEND_API_KEY = RESEND_KEY;
    envMock.STRIPE_SECRET_KEY = STRIPE_KEY;
    // The handler is given its fetch; the global one is never the way out.
    vi.stubGlobal("fetch", noNetwork);
  }

  it("sends Reddoor one email for a paid order, with what is needed to pack and ship it", async () => {
    configure();
    const lines = functionLog();
    const services = fakeServices();
    const { body, signature } = paid();
    const res = await deliver(body, signature, services.fetch);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
    expect(services.sent).toHaveLength(1);
    const [{ headers, body: email }] = services.sent;
    expect(headers.get("authorization")).toBe(`Bearer ${RESEND_KEY}`);
    expect(email.to).toEqual(["info@reddoorla.com"]);
    expect(email.from).toContain("@reddoorla.com");
    expect(email.subject).toContain(`#${NUMBER}`);
    // The order is read from Stripe by its id: the event carries no line items.
    expect(services.stripeCalls).toContain(`/v1/checkout/sessions/${SESSION_ID}/line_items`);
    for (const part of [email.text, email.html]) {
      for (const needed of [
        `#${NUMBER}`,
        "Reddoor Playing Cards",
        "Door Poster Print",
        "$40.00",
        "$25.00",
        "$65.00",
        "$5.00",
        "$0.00",
        "$70.00",
        "Ada Lovelace",
        "123 Main St",
        "Suite 4",
        "Los Angeles, CA 90012",
        "buyer@example.com",
        "Gift wrap, please",
        `https://dashboard.stripe.com/test/payments/${PAYMENT_INTENT}`,
      ]) {
        expect(part).toContain(needed);
      }
    }
    // Each line keeps its own quantity and its own total, in both parts.
    expect(email.text).toMatch(/^ *2 × Reddoor Playing Cards +\$40\.00$/m);
    expect(email.text).toMatch(/^ *1 × Door Poster Print +\$25\.00$/m);
    const rows = email.html.split("<tr>").map((row) => row.replace(/<[^>]+>/g, " "));
    const row = (name: string) => rows.find((r) => r.includes(name)) ?? "";
    expect(row("Reddoor Playing Cards")).toMatch(/2 × Reddoor Playing Cards\s+\$40\.00\s*$/);
    expect(row("Door Poster Print")).toMatch(/1 × Door Poster Print\s+\$25\.00\s*$/);
    // Each sum sits beside its own label, in both parts.
    for (const [label, amount] of [
      ["Subtotal", "$65.00"],
      ["Shipping", "$5.00"],
      ["Tax", "$0.00"],
      ["Total", "$70.00"],
    ]) {
      expect(email.text.split("\n")).toContain(`${label}: ${amount}`);
      const sum = rows.find((r) => r.trim().startsWith(label)) ?? "";
      // The last row runs on past the table: its first two words are the row.
      expect(sum.trim().split(/\s+/).slice(0, 2)).toEqual([label, amount]);
    }
    // One deadline covers the Stripe reads and the send (Netlify allows 10s in all).
    expect(services.stripeSignals.length).toBeGreaterThanOrEqual(2);
    expect(services.sent[0].signal).toBeInstanceOf(AbortSignal);
    for (const signal of services.stripeSignals) expect(signal).toBe(services.sent[0].signal);
    // The log still names the order by number and total only.
    expect(lines.some((l) => l.includes("order paid") && l.includes(`#${NUMBER}`))).toBe(true);
    expectNoBuyer(lines);
  });

  it("sums each label in the email to the order's own figures when tax is on", async () => {
    configure();
    functionLog();
    const services = fakeServices({
      session: SESSION_TAXED,
      lines: SESSION_TAXED.line_items,
    });
    const { body, signature } = paid("checkout.session.completed", SESSION_TAXED);
    expect((await deliver(body, signature, services.fetch)).status).toBe(200);
    const [{ body: email }] = services.sent;
    expect(email.text.split("\n")).toContain("Tax: $5.85");
    expect(email.text.split("\n")).toContain("Total: $75.85");
    expect(email.text).toMatch(/^ *2 × Reddoor Playing Cards +\$40\.00$/m);
    expect(email.text).toMatch(/^ *1 × Door Poster Print +\$25\.00$/m);
    const rows = email.html.split("<tr>").map((row) => row.replace(/<[^>]+>/g, " "));
    // A zero Tax passes any check; these figures hold the label to its own sum.
    for (const [label, amount] of [
      ["Subtotal", "$65.00"],
      ["Shipping", "$5.00"],
      ["Tax", "$5.85"],
      ["Total", "$75.85"],
    ]) {
      const sum = rows.find((r) => r.trim().startsWith(label)) ?? "";
      expect(sum.trim().split(/\s+/).slice(0, 2)).toEqual([label, amount]);
    }
  });

  it("gives Stripe's retry of an order the same idempotency key and the same email", async () => {
    configure();
    functionLog();
    const services = fakeServices();
    const first = paid();
    await deliver(first.body, first.signature, services.fetch);
    // A redelivery is signed again, at a later time; the order is the same.
    const again = paid();
    await deliver(again.body, signStripePayload(again.body, SECRET, now() + 60), services.fetch);
    // The delayed-method event for the same session is the same order too.
    const late = paid("checkout.session.async_payment_succeeded");
    expect((await deliver(late.body, late.signature, services.fetch)).status).toBe(200);
    expect(services.sent).toHaveLength(3);
    const keys = services.sent.map((s) => s.headers.get("idempotency-key"));
    expect(keys[0]).toBeTruthy();
    expect(keys[0]!.length).toBeLessThanOrEqual(256);
    expect(new Set(keys).size).toBe(1);
    // Resend refuses a key reused with a different body, so the body must not vary.
    expect(services.sent[1].body).toEqual(services.sent[0].body);
    expect(services.sent[2].body).toEqual(services.sent[0].body);
  });

  it("gives two orders two keys", async () => {
    configure();
    functionLog();
    const other = "cs_test_Zz9Yy8Xx7Ww6Vv5Uu4Tt3Ss2Rr1Qq0PpOoNn";
    const keys: (string | null)[] = [];
    const fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input));
      if (url.origin === "https://api.resend.com") {
        keys.push(new Headers(init.headers).get("idempotency-key"));
        return new Response(JSON.stringify(RESEND_SENT), { status: 200 });
      }
      const id = url.pathname.split("/")[4];
      const answer = url.pathname.endsWith("/line_items")
        ? SESSION_COMPLETE.line_items
        : { ...SESSION_COMPLETE, id, line_items: undefined };
      return new Response(JSON.stringify(answer), { status: 200 });
    }) as typeof globalThis.fetch;
    for (const id of [SESSION_ID, other]) {
      const { body, signature } = paid("checkout.session.completed", { id });
      expect((await deliver(body, signature, fetch)).status).toBe(200);
    }
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("sends nothing for a signed event that is not a paid order", async () => {
    configure();
    const lines = functionLog();
    const services = fakeServices();
    for (const type of [
      "checkout.session.async_payment_failed",
      "checkout.session.expired",
      "payment_intent.succeeded",
      "invoice.paid",
    ]) {
      const { body, signature } = paid(type);
      expect((await deliver(body, signature, services.fetch)).status).toBe(200);
    }
    expect(services.sent).toHaveLength(0);
    expect(services.stripeCalls).toHaveLength(0);
    expectNoBuyer(lines);
  });

  it("emails a real order whose event names the session as the live endpoint's API version does", async () => {
    configure();
    functionLog();
    const services = fakeServices();
    // Measured 12-14: the live endpoint is on API version 2018-02-05, where the
    // shop's session is `ui_mode: "custom"`; read at our version it is "elements".
    for (const ui_mode of ["custom", "elements", undefined]) {
      const { body, signature } = paid("checkout.session.completed", { ui_mode });
      expect((await deliver(body, signature, services.fetch)).status).toBe(200);
    }
    expect(services.sent).toHaveLength(3);
  });

  it("sends nothing and answers 200 for a paid session the shop did not make", async () => {
    configure();
    const lines = functionLog();
    let reads = 0;
    for (const notShop of [
      // A Payment Link: Stripe's hosted page.
      { ui_mode: "hosted", payment_link: "plink_1QcLiNk" },
      { mode: "subscription", payment_intent: null },
      { mode: "setup" },
      { ui_mode: "embedded" },
      { ui_mode: "custom" },
      { ui_mode: undefined },
      // Another currency, which the order reader refuses: still no 5xx, so no three days of retries.
      { ui_mode: "hosted", currency: "eur" },
      { ui_mode: "hosted", amount_total: null },
      // Whatever state Stripe shows it in, it is still not the shop's.
      { ui_mode: "hosted", status: "open" },
    ]) {
      // Stripe's record says what the session is; the event may say anything.
      const services = fakeServices({ session: notShop });
      for (const inEvent of [notShop, {}]) {
        const { body, signature } = paid("checkout.session.completed", inEvent);
        const res = await deliver(body, signature, services.fetch);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ received: true });
      }
      expect(services.sent).toHaveLength(0);
      reads += services.stripeCalls.length;
    }
    expect(reads).toBeGreaterThan(0);
    expect(lines.filter((l) => l.includes("not a shop checkout")).length).toBe(18);
    expectNoBuyer(lines);
  });

  it("sends nothing while a completed order's payment is still pending", async () => {
    configure();
    functionLog();
    const services = fakeServices();
    for (const payment_status of ["unpaid", "no_payment_required", undefined]) {
      const { body, signature } = paid("checkout.session.completed", { payment_status });
      expect((await deliver(body, signature, services.fetch)).status).toBe(200);
    }
    expect(services.sent).toHaveLength(0);
  });

  it("sends nothing for a delivery it refuses", async () => {
    configure();
    functionLog();
    const services = fakeServices();
    const { body } = paid();
    const forged = signStripePayload(body, "whsec_not_ours", now());
    expect((await deliver(body, forged, services.fetch)).status).toBe(400);
    expect(services.sent).toHaveLength(0);
    expect(services.stripeCalls).toHaveLength(0);
  });

  it("answers 5xx when Resend refuses the email, so Stripe delivers the order again", async () => {
    configure();
    const lines = functionLog();
    for (const resend of [
      () => new Response(JSON.stringify(RESEND_ERROR), { status: 500 }),
      // Resend's validation message can quote the email back: only its type is logged.
      () =>
        new Response(
          JSON.stringify({
            statusCode: 422,
            name: "validation_error",
            message: "Invalid `text`: Ada Lovelace, 123 Main St, buyer@example.com",
          }),
          { status: 422 },
        ),
      () => new Response("<html>bad gateway</html>", { status: 502 }),
    ]) {
      const services = fakeServices({ resend });
      const { body, signature } = paid();
      const res = await deliver(body, signature, services.fetch);
      expect(res.status).toBeGreaterThanOrEqual(500);
      expect(res.status).toBeLessThan(600);
      expect(services.sent).toHaveLength(1);
    }
    expect(lines.filter((l) => l.includes("order email failed"))).toHaveLength(3);
    expect(lines.some((l) => l.includes(`#${NUMBER}`) && l.includes("validation_error"))).toBe(
      true,
    );
    expectNoBuyer(lines);
  });

  it("answers 5xx when Resend cannot be reached", async () => {
    configure();
    const lines = functionLog();
    const services = fakeServices({
      resend: () => {
        throw new TypeError("fetch failed: buyer@example.com");
      },
    });
    const { body, signature } = paid();
    const res = await deliver(body, signature, services.fetch);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expectNoBuyer(lines);
  });

  it("answers 5xx, and sends nothing, when the order cannot be read from Stripe", async () => {
    configure();
    const lines = functionLog();
    const refused = () =>
      new Response(
        JSON.stringify({
          error: { message: `No such checkout.session: ${SESSION_ID}`, code: "resource_missing" },
        }),
        { status: 403 },
      );
    for (const opts of [
      { stripe: refused() },
      // Stripe has no such session (a key for another account or mode).
      {
        stripe: new Response(JSON.stringify({ error: { code: "resource_missing" } }), {
          status: 404,
        }),
      },
      // Stripe's own record does not say paid: never an email on the event's word alone.
      { session: { payment_status: "unpaid" } },
    ]) {
      const services = fakeServices(opts);
      const { body, signature } = paid();
      const res = await deliver(body, signature, services.fetch);
      expect(res.status).toBeGreaterThanOrEqual(500);
      expect(res.status).toBeLessThan(600);
      expect(services.sent).toHaveLength(0);
    }
    expectNoBuyer(lines);
  });

  it("answers 5xx when there is a Resend key but no Stripe key to read the order with", async () => {
    configure();
    envMock.STRIPE_SECRET_KEY = undefined;
    const lines = functionLog();
    const services = fakeServices();
    const { body, signature } = paid();
    const res = await deliver(body, signature, services.fetch);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(services.sent).toHaveLength(0);
    expectNoBuyer(lines);
  });

  it("keeps the shop working with no RESEND_API_KEY: one log line, 200, nothing sent", async () => {
    configure();
    for (const unset of [undefined, "", "  "]) {
      envMock.RESEND_API_KEY = unset;
      const lines = functionLog();
      const services = fakeServices();
      const { body, signature } = paid();
      const res = await deliver(body, signature, services.fetch);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ received: true });
      expect(services.sent).toHaveLength(0);
      expect(services.stripeCalls).toHaveLength(0);
      expect(lines.filter((l) => l.includes("RESEND_API_KEY"))).toHaveLength(1);
      expect(lines.some((l) => l.includes("order paid"))).toBe(true);
      expectNoBuyer(lines);
      vi.restoreAllMocks();
    }
  });
});
