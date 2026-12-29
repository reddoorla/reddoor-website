import { expect, type APIRequestContext, type TestInfo } from "@playwright/test";
import { ALL_PASS_REPORT } from "../../src/lib/report/fixtures/all-pass";

/**
 * The local stand-in for maintenance's report API, used by edit-save.spec.ts
 * (W1) and edit-mode.spec.ts. Shared by the Playwright config, which starts the stub and points the
 * dev server at it, and by the specs, which seed it.
 *
 * Off when E2E_AUDIT_TOKEN is set: that run is pointed at a real maintenance
 * deploy by its own environment, and the stub must not replace it.
 */
const port = Number(process.env.EDIT_STUB_PORT || 5197);

export const EDIT_STUB = {
  enabled: !process.env.E2E_AUDIT_TOKEN,
  port,
  url: `http://127.0.0.1:${port}`,
  editKey: "smoke-edit-key",
  editToken: "smoke-edit-token",
};

/**
 * One token per test run: under fullyParallel, tests (and repeats of one test)
 * run at once, and a shared token let one run's seed wipe another's saved edit
 * (review round 1 reproduced it, 2 failures in 40).
 */
export function tokenFor(kind: string, info: TestInfo): string {
  return `smoke-${kind}-w${info.workerIndex}-r${info.repeatEachIndex}-t${info.retry}`.padEnd(
    22,
    "x",
  );
}

/** Puts an invented report in the stub: a draft, or one a reader may open. */
export async function seed(
  request: APIRequestContext,
  token: string,
  { approved }: { approved: boolean },
): Promise<void> {
  const res = await request.post(`${EDIT_STUB.url}/__seed`, {
    data: { token, report: ALL_PASS_REPORT, approved },
  });
  expect(res.ok()).toBe(true);
}
