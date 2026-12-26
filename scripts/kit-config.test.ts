// SvelteKit 3 moved its configuration out of svelte.config.js and into the
// `sveltekit(...)` Vite plugin (reddoor-maintenance P1-53, after the starter's
// reddoor-starter#187). These tests hold the places that move can go wrong
// without a build failing:
//   - the config object never reaching the plugin (the adapter and the
//     prerender policy would just vanish);
//   - a svelte.config.js coming back beside it (kit 3 refuses to start);
//   - `paths.origin` set, which makes it the only origin kit 3's CSRF check
//     accepts a form POST from, so /contact, /api/inquiry and /api/book would
//     answer 403 on every other host;
//   - `csrf.trustedOrigins` set, which opens those same endpoints to form
//     POSTs from other sites ("*" switches the check off altogether);
//   - an environment variable read in src/ but not declared in src/env.ts,
//     which kit 3 turns into `undefined` with only a build warning;
//   - a `$app/stores` import, whose stores throw app_stores_removed in kit 3.
// Run by vitest (vitest.config.js includes scripts/**/*.test.ts), node env.
import { describe, it, expect, vi } from "vitest";
import { parse } from "svelte/compiler";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfigFromFile, type Plugin, type PluginOption } from "vite";
import { variables } from "../src/env.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function flatten(option: PluginOption): Promise<Plugin[]> {
  const value = await option;
  if (!value) return [];
  if (Array.isArray(value)) return (await Promise.all(value.map(flatten))).flat();
  return [value as Plugin];
}

/** The options SvelteKit itself validated, read off its own plugin: what kit
 *  will actually use, not what a config file says. */
async function kitOptions(
  environment: Record<string, string | undefined> = {},
): Promise<Record<string, unknown>> {
  for (const [name, value] of Object.entries(environment)) vi.stubEnv(name, value);
  const loaded = await loadConfigFromFile(
    { command: "build", mode: "production" },
    join(repoRoot, "vite.config.js"),
    repoRoot,
  ).finally(() => vi.unstubAllEnvs());
  if (!loaded) throw new Error("vite.config.js did not load");
  const plugins = await flatten(loaded.config.plugins ?? []);
  const setup = plugins.find((p) => p.name === "vite-plugin-sveltekit-setup");
  if (!setup) throw new Error("vite.config.js does not register the sveltekit() plugin");
  return (setup.api as { options: Record<string, unknown> }).options;
}

/** What Netlify's build sets. A config can branch on any of these, so what must
 *  not be set is checked under them as well as under this machine's own. The
 *  fixtures flag is cleared because the config refuses it on Netlify. */
const NETLIFY_BUILD = {
  NETLIFY: "true",
  CI: "true",
  CONTEXT: "production",
  URL: "https://reddoorla.com",
  DEPLOY_PRIME_URL: "https://deploy-preview-1--reddoorla.netlify.app",
  VITE_REDDOOR_GATE_FIXTURES: undefined,
};
const BUILDS: [string, Record<string, string | undefined>][] = [
  ["this machine", {}],
  ["Netlify", NETLIFY_BUILD],
];

describe("the SvelteKit config reaches the sveltekit() plugin", () => {
  it("has no svelte.config.js or svelte.config.ts, which kit 3 refuses to start beside", () => {
    expect(existsSync(join(repoRoot, "svelte.config.js"))).toBe(false);
    expect(existsSync(join(repoRoot, "svelte.config.ts"))).toBe(false);
  });

  it("has no src/params/ directory, which kit 3 no longer reads (matchers live in src/params.ts)", () => {
    expect(existsSync(join(repoRoot, "src/params"))).toBe(false);
  });

  it("hands kit the Netlify adapter", async () => {
    const options = await kitOptions();
    expect((options.adapter as { name?: string } | undefined)?.name).toBe(
      "@sveltejs/adapter-netlify",
    );
  });

  it("keeps `$lib` resolving: kit 3 no longer provides it", async () => {
    const options = await kitOptions();
    expect(options.alias).toMatchObject({ $lib: "src/lib" });
  });

  it('hands kit the prerender policy: a broken internal link fails the build ("fail")', async () => {
    const options = await kitOptions();
    expect((options.prerender as { handleHttpError: unknown }).handleHttpError).toBe("fail");
  });

  it.each(BUILDS)(
    "never sets paths.origin, which would refuse form posts from every other host (%s)",
    async (_where, environment) => {
      const options = await kitOptions(environment);
      expect((options.paths as { origin?: string } | undefined)?.origin).toBeUndefined();
    },
  );

  it.each(BUILDS)("trusts no other site to post its forms (%s)", async (_where, environment) => {
    const options = await kitOptions(environment);
    expect((options.csrf as { trustedOrigins: string[] }).trustedOrigins).toEqual([]);
  });
});

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(svelte|ts|js)$/.test(entry) && !/\.(test|spec)\.ts$/.test(entry)) out.push(full);
  }
  return out;
}

