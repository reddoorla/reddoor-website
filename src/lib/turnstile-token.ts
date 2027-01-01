import { loadTurnstile, type TurnstileApi } from "$lib/turnstile";
import { waitForToken, type TokenWidget } from "$lib/friction-score/token-wait";

/**
 * One Turnstile widget and the token it holds, for a form that waits for the
 * token when it submits. `mount` renders the widget and returns its teardown;
 * `take` hands over the token and resets the widget, because a token verifies
 * once. The wait's own rules are in token-wait.ts.
 *
 * `onchallenge` hears when Cloudflare starts asking the visitor to click
 * (true) and when that is over (false): answered, failed or torn down.
 */
export function turnstileTokens(
  onchallenge: (asking: boolean) => void = () => {},
  load: () => Promise<TurnstileApi> = loadTurnstile,
) {
  const w: TokenWidget = { token: "", down: true, challenged: false, generation: 0, open: false };
  let reset = () => {};
  let show = () => {};
  let retry = () => {};
  /** A submit is waiting on this widget. */
  let waiting = false;
  function challenged(asking: boolean) {
    w.challenged = asking;
    onchallenge(asking);
  }

  return {
    mount(
      el: HTMLElement,
      sitekey: string,
      appearance: "always" | "interaction-only" = "interaction-only",
    ): () => void {
      let cancelled = false;
      let remove = () => {};
      show = () => el.scrollIntoView({ block: "nearest" });
      Object.assign(w, { token: "", down: false, open: true });
      load()
        .then((turnstile) => {
          if (cancelled) return;
          const id = turnstile.render(el, {
            sitekey,
            appearance,
            // "flexible" has a 300px floor, so a narrower mount gets "compact".
            size:
              appearance === "always" ? "normal" : el.clientWidth < 300 ? "compact" : "flexible",
            callback: (token) => {
              Object.assign(w, { token, down: false });
              challenged(false);
            },
            "before-interactive-callback": () => {
              w.down = false;
              challenged(true);
              // Only under a submit: before one, the visitor may be typing.
              if (waiting) show();
            },
            "expired-callback": () => {
              w.token = "";
            },
            // Returning nothing lets Turnstile retry on its own. A challenge that
            // failed is over: left standing, it would hold every later submit.
            "error-callback": () => {
              w.token = "";
              if (w.challenged) challenged(false);
            },
            "timeout-callback": () => reset(),
          });
          if (id === undefined) {
            w.down = true;
            return;
          }
          reset = () => {
            try {
              turnstile.reset(id);
            } catch {
              // Torn down meanwhile.
            }
          };
          retry = () => {
            if (!w.down) return;
            w.down = false;
            reset();
          };
          remove = () => {
            try {
              turnstile.remove(id);
            } catch {
              // Already torn down.
            }
          };
        })
        .catch((err) => {
          if (cancelled) return;
          // Same words as /contact's warning, which maintenance's form-e2e reads.
          console.warn("[turnstile] widget did not render:", err);
          w.down = true;
        });
      return () => {
        cancelled = true;
        reset = () => {};
        show = () => {};
        retry = () => {};
        Object.assign(w, { token: "", open: false });
        w.generation++;
        if (w.challenged) challenged(false);
        remove();
      };
    },

    /** The token, `undefined` when the widget cannot mint one, or `null` when
     *  the wait was cut short. See waitForToken. */
    async take(opts: { waitMs: number; capMs: number }): Promise<string | undefined | null> {
      waiting = true;
      if (w.challenged) show();
      const token = await waitForToken(w, opts);
      waiting = false;
      if (token) reset();
      return token;
    },

    /** For a send that got no answer. Offline, the wait gives the widget up as
     *  down; the next submit must wait for a token again, not go without one. */
    retry: () => retry(),
  };
}
