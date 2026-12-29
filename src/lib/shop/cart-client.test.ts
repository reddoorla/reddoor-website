import { describe, expect, it } from "vitest";
import {
  CartClient,
  CART_STORAGE_KEY,
  CHECKOUT_PREVIEW_PATH,
  checkoutTarget,
  itemCount,
} from "./cart-client";
import type { Cart } from "./types";

const usd = (amount: string) => ({ amount, currencyCode: "USD" });

function cartOf(lines: [id: string, qty: number][], checkoutUrl: string | null = null): Cart {
  return {
    id: `cart-${lines.map(([id, q]) => id + q).join("-")}`,
    lines: lines.map(([id, quantity]) => ({
      id,
      quantity,
      variantId: `v-${id}`,
      variantTitle: "Default Title",
      productHandle: id,
      productTitle: id,
      image: null,
      price: usd("20.00"),
      lineTotal: usd(String(20 * quantity)),
      availableForSale: true,
    })),
    totalQuantity: lines.reduce((n, [, q]) => n + q, 0),
    subtotal: usd("0.00"),
    note: "",
    checkoutUrl,
  };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = v),
    removeItem: (k: string) => void delete data[k],
  };
}

/** A fetch that answers /api/shop/cart from a queue, and records each body sent. */
function api(...replies: { status?: number; body: unknown }[]) {
  const sent: Record<string, unknown>[] = [];
  const fetch = async (_url: RequestInfo | URL, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    const r = replies.shift()!;
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  };
  return { fetch: fetch as typeof globalThis.fetch, sent };
}

describe("itemCount", () => {
  it("counts items, not lines", () => {
    expect(itemCount(cartOf([["a", 3]]))).toBe(3);
    expect(
      itemCount(
        cartOf([
          ["a", 2],
          ["b", 1],
        ]),
      ),
    ).toBe(3);
    expect(itemCount(null)).toBe(0);
  });
});

describe("checkoutTarget", () => {
  const cart = cartOf([["a", 1]], "https://reddoor.myshopify.com/cart/c/abc");
  it("is the checkout URL only when a store is connected and the cart has something in it", () => {
    expect(checkoutTarget(cart, true)).toBe("https://reddoor.myshopify.com/cart/c/abc");
    expect(checkoutTarget(cartOf([["a", 1]], null), true)).toBeNull();
    expect(checkoutTarget(cartOf([], "https://x.myshopify.com/cart/c/1"), true)).toBeNull();
    expect(checkoutTarget(null, true)).toBeNull();
  });
  it("is the checkout design pages while no store is connected, for a cart with something in it", () => {
    expect(checkoutTarget(cart, false)).toBe(CHECKOUT_PREVIEW_PATH);
    expect(checkoutTarget(cartOf([["a", 1]], null), false)).toBe("/shop/checkout");
    expect(checkoutTarget(cartOf([], null), false)).toBeNull();
    expect(checkoutTarget(null, false)).toBeNull();
  });
  it("never hands off to a URL that is not https", () => {
    expect(checkoutTarget(cartOf([["a", 1]], "javascript:alert(1)"), true)).toBeNull();
    expect(checkoutTarget(cartOf([["a", 1]], "http://x.myshopify.com/c"), true)).toBeNull();
  });
});