/** Functions that are handed the whole private namespace, and where they are.
 *  Each file reads it through a parameter called `env`. */
const ENV_READERS: Record<string, string> = {
  pickCommerce: "src/lib/server/shop.ts",
  stripeSettings: "src/lib/server/shop.ts",
};

type EnvRead = { type: "public" | "private"; name: string };
type Node = { type: string; [key: string]: unknown };
const isNode = (value: unknown): value is Node =>
  typeof (value as Node | null)?.type === "string" && value !== null;

/**
 * What a source file does with "$app/env/public" and "$app/env/private".
 *
 * `reads` are the variables it names, through a namespace import (`env.NAME`,
 * `env["NAME"]`, `const { NAME } = env`) or a named import. kit 3 exports only
 * the declared names, so any of these on an undeclared name is `undefined` at
 * runtime with at most a build warning.
 *
 * `opaque` is every other use, whose variable cannot be read off the source and
 * so cannot be checked against src/env.ts: a computed key, a cast, an alias, a
 * spread, a dynamic import, a re-export. The exception is a call to one of
 * ENV_READERS, whose own reads are checked instead.
 *
 * Svelte's parser reads the .ts files too, wrapped in a script tag, so markup
 * and script go through one walk.
 */
function envUses(
  file: string,
  code: string,
  /** Names already bound to a namespace, for the ENV_READERS files. */
  bound: Record<string, EnvRead["type"]> = {},
): { reads: EnvRead[]; opaque: string[] } {
  const source = file.endsWith(".svelte") ? code : `<script lang="ts">\n${code}\n</script>`;
  const reads: EnvRead[] = [];
  const opaque: string[] = [];
  const namespaces = new Map(Object.entries(bound));
  const textOf = (node: Node) => source.slice(node.start as number, node.end as number);
  const envModule = (node: unknown) =>
    isNode(node) && typeof node.value === "string"
      ? (/^\$app\/env\/(public|private)$/.exec(node.value)?.[1] as EnvRead["type"] | undefined)
      : undefined;
  /** A name written out in the source: `NAME`, or "NAME" where a string can stand. */
  const spelled = (key: unknown, computed: unknown) => {
    if (!isNode(key)) return undefined;
    if (key.type === "Literal" && typeof key.value === "string") return key.value;
    return key.type === "Identifier" && !computed ? (key.name as string) : undefined;
  };

  function visit(node: Node, parent: Node | null, key: string) {
    if (node.type === "ImportDeclaration") {
      const type = envModule(node.source);
      if (type) {
        for (const specifier of node.specifiers as Node[]) {
          const local = (specifier.local as Node).name as string;
          const imported = spelled(specifier.imported, false);
          if (specifier.type === "ImportNamespaceSpecifier") namespaces.set(local, type);
          else if (imported) reads.push({ type, name: imported });
          else opaque.push(textOf(node));
        }
      }
      return;
    }
    if (envModule(node.source)) opaque.push(textOf(node));
    if (node.type === "Identifier" && namespaces.has(node.name as string)) {
      use(node, parent!, key, namespaces.get(node.name as string)!);
      return;
    }
    for (const [childKey, child] of Object.entries(node)) {
      for (const each of Array.isArray(child) ? child : [child]) {
        if (isNode(each)) visit(each, node, childKey);
      }
    }
  }

  function use(node: Node, parent: Node, key: string, type: EnvRead["type"]) {
    // `other.env`, `{ env: … }` and `typeof env` are not uses of the namespace;
    // a parameter called `env` is what a file in ENV_READERS reads it through.
    if (key === "property" && !parent.computed) return;
    if (key === "key" && !parent.computed) return;
    if (parent.type === "TSTypeQuery" || key === "params") return;

    if (key === "object" && parent.type === "MemberExpression") {
      const name = spelled(parent.property, parent.computed);
      if (name) reads.push({ type, name });
      else opaque.push(textOf(parent));
      return;
    }
    const pattern = parent.id;
    if (key === "init" && isNode(pattern) && pattern.type === "ObjectPattern") {
      for (const property of pattern.properties as Node[]) {
        const name = spelled(property.key, property.computed);
        if (name) reads.push({ type, name });
        else opaque.push(textOf(parent));
      }
      return;
    }
    const callee = parent.callee;
    if (key === "arguments" && isNode(callee) && (callee.name as string) in ENV_READERS) return;
    opaque.push(textOf(parent));
  }

  const { instance, module, fragment } = parse(source, { modern: true }) as unknown as Record<
    string,
    Node | null
  >;
  // Scripts first: the markup uses what they import.
  for (const root of [module, instance, fragment]) if (root) visit(root, null, "");
  return { reads, opaque };
}

