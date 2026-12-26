import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

/**
 * The built site, served by `vite preview` beside the dev server the rest of
 * the suite uses. For what only a build can show: the shipped scripts under the
 * enforced security policy, with Turnstile on (security-headers.spec.ts).
 *
 * CI (ci.yml and nightly.yml) builds before the tests, so there it is always on,
 * and a missing build fails the run instead of skipping the test. In ci.yml the
 * accessibility audit has rebuilt by then, with the `/dev` fixture pages added.
 * Locally it serves whatever the last build left, so rebuild after changing the
 * policy, and is off when there is none.
 *
 * Both answers are settled once, by the config, and reach the test workers
 * through the environment: a build that starts or ends mid-run must not change
 * them. The port is a free one, so that two worktrees can run at once.
 */
const freePort = () =>
  execFileSync(process.execPath, [
    "-e",
    "const s=require('node:net').createServer().listen(0,()=>{console.log(s.address().port);s.close()})",
  ])
    .toString()
    .trim();

process.env.BUILT_SERVER_ENABLED ??=
  process.env.CI || existsSync(".svelte-kit/output/server/manifest.js") ? "1" : "0";
const enabled = process.env.BUILT_SERVER_ENABLED === "1";
if (enabled) process.env.BUILT_SERVER_PORT ||= freePort();
const port = Number(process.env.BUILT_SERVER_PORT);

export const BUILT_SERVER = {
  enabled,
  port,
  url: `http://localhost:${port}`,
  /** Cloudflare's published test key: always passes, on any hostname. */
  sitekey: "1x00000000000000000000AA",
};
