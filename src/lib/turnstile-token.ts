import { loadTurnstile, type TurnstileApi } from "$lib/turnstile";
import { waitForToken, type TokenWidget } from "$lib/friction-score/token-wait";

/**
 * One Turnstile widget and the token it holds, for a form that waits for the
 * token when it submits. `mount` renders the widget and returns its teardown;
 * `take` hands over the token and resets the widget, because a token verifies
 * once. The wait's own rules are in token-wait.ts.
 */
export function turnstileTokens(load: () => Promise<TurnstileApi> = loadTurnstile) {
  const w: TokenWidget = { token: "", down: true, challenged: false, generation: 0, open: false };
  let reset = () => {};

  return {
    /** Cloudflare is asking the visitor to click, and they have not yet. */
    get challenged() {
      return w.challenged;
    },

    mount(
      el: HTMLElement,
      sitekey: string,
      appearance: "always" | "interaction-only" = "interaction-only",
    ): () => void {
      let cancelled = false;
      let remove = () => {};
      Object.assign(w, { token: "", down: false, challenged: false, open: true });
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
              Object.assign(w, { token, down: false, challenged: false });
            },
            "before-interactive-callback": () => {
              Object.assign(w, { challenged: true, down: false });
              if (appearance === "interaction-only") el.scrollIntoView({ block: "nearest" });
            },
            "expired-callback": () => {
              w.token = "";
            },
            // Returning nothing lets Turnstile retry on its own.
            "error-callback": () => {
              w.token = "";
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
        Object.assign(w, { token: "", challenged: false, open: false });
        w.generation++;
        remove();
      };
    },

    /** The token, `undefined` when the widget cannot mint one, or `null` when
     *  the wait was cut short. See waitForToken. */
    async take(opts: { waitMs: number; capMs: number }): Promise<string | undefined | null> {
      const token = await waitForToken(w, opts);
      if (token) reset();
      return token;
    },
  };
}