describe("environment variables (kit 3 exposes only what src/env.ts declares)", () => {
  const files = walk(join(repoRoot, "src"));

  const uses = files.map((file) => {
    const path = relative(repoRoot, file);
    return { path, ...envUses(file, readFileSync(file, "utf8")) };
  });
  const declared = variables as Record<string, { public?: boolean }>;
  const undeclared = ({ type, name }: EnvRead) =>
    !(name in declared) || !!declared[name].public !== (type === "public");

  it("finds the reads it is meant to check (the instrument's control)", () => {
    const names = uses.flatMap(({ reads }) => reads.map((read) => read.name));
    for (const name of [
      "FORMS_INGEST_URL",
      "PUBLIC_TURNSTILE_SITE_KEY",
      "CRM_FUNNEL_ACTIVE_TOKEN",
      "PRISMIC_HIDDEN_CONTENT",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("sees every way a file can read one (the instrument's own control)", () => {
    const { reads, opaque } = envUses(
      "page.svelte",
      `<script lang="ts">
        import * as env from "$app/env/private";
        import { NAMED_A, NAMED_B as b, lower_case } from "$app/env/public";
        env.DOTTED;
        env["BRACKETED"];
        const {
          DESTRUCTURED, // with a comment
          RENAMED: r,
          "QUOTED": q,
        } = env;
        // env[IN_A_COMMENT]
        console.error("env is missing", { env: "prod" }, page.env);
        pickCommerce(env, { fetch });
      </script>
      <p data-env="env">{env.IN_MARKUP}</p>`,
    );
    expect(reads.map((read) => `${read.type}:${read.name}`).sort()).toEqual(
      [
        "private:BRACKETED",
        "private:DESTRUCTURED",
        "private:DOTTED",
        "private:IN_MARKUP",
        "private:QUOTED",
        "private:RENAMED",
        "public:NAMED_A",
        "public:NAMED_B",
        "public:lower_case",
      ].sort(),
    );
    expect(opaque).toEqual([]);
  });

  it.each([
    ["a computed key", "env[KEY];"],
    ["a computed key in a template", "`${proto}//${env[KEY]}`;"],
    ["a computed key before a destructure", "{ const v = env[KEY]; const { OK } = env; }"],
    ["a computed destructure", "const { [KEY]: v } = env;"],
    ["a cast", '(env as Record<string, string>)["HIDDEN"];'],
    ["an alias", "const e = env; e.HIDDEN;"],
    ["a spread", "({ ...env }).HIDDEN;"],
    ["a shorthand property", "read({ env });"],
    ["a rest binding", "const { OK, ...others } = env;"],
    ["the namespace handed on", "read(env);"],
    ["a dynamic import", '(await import("$app/env/private")).HIDDEN;'],
    ["a re-export", 'export * from "$app/env/private";'],
  ])("refuses a read whose name it cannot see: %s", (_shape, use) => {
    const { opaque } = envUses("server.ts", `import * as env from "$app/env/private";\n${use}`);
    expect(opaque).toHaveLength(1);
  });

  it("declares every variable src/ reads, as public exactly when it is read from $app/env/public", () => {
    const missing = uses.flatMap(({ path, reads }) =>
      reads.filter(undeclared).map(({ type, name }) => `${path}: ${name} from $app/env/${type}`),
    );
    expect(missing).toEqual([]);
  });

  it("declares every variable read by the functions handed the whole namespace", () => {
    for (const path of new Set(Object.values(ENV_READERS))) {
      const { reads, opaque } = envUses(path, readFileSync(join(repoRoot, path), "utf8"), {
        env: "private",
      });
      expect(reads, path).not.toEqual([]);
      expect(reads.filter(undeclared), path).toEqual([]);
      expect(opaque, path).toEqual([]);
    }
  });

  it("reads none in a form whose name this gate could not check", () => {
    expect(uses.flatMap(({ path, opaque }) => opaque.map((use) => `${path}: ${use}`))).toEqual([]);
  });

  it("imports nothing from $app/stores, whose stores throw app_stores_removed in kit 3", () => {
    const stores = files.filter((file) =>
      /(?:from|import\s*\()\s*["']\$app\/stores["']/.test(readFileSync(file, "utf8")),
    );
    expect(stores.map((f) => relative(repoRoot, f))).toEqual([]);
  });

  it("reads none through $env/*, whose `env` object is now only a view of the declared list", () => {
    const legacy = files.filter((file) =>
      /(?:from|import\s*\()\s*["']\$env\//.test(readFileSync(file, "utf8")),
    );
    expect(legacy.map((f) => relative(repoRoot, f))).toEqual([]);
  });
});
