import type { turnstileTokens } from "$lib/turnstile-token";

const TOKEN_WAIT = { waitMs: 15_000, capMs: 20_000 };

/**
 * Puts a Turnstile token on a form about to be posted with `use:enhance`.
 * Returns what to tell the visitor when the form must not be posted yet, or
 * undefined to go ahead, with a token or without one.
 *
 * `latest` reads the form again after the wait, because the visitor can still
 * type during it.
 */
export async function addToken(
  formData: FormData,
  latest: () => FormData,
  take: ReturnType<typeof turnstileTokens>["take"],
  challenged: boolean,
): Promise<string | undefined> {
  // The fleet's probe submits from a headless browser that gets no token.
  if (formData.get("testMode") === "true") return;
  const token = challenged ? null : await take(TOKEN_WAIT);
  if (token === null) {
    return "Please complete the security check above, then send your message again. If it won’t complete, email info@reddoorla.com.";
  }
  for (const [name, value] of latest()) formData.set(name, value);
  if (token) formData.set("cf-turnstile-response", token);
}
