import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { compile, compileModule } from "svelte/compiler";
import { render } from "svelte/server";
import type { Component } from "svelte";

/**
 * Render a component for a test, rather than grepping its source.
 *
 * Used by every test whose subject is TEMPLATE STRUCTURE — which branch of a
 * conditional a reader actually lands in. A source-text assertion cannot see
 * that: swap the two branches of an `{#if}` and every `toContain` on the file
 * still passes while the page prints the opposite of what it means. This lives
 * in its own file because two test files need it and a second copy would be a
 * second thing to keep true.
 *
 * `svelte/compiler` compiles a `lang="ts"` component to a server module directly
 * (Svelte 5 strips the type annotations itself). Components nested inside it are
 * compiled by the Svelte plugin in vitest.config.js as they are imported. A route's
 * `+page.svelte` works too: its `import type { PageData } from "./$types"` is
 * type-only, so Svelte strips it before the module is ever loaded.
 *
 * The output goes under `.svelte-kit/` rather than `node_modules/`: vitest
 * externalises `node_modules`, so a module written there is loaded by node
 * itself, and node resolves neither an extensionless `.ts` sibling nor the
 * `$lib` alias. Under `.svelte-kit/` (already gitignored and prettier-ignored)
 * the module goes through vite, which resolves both. A component compiled away
 * from its own directory still needs its `./…` sibling specifiers pointed back
 * at the directory it came from, which is the rewrite below.
 */
export const ssr = async <P extends Record<string, unknown>>(
  path: string,
): Promise<Component<P>> => {
  const dir = path.slice(0, path.lastIndexOf("/") + 1);
  const out = compile(readFileSync(path, "utf-8"), {
    generate: "server",
    filename: path.slice(dir.length),
  });
  const outDir = ".svelte-kit/report-ssr";
  mkdirSync(outDir, { recursive: true });
  const file = `${process.cwd()}/${outDir}/${path.replace(/[^a-zA-Z0-9]+/g, "-")}.js`;
  const from = `${process.cwd()}/${dir}`;
  writeFileSync(
    file,
    out.js.code.replace(/(from\s+")\.\//g, (_m, head) => `${head}${from}`),
  );
  const mod = (await import(pathToFileURL(file).href)) as { default: Component<P> };
  return mod.default;
};

/**
 * A `.svelte.ts` runes module, loaded for a test the way `ssr` loads a
 * component: its types stripped by TypeScript (Svelte's `compileModule` reads
 * JavaScript only), compiled for the server, where `$state` is a plain value,
 * and written under `.svelte-kit/` so vite resolves `$lib` and its siblings.
 * Added for the shop's browser-side Stripe code (reddoorla/reddoor-website#432).
 */
export const ssrModule = async <M>(path: string): Promise<M> => {
  const { transpileModule, ModuleKind, ScriptTarget } = await import("typescript");
  const dir = path.slice(0, path.lastIndexOf("/") + 1);
  const js = transpileModule(readFileSync(path, "utf-8"), {
    compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 },
  }).outputText;
  const out = compileModule(js, { generate: "server", filename: path.slice(dir.length) });
  const outDir = ".svelte-kit/report-ssr";
  mkdirSync(outDir, { recursive: true });
  const file = `${process.cwd()}/${outDir}/${path.replace(/[^a-zA-Z0-9]+/g, "-")}.js`;
  const from = `${process.cwd()}/${dir}`;
  writeFileSync(
    file,
    out.js.code.replace(/(from\s+")\.\//g, (_m, head) => `${head}${from}`),
  );
  return (await import(pathToFileURL(file).href)) as M;
};

/**
 * The rendered body as plain text: comment markers out, whitespace flattened —
 * so an assertion about a sentence does not depend on where prettier chose to
 * wrap it.
 */
export const renderText = <P extends Record<string, unknown>>(
  component: Component<P>,
  props: P,
): string =>
  render(component, { props })
    .body.replace(/<!--.*?-->/g, "")
    .replace(/\s+/g, " ")
    .trim();
