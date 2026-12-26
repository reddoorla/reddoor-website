import { existsSync } from "node:fs";

/**
 * The built site, served by `vite preview` beside the dev server the rest of
 * the suite uses. For what only a build can show: the shipped scripts under the
 * enforced security policy, with Turnstile on (security-headers.spec.ts).
 *
 * CI (ci.yml and nightly.yml) runs `pnpm build` before the tests, so there it is
 * always on, and a missing build fails the run instead of skipping the test.
 * Locally it serves whatever the last build left, so rebuild after changing the
 * policy, and is off when there is none.
 */
const port = Number(process.env.BUILT_SERVER_PORT || 5198);

export const BUILT_SERVER = {
  enabled: !!process.env.CI || existsSync(".svelte-kit/output/server/manifest.js"),
  port,
  url: `http://localhost:${port}`,
  /** Cloudflare's published test key: always passes, on any hostname. */
  sitekey: "1x00000000000000000000AA",
};
