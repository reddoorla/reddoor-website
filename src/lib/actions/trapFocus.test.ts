import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trapFocus } from "./trapFocus";

// The action reads and moves focus on `document` and the node, and defers
// with requestAnimationFrame. These stubs stand in for the parts it touches.
function focusable(name: string) {
  return { name, focus: vi.fn(), isConnected: true, getClientRects: () => [1] };
}

function fakeNode() {
  const attrs = new Map<string, string>();
  return {
    querySelector: () => null,
    querySelectorAll: () => [],
    contains: () => false,
    hasAttribute: (a: string) => attrs.has(a),
    setAttribute: (a: string, v: string) => void attrs.set(a, v),
    focus: vi.fn(),
  };
}

const listeners = new Map<string, Set<unknown>>();
let activeElement: unknown = null;

beforeEach(() => {
  listeners.clear();
  activeElement = null;
  vi.stubGlobal("document", {
    get activeElement() {
      return activeElement;
    },
    body: {},
    addEventListener: (type: string, fn: unknown) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: unknown) => void listeners.get(type)?.delete(fn),
  });
  // Run the deferred frame at once, so the test sees the restore.
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => cb());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("trapFocus, on close", () => {
  it("restores focus to the element focused before, when restoreFocus says nothing (#408)", () => {
    const opener = focusable("opener");
    activeElement = opener;
    const node = fakeNode();
    const action = trapFocus(node as unknown as HTMLElement, { restoreFocus: () => undefined });
    // Focus has left the closing overlay for <body> by the time it is restored.
    activeElement = document.body;
    action.destroy();
    expect(opener.focus).toHaveBeenCalledTimes(1);
  });

  it("moves no focus when restoreFocus gives null: a page is taking it (#408)", () => {
    const opener = focusable("opener");
    activeElement = opener;
    const node = fakeNode();
    const action = trapFocus(node as unknown as HTMLElement, { restoreFocus: () => null });
    activeElement = document.body;
    action.destroy();
    expect(opener.focus).not.toHaveBeenCalled();
  });
});
