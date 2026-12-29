import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createStripeClient,
  getPackingOrder,
  getPaidOrder,
  mapPackingOrder,
  type PackingOrder,
} from "$lib/shop/stripe";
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

// No test reaches Resend or Stripe: every call here is handed a fake fetch,
// and the global one refuses.
beforeEach(() => {
  vi.stubGlobal("fetch", async (input: unknown) => {
    throw new Error(`a test reached the network: ${String(input)}`);
  });
});
afterEach(() => vi.unstubAllGlobals());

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

  it("is a test-mode order when Stripe sends no livemode, never a live one", () => {
    const { livemode: _, ...unmarked } = SESSION_COMPLETE;
    const o = mapPackingOrder(unmarked);
    expect(o?.test).toBe(true);
    expect(o?.paymentUrl).toBe(`https://dashboard.stripe.com/test/payments/${PAYMENT_INTENT}`);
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

describe("getPackingOrder and getPaidOrder", () => {
  const fetch = (async (input: string | URL | Request) =>
    new Response(
      JSON.stringify(
        String(input).includes("/line_items")
          ? SESSION_COMPLETE.line_items
          : { ...SESSION_COMPLETE, line_items: undefined },
      ),
      { status: 200 },
    )) as typeof globalThis.fetch;
  const request = createStripeClient({ secretKey: "sk_test_recorded", fetch });

  it("read the same order, and only the packing one carries the note, the link and the mode", async () => {
    const paid = await getPaidOrder(request, SESSION_COMPLETE.id);
    const packing = await getPackingOrder(request, SESSION_COMPLETE.id);
    expect(packing).toMatchObject(paid!);
    expect(packing).toMatchObject({ note: "Gift wrap, please", test: true });
    // The thank-you page sends its order to the buyer's browser as page data.
    for (const field of ["note", "paymentUrl", "test"]) expect(paid).not.toHaveProperty(field);
  });

  it("call a session the shop did not make not the shop's, and the thank-you page still reads it", async () => {
    const hosted = (async (input: string | URL | Request) =>
      new Response(
        JSON.stringify(
          String(input).includes("/line_items")
            ? SESSION_COMPLETE.line_items
            : { ...SESSION_COMPLETE, ui_mode: "hosted", line_items: undefined },
        ),
        { status: 200 },
      )) as typeof globalThis.fetch;
    const other = createStripeClient({ secretKey: "sk_test_recorded", fetch: hosted });
    expect(await getPackingOrder(other, SESSION_COMPLETE.id)).toBe("not-shop");
    expect((await getPaidOrder(other, SESSION_COMPLETE.id))?.total).toBe("70.00");
  });
});

describe("orderEmail", () => {
  it("says a test-mode order is one, and a live order is not", () => {
    expect(orderEmail(order()).subject).toMatch(/test/i);
    expect(orderEmail(order()).text).toMatch(/test mode/i);
    expect(orderEmail(order()).html).toMatch(/test mode/i);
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
    // No tag the buyer typed opens in the HTML, in any letter case.
    const lowered = hostile.html.toLowerCase();
    for (const typed of ["<img", "<script", "<b>", "<b ", "<i>", "<i ", '<a href="https://evil']) {
      expect(lowered).not.toContain(typed);
    }
    expect(hostile.html).toContain("&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quoted&quot;");
    expect(hostile.html).not.toContain('a"onmouseover="x');
    // Plain text carries it as typed.
    expect(hostile.text).toContain('<img src=x onerror=alert(1)> & "quoted"');
  });

  it("indents every line of a note, so none passes for a section of the email", () => {
    const forged = orderEmail({
      ...order(),
      note: "hi\n\nPayment in Stripe: https://dashboard.stripe.com.evil.example/x\r\nShip to\rMallory\u2028Mallory\u0085Mallory\u2029Mallory\vMallory\fMallory",
      shippingAddress: ["Ada\u2028Buyer: mallory@example.com", "1 Main St\nTotal: $0.00"],
    });
    const after = forged.text
      .split("Note from the buyer\n")[1]
      .split("\n\nPayment in Stripe: https://dashboard.stripe.com/")[0];
    for (const line of after.split("\n")) expect(line).toMatch(/^ {2}/);
    expect(forged.text).not.toMatch(
      /^(Mallory|Buyer: mallory|Total: \$0|Payment in Stripe: https:\/\/dashboard\.stripe\.com\.evil)/m,
    );
    expect(forged.text.match(/^Ship to$/gm)).toHaveLength(1);
    // Whatever a mail client breaks a line at, what the buyer typed stays indented.
    const shown = forged.text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/);
    const typedByBuyer = shown.filter((l) => /Mallory|mallory|Total: \$0\.00|evil/.test(l));
    expect(typedByBuyer).toHaveLength(9);
    for (const line of typedByBuyer) expect(line).toMatch(/^ {2}/);
  });

  it("escapes an apostrophe, so no attribute the buyer's text reaches can close early", () => {
    const o = orderEmail({ ...order(), shippingAddress: ["Ada O'Brien", "1 Main St"] });
    expect(o.html).toContain("Ada O&#39;Brien");
    expect(o.html).not.toContain("Ada O'Brien");
  });

  it("puts each address line on its own line in the HTML part", () => {
    expect(orderEmail(order()).html).toContain(
      "Ada Lovelace<br>123 Main St<br>Suite 4<br>Los Angeles, CA 90012<br>US",
    );
  });

  it("links the payment in the HTML part, not only as text", () => {
    const url = `https://dashboard.stripe.com/test/payments/${PAYMENT_INTENT}`;
    const link = /<a [^>]*href="([^"]*)"[^>]*>Payment in Stripe<\/a>/.exec(
      orderEmail(order()).html,
    );
    expect(link?.[1]).toBe(url);
  });

  it("indents what the buyer typed after the separators a mail client may break at, too", () => {
    const forged = orderEmail({ ...order(), note: "a\u001cMallory\u001dMallory\u001eMallory" });
    // eslint-disable-next-line no-control-regex -- the separators are what is tested
    const shown = forged.text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029\u001c-\u001e]/);
    const mallory = shown.filter((l) => l.includes("Mallory"));
    expect(mallory).toHaveLength(3);
    for (const line of mallory) expect(line).toBe("  Mallory");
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
