// At most `limit` posts per client per window, where a client is an IPv4
// address or an IPv6 /64 (see limitKey). In memory, per function instance.
// A Netlify instance is reused while warm and runs one request at a time, so
// this bounds a run of sequential posts that reuse a warm instance, not a
// parallel burst, which can land on fresh instances with empty maps. For Leads
// the real fix is reddoorla/reddoor-maintenance#2027 (ingest returns its verdict).
export const LEAD_LIMIT = 3;
export const LEAD_WINDOW_MS = 10 * 60 * 1000;
/** Cart changes per client per window: a visitor fills and tidies a cart in a few dozen; a loop makes hundreds (#406). */
export const CART_LIMIT = 300;
/** Page views a client may have copied to Meta in the same window: far more than
 *  one office reading the funnel, far fewer than a loop. */
export const PAGE_VIEW_LIMIT = 60;
const MAX_TRACKED = 10_000;

const HEX_GROUP = /^[0-9a-f]{1,4}$/i;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** The eight 16-bit groups of an IPv6 address, expanded and lower-cased; null if malformed. */
function expandIPv6(addr: string): string[] | null {
  // An IPv4 address may stand for the last two groups ("64:ff9b::1.2.3.4").
  const tail = addr.slice(addr.lastIndexOf(":") + 1);
  if (IPV4.test(tail)) {
    const [a, b, c, d] = tail.split(".").map(Number);
    if (Math.max(a, b, c, d) > 255) return null;
    const hex = `${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`;
    return expandIPv6(addr.slice(0, -tail.length) + hex);
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const parts = (s: string) => (s === "" ? [] : s.split(":"));
  const head = parts(halves[0]);
  let groups: string[];
  if (halves.length === 2) {
    // "::" stands for one or more zero groups, so at most seven explicit ones.
    const zeros = 8 - head.length - parts(halves[1]).length;
    if (zeros < 1) return null;
    groups = [...head, ...Array<string>(zeros).fill("0"), ...parts(halves[1])];
  } else {
    groups = head;
  }
  if (groups.length !== 8 || !groups.every((g) => HEX_GROUP.test(g))) return null;
  return groups.map((g) => parseInt(g, 16).toString(16));
}

/** The IPv4 address the last two groups spell. */
const dotted = (groups: string[]) =>
  groups
    .slice(6)
    .map((g) => parseInt(g, 16))
    .flatMap((n) => [n >> 8, n & 255])
    .join(".");

/**
 * The key a client's posts are counted under. An IPv6 client holds a whole /64
 * (it can send each post from a fresh address in it), so every address in one
 * /64 shares a key. An IPv4 address is its own key, and so is one written as
 * IPv6: mapped (`::ffff:1.2.3.4`, `::ffff:102:304`) or through the NAT64 prefix
 * (`64:ff9b::1.2.3.4`), where a /64 would hold every IPv4 client there is.
 * Anything unparseable is returned unchanged, and this never throws.
 */
export function limitKey(ip: string): string {
  const bare = ip.split("%")[0];
  if (!bare.includes(":")) return ip;
  const groups = expandIPv6(bare);
  if (!groups) return ip;
  const prefix = groups.slice(0, 6).join(":");
  if (prefix === "0:0:0:0:0:ffff" || prefix === "64:ff9b:0:0:0:0") return dotted(groups);
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/**
 * A limiter. `take` is true, and counts the post, while the client is under the
 * limit. The map is kept in order of last use, so when it is full the client
 * quiet for longest is dropped without a scan.
 */
export function clientLimiter(limit: number, windowMs: number, maxTracked = MAX_TRACKED) {
  const hits = new Map<string, number[]>();
  return {
    take(ip: string, now = Date.now()): boolean {
      const key = limitKey(ip);
      const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
      const allowed = recent.length < limit;
      if (allowed) recent.push(now);
      hits.delete(key);
      hits.set(key, recent);
      if (hits.size > maxTracked) hits.delete(hits.keys().next().value!);
      return allowed;
    },
    reset: () => hits.clear(),
  };
}

const leads = clientLimiter(LEAD_LIMIT, LEAD_WINDOW_MS);
const pageViews = clientLimiter(PAGE_VIEW_LIMIT, LEAD_WINDOW_MS);
const carts = clientLimiter(CART_LIMIT, LEAD_WINDOW_MS);

export const takeLeadSlot = leads.take;
export const takePageViewSlot = pageViews.take;
export const takeCartSlot = carts.take;

/** Tests only. */
export function resetLeadLimit(): void {
  leads.reset();
  pageViews.reset();
  carts.reset();
}
