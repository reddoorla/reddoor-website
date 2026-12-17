/**
 * How the Brand Friction Survey's submit waits for a Turnstile token, as a
 * pure function so its three guards are tested (review round 1 of #480, after
 * InquiryModal's takeTurnstileToken):
 *
 * - closing the survey, or the widget being torn down, mid-wait abandons the
 *   submit (`null`): central ingest files a tokenless post as spam and emails
 *   nobody, so a tokenless send then is a silently lost lead;
 * - a widget that neither mints nor shows a challenge for `waitMs` is down,
 *   and the submit goes up tokenless (`undefined`), as /contact fails open;
 * - however a challenge behaves, the wait ends at `capMs` with `null`.
 */
export type TokenWidget = {
  /** The unspent token, "" while none is minted. */
  token: string;
  /** The widget cannot mint; latched so a retry does not wait again. */
  down: boolean;
  /** Cloudflare asked for a click and no token has come since. */
  challenged: boolean;
  /** Bumped when the widget is torn down. */
  generation: number;
  /** The survey is open. */
  open: boolean;
};

export async function waitForToken(
  w: TokenWidget,
  opts: { waitMs: number; capMs: number; pollMs?: number; now?: () => number },
): Promise<string | undefined | null> {
  const now = opts.now ?? Date.now;
  const poll = opts.pollMs ?? 200;
  if (!w.open) return null;
  const generation = w.generation;
  const started = now();
  let lastProgress = started;
  while (!w.token && !w.down && w.open && generation === w.generation) {
    const t = now();
    if (t - started >= opts.capMs) return null;
    if (w.challenged) lastProgress = t;
    else if (t - lastProgress >= opts.waitMs) {
      w.down = true;
      break;
    }
    await new Promise((r) => setTimeout(r, poll));
  }
  if (generation !== w.generation || !w.open) return null;
  const token = w.token;
  if (!token) return undefined;
  w.token = "";
  return token;
}
