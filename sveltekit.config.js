import { createKitConfig } from "@reddoorla/maintenance/configs/svelte";
import adapter from "@sveltejs/adapter-netlify";

// VITE_REDDOOR_GATE_FIXTURES=1 builds the /dev fixtures into the bundle, for
// the a11y gate's own build and nothing else (src/routes/dev/+layout.server.ts,
// reddoor-maintenance#948). Set on Netlify it would deploy them, so refuse it
// there, at module load.
if (process.env.VITE_REDDOOR_GATE_FIXTURES && process.env.NETLIFY) {
  throw new Error(
    "VITE_REDDOOR_GATE_FIXTURES is set on Netlify: it builds the /dev fixtures into the " +
      "deployed site. It belongs to the a11y gate's own build (reddoor-maint audit) only. " +
      "Unset it in the Netlify environment.",
  );
}

// SvelteKit 3 refuses `svelte.config.js` (`config_file_unsupported`): its
// configuration is passed to the `sveltekit(...)` plugin in vite.config.js,
// top-level, with no `kit` namespace. It lives here rather than inline so
// eslint.config.js and scripts/kit-config.test.ts read the same object.
//
// Three SvelteKit 3 behaviours that differ from 2 and that nothing here sets
// (#266):
//   - Open tabs look for a new deploy: hourly (`version.pollInterval`, off in
//     2), when the tab regains focus, and from response headers. The first
//     navigation after one is found is a full page load.
//   - The CSRF check also covers a POST, PUT, PATCH or DELETE that sends no
//     Content-Type. From another origin, or with no Origin header, it gets a
//     403. A server calling an endpoint here must send its Content-Type.
//   - Do not use `read()` from `$app/server` without trying it on a deploy: the
//     Netlify adapter (7.1.1) reads from .netlify/server/, but writes the
//     server to .netlify/v1/sveltekit/server/.
export default createKitConfig({
  adapter: adapter({ edge: false, split: false }),
  // "fail", not "warn": a broken internal link must break the build, not
  // prerender green and 404 in production.
  prerender: { handleHttpError: "fail" },
});
