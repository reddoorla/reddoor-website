import { createHmac, timingSafeEqual } from "node:crypto";

// Stripe's webhook signature, checked by hand as Stripe documents it
// (docs.stripe.com/webhooks#verify-manually, read 2026-12-07): the
// `Stripe-Signature` header holds `t=<unix seconds>` and one or more
// `v1=<hex HMAC-SHA256>` entries, plus entries a verifier must ignore. The
// signed payload is `${t}.${rawBody}`, keyed by the endpoint's signing secret.
// "Verify that at least one v1 entry matches", in constant time, and reject a
// timestamp outside the tolerance (Stripe's libraries default to 5 minutes).

export const SIGNATURE_TOLERANCE_SECONDS = 300;

export type SignatureCheck =
  | { ok: true; event: { id: string; type: string; data: { object: unknown } } }
  | {
      ok: false;
      reason: "no-secret" | "no-header" | "bad-header" | "stale" | "mismatch" | "bad-body";
    };

export function verifyStripeSignature(
  rawBody: string,
  header: string | null,
  secret: string | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): SignatureCheck {
  if (!secret) return { ok: false, reason: "no-secret" };
  if (!header) return { ok: false, reason: "no-header" };
  let t: number | null = null;
  const v1: string[] = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq < 1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t" && /^\d+$/.test(value)) t = Number(value);
    else if (key === "v1" && /^[0-9a-f]{64}$/i.test(value)) v1.push(value.toLowerCase());
  }
  if (t === null || !v1.length) return { ok: false, reason: "bad-header" };
  if (Math.abs(nowSeconds - t) > SIGNATURE_TOLERANCE_SECONDS) return { ok: false, reason: "stale" };
  const expected = Buffer.from(
    createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest("hex"),
  );
  const match = v1.some((sig) => timingSafeEqual(Buffer.from(sig), expected));
  if (!match) return { ok: false, reason: "mismatch" };
  try {
    const event = JSON.parse(rawBody);
    if (typeof event?.id !== "string" || typeof event?.type !== "string" || !event.data) {
      return { ok: false, reason: "bad-body" };
    }
    return { ok: true, event };
  } catch {
    return { ok: false, reason: "bad-body" };
  }
}

/** A header Stripe would send for this body, for tests and local replays. */
export function signStripePayload(rawBody: string, secret: string, t: number): string {
  const sig = createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest("hex");
  return `t=${t},v1=${sig}`;
}
