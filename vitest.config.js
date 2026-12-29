import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// Dedicated unit-test config, separate from vite.config.js so the SvelteKit /
// Tailwind plugins don't load for plain function tests. Covers the pure utils in
// src/lib/utils and the pure planning logic in scripts/ (no DOM needed → node
// environment).
//
// The Svelte plugin alone is loaded, so a test can server-render a component
// and everything it nests (src/lib/report/ssr-test-harness.ts).
export default defineConfig({
  plugins: [svelte({ configFile: false })],
  resolve: {
    alias: {
      // SvelteKit normally supplies this; without its plugin loaded, a server
      // module importing `$lib/...` (e.g. /api/inquiry pulling in the CRM
      // client) would fail to resolve. `$env` stays hand-mocked per test.
      $lib: fileURLToPath(new URL("./src/lib", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.{mjs,ts}"],
    // Fixtures stamp generatedAt at 09:00Z; a date printed through
    // toLocaleDateString rolls back a day west of UTC-9, and CI runs in UTC
    // — a TZ-dependent assertion already reached #133 once (see the note at
    // the top of .github/workflows/ci.yml), so pin these unit tests to it.
    env: { TZ: "UTC" },
  },
});
