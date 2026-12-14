import { describe, expect, it } from "vitest";
import { mapPackingOrder, type PackingOrder } from "$lib/shop/stripe";
import {
  PAYMENT_INTENT,
  RESEND_ERROR,
  RESEND_SENT,
  SESSION_COMPLETE,
} from "$lib/shop/stripe-recorded";
import {
  ORDER_EMAIL_FROM,
  ORDER_EMAIL_TO,
  OrderEmailError,
  orderEmail,
  sendOrderEmail,
} from "./order-email";

const order = () => mapPackingOrder(SESSION_COMPLETE) as PackingOrder;

describe("mapPackingOrder", () => {
  it("adds the note, the dashboard link and the mode to the thank-you page's order", () => {
    const o = order();
    expect(o.number).toBe("STUVWXYZ");
    expect(o.note).toBe("Gift wrap, please");
    expect(o.test).toBe(true);
    expect(o.paymentUrl).toBe(`https://dashboard.stripe.com/test/payments/${PAYMENT_INTENT}`);
  });

  it("links a live payment without the test segment, from an id or an expanded object", () => {
    const live = mapPackingOrder({ ...SESSION_COMPLETE, livemode: true });
    expect(live?.test).toBe(false);
    expect(live?.paymentUrl).toBe(`https://dashboard.stripe.com/payments/${PAYMENT_INTENT}`);
    const expanded = mapPackingOrder({
      ...SESSION_COMPLETE,
      livemode: true,
      payment_intent: { id: PAYMENT_INTENT, object: "payment_intent" },
    });
    expect(expanded?.paymentUrl).toBe(live?.paymentUrl);
  });

  it("builds no link from anything that is not a PaymentIntent id, and no note from none", () => {
    for (const payment_intent of [null, undefined, "", "../../settings", "pi_x?a=b", 7]) {
      expect(mapPackingOrder({ ...SESSION_COMPLETE, payment_intent })?.paymentUrl).toBeNull();
    }
    for (const metadata of [null, undefined, {}, { note: "   " }, { note: 5 }]) {
      expect(mapPackingOrder({ ...SESSION_COMPLETE, metadata })?.note).toBe("");
    }
    expect(mapPackingOrder({ ...SESSION_COMPLETE, status: "open" })).toBeNull();
  });
});

describe("orderEmail", () => {
  it("says a test-mode order is one, and a live order is not", () => {
    expect(orderEmail(order()).subject).toMatch(/test/i);
    expect(orderEmail(order()).text).toMatch(/test mode/i);
    const live = orderEmail({ ...order(), test: false });
    expect(live.subject).toBe("Shop order #STUVWXYZ paid: $70.00");
    expect(live.text).not.toMatch(/test mode/i);
    expect(live.html).not.toMatch(/test mode/i);
  });

  it("leaves out the note, the link and the address when the order has none", () => {
    const bare = orderEmail({
      ...order(),
      note: "",
      paymentUrl: null,
      shippingAddress: [],
      email: "",
    });
    for (const part of [bare.text, bare.html]) {
      expect(part).not.toMatch(/note/i);
      expect(part).not.toContain("dashboard.stripe.com");
      expect(part).toMatch(/no shipping address/i);
      expect(part).toMatch(/no email/i);
    }
  });

  it("writes what the buyer typed as text, never as markup", () => {
    const hostile = orderEmail({
      ...order(),
      note: '<img src=x onerror=alert(1)> & "quoted" </td><a href="https://evil.example">pay</a>',
      shippingAddress: ["<b>Ada</b>", "1 <script>alert(1)</script> St"],
      email: 'a"onmouseover="x@example.com',
      lines: [{ description: "<i>Cards</i>", quantity: 1, total: "20.00" }],
    });
    expect(hostile.html).not.toMatch(/<(img|script|b|i|a href="https:\/\/evil)[ >]/);
    expect(hostile.html).toContain("&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quoted&quot;");
    expect(hostile.html).not.toContain('a"onmouseover="x');
    // Plain text carries it as typed.
    expect(hostile.text).toContain('<img src=x onerror=alert(1)> & "quoted"');
  });

  it("is the same email every time for the same order", () => {
    expect(orderEmail(order())).toEqual(orderEmail(order()));
  });
});

describe("sendOrderEmail", () => {
  function fakeResend(response: () => Response) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
      calls.push({ url: String(input), init });
      return response();
    }) as typeof globalThis.fetch;
    return { fetch, calls };
  }

  it("posts one email to Resend for info@reddoorla.com, with the idempotency key", async () => {
    const resend = fakeResend(() => new Response(JSON.stringify(RESEND_SENT), { status: 200 }));
    await sendOrderEmail(order(), {
      apiKey: "re_recorded_test_key",
      idempotencyKey: "shop-order/abc",
      fetch: resend.fetch,
    });
    expect(resend.calls).toHaveLength(1);
    const [{ url, init }] = resend.calls;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get("authorization")).toBe("Bearer re_recorded_test_key");
    expect(headers.get("idempotency-key")).toBe("shop-order/abc");
    expect(headers.get("content-type")).toBe("application/json");
    const body = JSON.parse(String(init.body));
    expect(ORDER_EMAIL_TO).toBe("info@reddoorla.com");
    expect(body.to).toEqual([ORDER_EMAIL_TO]);
    expect(body.from).toBe(ORDER_EMAIL_FROM);
    expect(body).toMatchObject(orderEmail(order()));
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("throws what kind of failure it was, and nothing of the buyer", async () => {
    const quoted = { ...RESEND_ERROR, message: "bad: buyer@example.com, Ada Lovelace" };
    const resend = fakeResend(() => new Response(JSON.stringify(quoted), { status: 500 }));
    const err = await sendOrderEmail(order(), {
      apiKey: "re_recorded_test_key",
      idempotencyKey: "shop-order/abc",
      fetch: resend.fetch,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(OrderEmailError);
    expect(err.status).toBe(500);
    expect(err.kind).toBe("application_error");
    expect(String(err.message)).not.toMatch(/buyer@example\.com|Ada/);
    expect(String(err.message)).not.toContain("re_recorded_test_key");
  });

  it("keeps an error type it does not recognise out of the message", async () => {
    const odd = { name: "x buyer@example.com\n[shop] order email sent", message: "m" };
    const resend = fakeResend(() => new Response(JSON.stringify(odd), { status: 400 }));
    const err = await sendOrderEmail(order(), {
      apiKey: "k",
      idempotencyKey: "shop-order/abc",
      fetch: resend.fetch,
    }).catch((e) => e);
    expect(err.kind).toBe("unknown");
  });
});