describe("CartClient", () => {
  it("loads the saved cart on start, so the count survives a reload", async () => {
    const storage = memoryStorage({ [CART_STORAGE_KEY]: "saved-id" });
    const { fetch, sent } = api({ body: { cart: cartOf([["a", 2]]), checkoutOpen: false } });
    const client = new CartClient({ fetch, storage });
    await client.load();
    expect(sent[0]).toEqual({ action: "get", cartId: "saved-id" });
    expect(itemCount(client.state.cart)).toBe(2);
  });

  it("forgets a saved cart the shop no longer knows", async () => {
    const storage = memoryStorage({ [CART_STORAGE_KEY]: "stale" });
    const { fetch } = api({ body: { cart: null, checkoutOpen: false } });
    const client = new CartClient({ fetch, storage });
    await client.load();
    expect(client.state.cart).toBeNull();
    expect(storage.data[CART_STORAGE_KEY]).toBeUndefined();
  });

  it("drops a saved cart id the shop refuses, so the next add starts a new cart", async () => {
    const storage = memoryStorage({ [CART_STORAGE_KEY]: "too-long" });
    const { fetch, sent } = api(
      { status: 400, body: { error: { code: "BAD_CART_ID", message: "Bad request." } } },
      { body: { cart: cartOf([["a", 1]]), checkoutOpen: false } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    expect(storage.data[CART_STORAGE_KEY]).toBeUndefined();
    expect(client.state.error).toBe("");
    await client.add("v-a", 1);
    expect(sent[1]).toEqual({ action: "add", variantId: "v-a", quantity: 1 });
  });

  it("keeps a cart that another kind of bad request leaves untouched", async () => {
    const start = cartOf([["a", 1]]);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api(
      { body: { cart: start, checkoutOpen: false } },
      { status: 400, body: { error: { code: "BAD_REQUEST", message: "Bad request." } } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    await client.setNote("x");
    expect(storage.data[CART_STORAGE_KEY]).toBe(start.id);
    expect(itemCount(client.state.cart)).toBe(1);
  });

  it("runs changes one at a time, each with the id the previous change returned", async () => {
    // The fixture's id changes with every change, so a request built from an
    // old id would undo the one before it.
    const start = cartOf([["a", 1]]);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const sent: Record<string, unknown>[] = [];
    const gates: (() => void)[] = [];
    let n = 0;
    const fetch = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      sent.push(body);
      const reply =
        body.action === "get"
          ? start
          : { ...cartOf([["a", body.action === "update" ? body.quantity : 1]]), id: `id-${++n}` };
      if (body.action !== "get") await new Promise<void>((r) => gates.push(r));
      if (body.action === "note") reply.note = body.note;
      return new Response(JSON.stringify({ cart: reply, checkoutOpen: false }));
    }) as typeof globalThis.fetch;
    const client = new CartClient({ fetch, storage });
    await client.load();

    const first = client.adjustQuantity("a", +1);
    const second = client.setNote("gift wrap");
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toHaveLength(2); // the note waits behind the quantity change
    gates.shift()!();
    await first;
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toHaveLength(3);
    expect(sent[2]).toMatchObject({ action: "note", cartId: "id-1", note: "gift wrap" });
    gates.shift()!();
    await second;
    expect(client.state.cart?.note).toBe("gift wrap");
    expect(client.state.busy).toBe(false);
  });

  it("works out a quantity step against the cart as it is when the step runs", async () => {
    const start = cartOf([["a", 1]]);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch, sent } = api(
      { body: { cart: start, checkoutOpen: false } },
      { body: { cart: cartOf([["a", 2]]), checkoutOpen: false } },
      { body: { cart: cartOf([["a", 3]]), checkoutOpen: false } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    // Two quick presses of + are two steps, not two requests for "2".
    await Promise.all([client.adjustQuantity("a", +1), client.adjustQuantity("a", +1)]);
    expect(sent[1]).toMatchObject({ action: "update", quantity: 2 });
    expect(sent[2]).toMatchObject({ action: "update", quantity: 3 });
  });

  it("waits for a pending change before checking out", async () => {
    const start = cartOf([["a", 1]], "https://reddoor.myshopify.com/cart/c/abc");
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    let release!: () => void;
    const sent: string[] = [];
    const fetch = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      sent.push(body.action);
      if (body.action === "note") await new Promise<void>((r) => (release = r));
      return new Response(
        JSON.stringify({ cart: { ...start, note: body.note ?? "" }, checkoutOpen: true }),
      );
    }) as typeof globalThis.fetch;
    const client = new CartClient({ fetch, storage });
    await client.load();
    void client.setNote("gift");
    const visited: string[] = [];
    const done = client.checkout((url) => visited.push(url));
    await new Promise((r) => setTimeout(r, 0));
    expect(visited).toEqual([]);
    release();
    expect(await done).toBe(true);
    expect(visited).toEqual(["https://reddoor.myshopify.com/cart/c/abc"]);
  });

  it("keeps checkout's open state through a failed request", async () => {
    const start = cartOf([["a", 1]], "https://reddoor.myshopify.com/cart/c/abc");
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api(
      { body: { cart: start, checkoutOpen: true } },
      {
        status: 502,
        body: { error: { code: "UNAVAILABLE", message: "The shop couldn't be reached." } },
      },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    await client.setNote("gift");
    expect(client.state.checkoutOpen).toBe(true);
  });

  it("does not check out when the change it waited for failed", async () => {
    const start = cartOf([["a", 1]], "https://reddoor.myshopify.com/cart/c/abc");
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api(
      { body: { cart: start, checkoutOpen: true } },
      {
        status: 409,
        body: {
          error: { code: "INVALID", message: "Note refused." },
          cart: start,
          checkoutOpen: true,
        },
      },
      { body: { cart: start, checkoutOpen: true } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    void client.setNote("gift");
    const visited: string[] = [];
    expect(await client.checkout((url) => visited.push(url))).toBe(false);
    expect(visited).toEqual([]);
    expect(client.state.error).toBe("Note refused.");
    // Once a later change succeeds, checkout goes ahead.
    await client.setNote("gift wrap");
    expect(await client.checkout((url) => visited.push(url))).toBe(true);
  });

  it("keeps an earlier change's error when a later queued change starts", async () => {
    const start = cartOf([
      ["a", 1],
      ["b", 1],
    ]);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api(
      { body: { cart: start, checkoutOpen: false } },
      {
        status: 409,
        body: {
          error: { code: "SOLD_OUT", message: "Sold out." },
          cart: start,
          checkoutOpen: false,
        },
      },
      {
        body: {
          cart: cartOf([
            ["a", 2],
            ["b", 1],
          ]),
          checkoutOpen: false,
        },
      },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    const add = client.add("v-c", 1);
    const step = client.adjustQuantity("a", 1);
    await Promise.all([add, step]);
    expect(client.state.error).toBe("Sold out.");
  });

  it("reads the cart back after a change fails upstream, keeping the message", async () => {
    const start = cartOf([["a", 1]]);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const applied = cartOf([["a", 2]]);
    const { fetch, sent } = api(
      { body: { cart: start, checkoutOpen: false } },
      {
        status: 502,
        body: { error: { code: "UNAVAILABLE", message: "The shop couldn't be reached." } },
      },
      { body: { cart: applied, checkoutOpen: false } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    expect(await client.adjustQuantity("a", 1)).toBe(false);
    expect(sent[2]).toEqual({ action: "get", cartId: start.id });
    expect(client.state.cart?.lines[0].quantity).toBe(2);
    expect(client.state.error).toMatch(/couldn't be reached/);
  });

  it("sends one add for a double click, not two", async () => {
    const storage = memoryStorage();
    const { fetch, sent } = api({ body: { cart: cartOf([["a", 1]]), checkoutOpen: false } });
    const client = new CartClient({ fetch, storage });
    const [first, second] = await Promise.all([client.add("v-a", 1), client.add("v-a", 1)]);
    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("adds to the saved cart and keeps the new id", async () => {
    const storage = memoryStorage();
    const after = cartOf([["a", 1]]);
    const { fetch, sent } = api({ body: { cart: after, checkoutOpen: false } });
    const client = new CartClient({ fetch, storage });
    expect(await client.add("v-a", 1)).toBe(true);
    expect(sent[0]).toEqual({ action: "add", variantId: "v-a", quantity: 1 });
    expect(storage.data[CART_STORAGE_KEY]).toBe(after.id);
  });

  it("changes a quantity by updating that line, never by adding", async () => {
    const start = cartOf([["a", 1]]);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch, sent } = api(
      { body: { cart: start, checkoutOpen: false } },
      { body: { cart: cartOf([["a", 2]]), checkoutOpen: false } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    await client.setQuantity("a", 2);
    expect(sent[1]).toEqual({ action: "update", cartId: start.id, lineId: "a", quantity: 2 });
    expect(client.state.cart?.lines).toHaveLength(1);
  });

  it("removes a line", async () => {
    const start = cartOf([["a", 1]]);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch, sent } = api(
      { body: { cart: start, checkoutOpen: false } },
      { body: { cart: cartOf([]), checkoutOpen: false } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    await client.remove("a");
    expect(sent[1]).toEqual({ action: "remove", cartId: start.id, lineId: "a" });
    expect(itemCount(client.state.cart)).toBe(0);
  });

  it("shows the shop's refusal, and keeps the cart it sent back", async () => {
    const { fetch } = api({
      status: 409,
      body: {
        error: { code: "SOLD_OUT", message: "The Red Door is sold out." },
        cart: cartOf([["a", 1]]),
        checkoutOpen: false,
      },
    });
    const client = new CartClient({ fetch, storage: memoryStorage() });
    expect(await client.add("v-red", 1)).toBe(false);
    expect(client.state.error).toBe("The Red Door is sold out.");
    expect(itemCount(client.state.cart)).toBe(1);
  });

  it("says so when the shop can't be reached", async () => {
    const fetch = (async () => {
      throw new TypeError("network down");
    }) as unknown as typeof globalThis.fetch;
    const client = new CartClient({ fetch, storage: memoryStorage() });
    expect(await client.add("v-a", 1)).toBe(false);
    expect(client.state.error).toMatch(/try again/i);
  });

  it("with no store connected, checkout opens the checkout design pages, never Shopify", async () => {
    const start = cartOf([["a", 1]], "https://reddoor.myshopify.com/cart/c/abc");
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api({ body: { cart: start, checkoutOpen: false } });
    const client = new CartClient({ fetch, storage });
    await client.load();
    const visited: string[] = [];
    expect(await client.checkout((url) => visited.push(url))).toBe(true);
    expect(visited).toEqual(["/shop/checkout"]);
  });

  it("with a store connected, checkout hands off to Shopify's URL", async () => {
    const start = cartOf([["a", 1]], "https://reddoor.myshopify.com/cart/c/abc");
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api({ body: { cart: start, checkoutOpen: true } });
    const client = new CartClient({ fetch, storage });
    await client.load();
    const visited: string[] = [];
    expect(await client.checkout((url) => visited.push(url))).toBe(true);
    expect(visited).toEqual(["https://reddoor.myshopify.com/cart/c/abc"]);
  });

  it("tells listeners about every change", async () => {
    const seen: number[] = [];
    const { fetch } = api({ body: { cart: cartOf([["a", 4]]), checkoutOpen: false } });
    const client = new CartClient({
      fetch,
      storage: memoryStorage(),
      onChange: (s) => seen.push(itemCount(s.cart)),
    });
    await client.add("v-a", 4);
    expect(seen.at(-1)).toBe(4);
  });

  describe("after a change fails (review round 4)", () => {
    const url = "https://reddoor.myshopify.com/cart/c/abc";

    it("holds a press made before the failure showed, then goes ahead with the cart the shop sent back", async () => {
      const start = cartOf([["a", 2]], url);
      const clipped = cartOf([["a", 3]], url);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const { fetch } = api(
        { body: { cart: start, checkoutOpen: true } },
        {
          status: 409,
          body: {
            error: { code: "NOT_ENOUGH_STOCK", message: "There aren't that many left." },
            cart: clipped,
            checkoutOpen: true,
          },
        },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      const step = client.adjustQuantity("a", 2);
      const visited: string[] = [];
      // Pressed while the change saved: the failure shows after the press, so
      // the press is held and the message is on screen to read.
      const first = client.checkout((u) => visited.push(u));
      expect(await step).toBe(false);
      expect(await first).toBe(false);
      expect(client.state.error).toBe("There aren't that many left.");
      // The second press goes ahead, with the cart as the shop left it.
      expect(await client.checkout((u) => visited.push(u))).toBe(true);
      expect(visited).toEqual([url]);
    });

    it("keeps the message through a change that sends nothing", async () => {
      const start = cartOf([["a", 1]], url);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const { fetch, sent } = api(
        { body: { cart: start, checkoutOpen: true } },
        { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } },
        { body: { cart: start, checkoutOpen: true } },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      expect(await client.add("v-b", 1)).toBe(false);
      // Leaving the untouched note field, and a step on a line that is gone.
      expect(await client.setNote("")).toBe(true);
      expect(await client.adjustQuantity("gone", 1)).toBe(true);
      expect(sent).toHaveLength(3);
      expect(client.state.error).toBe("Down.");
    });

    it("holds checkout with no store too: no checkout pages until the visitor has read the message", async () => {
      const start = cartOf([["a", 1]]);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const { fetch } = api(
        { body: { cart: start, checkoutOpen: false } },
        {
          status: 409,
          body: {
            error: { code: "CART_TOO_LARGE", message: "Too long." },
            cart: start,
            checkoutOpen: false,
          },
        },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      const saving = client.setNote("x");
      const visited: string[] = [];
      const press = client.checkout((u) => visited.push(u));
      await saving;
      expect(await press).toBe(false);
      expect(visited).toEqual([]);
      expect(client.state.error).toBe("Too long.");
    });
  });

  describe("checkout after a failure (review round 5)", () => {
    const url = "https://reddoor.myshopify.com/cart/c/abc";

    it("holds every press made while the failing change saved, then goes ahead", async () => {
      const start = cartOf([["a", 1]], url);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const { fetch } = api(
        { body: { cart: start, checkoutOpen: true } },
        {
          status: 409,
          body: {
            error: { code: "INVALID", message: "Refused." },
            cart: start,
            checkoutOpen: true,
          },
        },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      const visited: string[] = [];
      const step = client.adjustQuantity("a", 1);
      const presses = [
        client.checkout((u) => visited.push(u)),
        client.checkout((u) => visited.push(u)),
      ];
      await step;
      expect(await Promise.all(presses)).toEqual([false, false]);
      expect(visited).toEqual([]);
      // With the message on screen, the next press goes ahead.
      expect(await client.checkout((u) => visited.push(u))).toBe(true);
    });

    it("never holds a press silently: a step that sent nothing leaves checkout free", async () => {
      const start = cartOf([["a", 2]], url);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const { fetch } = api(
        { body: { cart: start, checkoutOpen: true } },
        { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } },
        { body: { cart: cartOf([["a", 1]], url), checkoutOpen: true } },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      const first = client.adjustQuantity("a", -1);
      // A second "-" queued behind it finds the line already at 1 once the
      // read-back lands, and sends nothing.
      const second = client.adjustQuantity("a", -1);
      await Promise.all([first, second]);
      const visited: string[] = [];
      expect(await client.checkout((u) => visited.push(u))).toBe(true);
    });

    it("holds a press when a second failure lands after it, even with the same message (review round 6)", async () => {
      const start = cartOf([["a", 1]], url);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const down = { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } };
      const readBack = { body: { cart: start, checkoutOpen: true } };
      // The second step's reply waits until the test releases it.
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      const replies: { status?: number; body: unknown }[] = [
        readBack,
        down,
        readBack,
        down,
        readBack,
      ];
      let calls = 0;
      const fetch = (async () => {
        calls += 1;
        if (calls === 4) await held;
        const r = replies.shift()!;
        return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
      }) as unknown as typeof globalThis.fetch;
      const client = new CartClient({ fetch, storage });
      await client.load();
      const first = client.adjustQuantity("a", 1);
      const second = client.adjustQuantity("a", 1);
      await first;
      expect(client.state.error).toBe("Down.");
      // Pressed with "Down." on screen, while the second step is still saving.
      const visited: string[] = [];
      const press = client.checkout((u) => visited.push(u));
      release();
      await second;
      expect(await press).toBe(false);
      expect(visited).toEqual([]);
    });

    it("saves a note whose save failed again at checkout, so it goes with the order (review round 6)", async () => {
      const start = cartOf([["a", 1]], url);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const { fetch, sent } = api(
        { body: { cart: start, checkoutOpen: true } },
        { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } },
        { body: { cart: start, checkoutOpen: true } },
        { body: { cart: { ...start, note: "Gift wrap" }, checkoutOpen: true } },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      expect(await client.setNote("Gift wrap")).toBe(false);
      // The drawer closes and takes the message with it.
      client.dismissError();
      const visited: string[] = [];
      expect(await client.checkout((u) => visited.push(u))).toBe(true);
      expect(sent.filter((b) => b.action === "note")).toHaveLength(2);
      expect(client.state.cart?.note).toBe("Gift wrap");
    });

    it("holds checkout, with a message, when the note's second save fails too (review round 6)", async () => {
      const start = cartOf([["a", 1]], url);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const down = { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } };
      const readBack = { body: { cart: start, checkoutOpen: true } };
      const { fetch } = api(readBack, down, readBack, down, readBack);
      const client = new CartClient({ fetch, storage });
      await client.load();
      await client.setNote("Gift wrap");
      client.dismissError();
      const visited: string[] = [];
      expect(await client.checkout((u) => visited.push(u))).toBe(false);
      expect(visited).toEqual([]);
      expect(client.state.error).toBe("Down.");
    });

    it("never saves an older failed note over a newer one at checkout (review round 7)", async () => {
      const start = cartOf([["a", 1]], url);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const { fetch, sent } = api(
        { body: { cart: start, checkoutOpen: true } },
        { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } },
        { body: { cart: start, checkoutOpen: true } },
        { body: { cart: { ...start, note: "B" }, checkoutOpen: true } },
        { body: { cart: { ...start, note: "A" }, checkoutOpen: true } },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      expect(await client.setNote("A")).toBe(false);
      // Leaving the field for Checkout saves the newer note, then the press.
      void client.setNote("B");
      const visited: string[] = [];
      expect(await client.checkout((u) => visited.push(u))).toBe(true);
      expect(sent.filter((b) => b.action === "note").map((b) => b.note)).toEqual(["A", "B"]);
      expect(client.state.cart?.note).toBe("B");
    });

    it("does not carry a failed note into a new cart after the old one expired (review round 7)", async () => {
      const start = cartOf([["a", 1]], url);
      const fresh = { ...cartOf([["b", 1]], url), id: "fresh" };
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const { fetch, sent } = api(
        { body: { cart: start, checkoutOpen: true } },
        { status: 404, body: { error: { code: "CART_NOT_FOUND", message: "Gone." } } },
        { body: { cart: fresh, checkoutOpen: true } },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      expect(await client.setNote("Old note")).toBe(false);
      await client.add("variant-b", 1);
      const visited: string[] = [];
      expect(await client.checkout((u) => visited.push(u))).toBe(true);
      expect(sent.filter((b) => b.action === "note")).toHaveLength(1);
    });

    it("says a rate limit in words, keeps the cart, and does not read it back (#406)", async () => {
      const start = cartOf([["a", 1]], url);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const message = "That's a lot of changes at once. Please wait a few minutes and try again.";
      const { fetch, sent } = api(
        { body: { cart: start, checkoutOpen: false } },
        { status: 429, body: { error: { code: "RATE_LIMITED", message } } },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      expect(await client.add("v-b", 1)).toBe(false);
      expect(client.state.error).toBe(message);
      expect(client.state.cart?.id).toBe(start.id);
      expect(sent).toHaveLength(2);
    });

    it("shows the shop's notice when a change succeeds but another line sold out (review round 7)", async () => {
      const start = cartOf([["a", 1]], url);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const notice = "The Red Door sold out and was taken out of your cart.";
      const { fetch } = api(
        { body: { cart: start, checkoutOpen: true } },
        { body: { cart: { ...cartOf([["a", 2]], url), notice }, checkoutOpen: true } },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      expect(await client.adjustQuantity("a", 1)).toBe(true);
      expect(client.state.notice).toBe(notice);
      expect(client.state.error).toBe("");
      // A notice is not a failure: checkout goes ahead.
      const visited: string[] = [];
      expect(await client.checkout((u) => visited.push(u))).toBe(true);
    });

    it("reads the cart back after a refusal that sends no cart, so a line gone elsewhere goes here too", async () => {
      const start = cartOf([
        ["a", 1],
        ["b", 1],
      ]);
      const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
      const { fetch, sent } = api(
        { body: { cart: start, checkoutOpen: false } },
        { status: 409, body: { error: { code: "INVALID", message: "That line is gone." } } },
        { body: { cart: cartOf([["b", 1]]), checkoutOpen: false } },
      );
      const client = new CartClient({ fetch, storage });
      await client.load();
      expect(await client.adjustQuantity("a", 1)).toBe(false);
      expect(sent[2]).toEqual({ action: "get", cartId: start.id });
      expect(client.state.cart?.lines.map((l) => l.id)).toEqual(["b"]);
      expect(client.state.error).toBe("That line is gone.");
    });
  });

  it("sends a second add whose quantity differs, rather than joining the first", async () => {
    const storage = memoryStorage();
    const { fetch, sent } = api(
      { body: { cart: cartOf([["a", 1]]), checkoutOpen: false } },
      { body: { cart: cartOf([["a", 4]]), checkoutOpen: false } },
    );
    const client = new CartClient({ fetch, storage });
    await Promise.all([client.add("v-a", 1), client.add("v-a", 3)]);
    expect(sent.map((b) => b.quantity)).toEqual([1, 3]);
  });

  it("leaves a page's message and checkout hold behind when the visitor moves on", async () => {
    const url = "https://reddoor.myshopify.com/cart/c/abc";
    const start = cartOf([["a", 1]], url);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api(
      { body: { cart: start, checkoutOpen: true } },
      {
        status: 409,
        body: {
          error: { code: "SOLD_OUT", message: "Sold out." },
          cart: start,
          checkoutOpen: true,
        },
      },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    await client.add("v-b", 1);
    expect(client.state.error).toBe("Sold out.");
    client.dismissError();
    expect(client.state.error).toBe("");
    expect(await client.checkout(() => {})).toBe(true);
  });
});

describe("CartClient, review round 8", () => {
  const url = "https://reddoor.myshopify.com/cart/c/abc";

  it("drops a failed note when the shop quietly starts a new cart for an add", async () => {
    const start = cartOf([["a", 1]], url);
    const fresh = { ...cartOf([["b", 1]], url), id: "fresh" };
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch, sent } = api(
      { body: { cart: start, checkoutOpen: true } },
      { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } },
      { body: { cart: start, checkoutOpen: true } },
      { body: { cart: fresh, checkoutOpen: true, replaced: true } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    const before = client.state.cartsReplaced;
    expect(await client.setNote("Old note")).toBe(false);
    expect(await client.add("v-b", 1)).toBe(true);
    expect(client.state.cartsReplaced).toBe(before + 1);
    const visited: string[] = [];
    expect(await client.checkout((u) => visited.push(u))).toBe(true);
    expect(sent.filter((b) => b.action === "note").map((b) => b.cartId)).toEqual([start.id]);
  });

  it("counts a cart that expired as replaced, so a note field drawn from it starts over", async () => {
    const start = cartOf([["a", 1]], url);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api(
      { body: { cart: start, checkoutOpen: true } },
      { status: 409, body: { error: { code: "CART_NOT_FOUND", message: "Gone." } } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    const before = client.state.cartsReplaced;
    expect(await client.setNote("Gift wrap")).toBe(false);
    expect(client.state.cartsReplaced).toBe(before + 1);
  });

  it("shows no message on the next page for a change that fails after the visitor left", async () => {
    const start = cartOf([["a", 1]], url);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const replies = [
      { status: 200, body: { cart: start, checkoutOpen: true } },
      { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } },
      { status: 200, body: { cart: start, checkoutOpen: true } },
    ];
    const fetch = (async () => {
      const r = replies.shift()!;
      if (r.status === 502) await held;
      return new Response(JSON.stringify(r.body), { status: r.status });
    }) as typeof globalThis.fetch;
    const client = new CartClient({ fetch, storage });
    await client.load();
    const adding = client.add("v-b", 1);
    client.leavePage();
    release();
    expect(await adding).toBe(false);
    expect(client.state.error).toBe("");
  });

  it("shows no stock notice on the next page for a change that lands after the visitor left", async () => {
    const start = cartOf([["a", 1]], url);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const notice = "The Red Door sold out and was taken out of your cart.";
    const { fetch } = api(
      { body: { cart: start, checkoutOpen: true } },
      { body: { cart: { ...cartOf([["a", 2]], url), notice }, checkoutOpen: true } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    const stepping = client.adjustQuantity("a", 1);
    client.leavePage();
    expect(await stepping).toBe(true);
    expect(client.state.error).toBe("");
    expect(client.state.notice).toBe("");
  });

  it("still shows a failure of a change made on the page the visitor is on", async () => {
    const start = cartOf([["a", 1]], url);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api(
      { body: { cart: start, checkoutOpen: true } },
      { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } },
      { body: { cart: start, checkoutOpen: true } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    client.leavePage();
    expect(await client.add("v-b", 1)).toBe(false);
    expect(client.state.error).toBe("Down.");
  });
});

describe("CartClient, review round 9", () => {
  const url = "https://reddoor.myshopify.com/cart/c/abc";

  it("does not open checkout for a page the visitor has left while its save waited (#415)", async () => {
    const start = cartOf([["a", 1]], url);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let calls = 0;
    const replies = [
      { body: { cart: start, checkoutOpen: true } },
      { body: { cart: { ...start, note: "x" }, checkoutOpen: true } },
    ];
    const fetch = (async () => {
      calls += 1;
      if (calls === 2) await held;
      const r = replies.shift()!;
      return new Response(JSON.stringify(r.body), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const client = new CartClient({ fetch, storage });
    await client.load();
    const saving = client.setNote("x");
    const visited: string[] = [];
    const press = client.checkout((u) => visited.push(u));
    // The visitor goes to another page while the note saves.
    client.leavePage();
    release();
    await saving;
    expect(await press).toBe(false);
    expect(visited).toEqual([]);
  });

  it("does not open checkout while a line is sold out, and says which (#408)", async () => {
    const base = cartOf([["a", 1]], url);
    const gone = {
      ...base,
      lines: [{ ...base.lines[0], availableForSale: false, productTitle: "Yeti Mug" }],
    };
    const storage = memoryStorage({ [CART_STORAGE_KEY]: gone.id });
    const { fetch } = api({ body: { cart: gone, checkoutOpen: true } });
    const client = new CartClient({ fetch, storage });
    await client.load();
    const visited: string[] = [];
    expect(await client.checkout((u) => visited.push(u))).toBe(false);
    expect(visited).toEqual([]);
    expect(client.state.error).toBe("Yeti Mug is sold out. Please remove it to check out.");
  });

  it("publishes a note that failed to save until one saves (#409)", async () => {
    const start = cartOf([["a", 1]], url);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api(
      { body: { cart: start, checkoutOpen: true } },
      { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } },
      { body: { cart: start, checkoutOpen: true } },
      { body: { cart: { ...start, note: "y" }, checkoutOpen: true } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    expect(client.state.unsavedNote).toBeNull();
    expect(await client.setNote("x")).toBe(false);
    expect(client.state.unsavedNote).toBe("x");
    expect(await client.setNote("y")).toBe(true);
    expect(client.state.unsavedNote).toBeNull();
  });

  it("forgets a failed note with its cart (#409)", async () => {
    const start = cartOf([["a", 1]], url);
    const storage = memoryStorage({ [CART_STORAGE_KEY]: start.id });
    const { fetch } = api(
      { body: { cart: start, checkoutOpen: true } },
      { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } },
      { body: { cart: start, checkoutOpen: true } },
    );
    const client = new CartClient({ fetch, storage });
    await client.load();
    expect(await client.setNote("x")).toBe(false);
    expect(client.state.unsavedNote).toBe("x");
    await client.forget();
    expect(client.state.unsavedNote).toBeNull();
  });

  const DOWN = { status: 502, body: { error: { code: "UNAVAILABLE", message: "Down." } } };
  const opened = async (...replies: { status?: number; body: unknown }[]) => {
    const start = cartOf([["a", 1]], url);
    const { fetch, sent } = api({ body: { cart: start, checkoutOpen: true } }, ...replies);
    const client = new CartClient({
      fetch,
      storage: memoryStorage({ [CART_STORAGE_KEY]: start.id }),
    });
    await client.load();
    return { client, start, sent };
  };

  it("clears a failed note once checkout has saved it (#409)", async () => {
    const start = cartOf([["a", 1]], url);
    const { client } = await opened(
      DOWN,
      { body: { cart: start } },
      { body: { cart: { ...start, note: "x" } } },
    );
    await client.setNote("x");
    const visited: string[] = [];
    expect(await client.checkout((u) => visited.push(u))).toBe(true);
    expect(visited).toHaveLength(1);
    expect(client.state.unsavedNote).toBeNull();
  });

  it("drops a failed note with a cart that expired, or that the shop replaced (#409)", async () => {
    const start = cartOf([["a", 1]], url);
    const expired = await opened(
      DOWN,
      { body: { cart: start } },
      { status: 404, body: { error: { code: "CART_NOT_FOUND", message: "Gone." } } },
    );
    await expired.client.setNote("x");
    await expired.client.setQuantity("a", 2);
    expect(expired.client.state.unsavedNote).toBeNull();

    const replaced = await opened(
      DOWN,
      { body: { cart: start } },
      { body: { cart: start, replaced: true } },
    );
    await replaced.client.setNote("x");
    await replaced.client.add("v-b", 1);
    expect(replaced.client.state.unsavedNote).toBeNull();
  });

  it("does not call a note unsaved that the read-back finds in the cart (#409)", async () => {
    const start = cartOf([["a", 1]], url);
    const { client } = await opened(DOWN, { body: { cart: { ...start, note: "x" } } });
    await client.setNote("x");
    expect(client.state.unsavedNote).toBeNull();
  });

  it("gives the shop's reason for a note it will never save as it is, and none for a failure that may pass (#409)", async () => {
    const start = cartOf([["a", 1]], url);
    const { client } = await opened(
      {
        status: 409,
        body: { cart: start, error: { code: "CART_TOO_LARGE", message: "Please shorten it." } },
      },
      DOWN,
      { body: { cart: start } },
    );
    await client.setNote("x");
    expect(client.state).toMatchObject({ unsavedNote: "x", noteRefusal: "Please shorten it." });
    await client.setNote("y");
    expect(client.state).toMatchObject({ unsavedNote: "y", noteRefusal: "" });
  });

  it("does not open checkout when the save it waits for says a line sold out (#408)", async () => {
    const start = cartOf([["a", 1]], url);
    const gone = { ...start, note: "x", lines: [{ ...start.lines[0], availableForSale: false }] };
    const { client } = await opened({ body: { cart: gone } });
    void client.setNote("x");
    const visited: string[] = [];
    expect(await client.checkout((u) => visited.push(u))).toBe(false);
    expect(visited).toEqual([]);
  });

  it("leaves a notice behind with its page (#410)", async () => {
    const start = cartOf([["a", 1]], url);
    const { client } = await opened({ body: { cart: { ...start, notice: "Fewer are left." } } });
    await client.setQuantity("a", 5);
    expect(client.state.notice).toBe("Fewer are left.");
    client.leavePage();
    expect(client.state.notice).toBe("");
  });

  it("keeps the message, and drops a waiting Checkout press, when the visitor leaves the site (#415, #416)", async () => {
    const start = cartOf([["a", 1]], url);
    const { client } = await opened(DOWN, { body: { cart: start } }, { body: { cart: start } });
    await client.setQuantity("a", 2);
    const visited: string[] = [];
    void client.setNote("x");
    const press = client.checkout((u) => visited.push(u));
    client.abandonPresses();
    expect(await press).toBe(false);
    expect(visited).toEqual([]);

    const failed = await opened(DOWN, { body: { cart: start } });
    await failed.client.setQuantity("a", 2);
    failed.client.abandonPresses();
    expect(failed.client.state.error).toBe("Down.");
  });
});
