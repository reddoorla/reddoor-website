import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { verifyStripeSignature } from "$lib/server/stripe-webhook";
import { completedEvent } from "$lib/shop/stripe-recorded";

const SECRET = "whsec_recorded_test_secret";

/** A header Stripe would send for this body, built as its webhooks page describes. */
function signStripePayload(rawBody: string, secret: string, t: number): string {
  const sig = createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest("hex");
  return `t=${t},v1=${sig}`;
}
const envMock = vi.hoisted(() => ({
  STRIPE_WEBHOOK_SECRET: "whsec_recorded_test_secret" as string | undefined,
}));
vi.mock("$app/env/private", () => envMock);

const { POST } = await import("./+server");

const now = () => Math.floor(Date.now() / 1000);

function deliver(body: string, signature: string | null) {
  const headers = new Headers({ "content-type": "application/json" });
  if (signature !== null) headers.set("stripe-signature", signature);
  const request = new Request("http://localhost/api/shop/stripe-webhook", {
    method: "POST",
    headers,
    body,
  });
  return POST({ request } as Parameters<typeof POST>[0]);
}

afterEach(() => {
  envMock.STRIPE_WEBHOOK_SECRET = SECRET;
  vi.restoreAllMocks();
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
