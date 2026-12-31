/**
 * ReaderPane#waitForBrowserLoad — Zotero 11 regression.
 *
 * A remote <browser> starts on about:blank, whose document is already
 * `readyState === "complete"`. Waiting only for `complete` or a `load` event
 * therefore attached too early and called `createReader` on about:blank
 * (TypeError: wrappedWin.createReader is not a function). The adapter must
 * wait for the actual resource://zotero/reader/reader.html document.
 */

import { afterEach, describe, expect, it } from "vitest";
import { ReaderPane } from "../../src/core/pdf/splitview/readerPaneAdapter";

const originalZotero = (globalThis as any).Zotero;

function installHost() {
  (globalThis as any).Zotero = {
    debug: () => {},
    Promise: {
      delay: (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 2))),
    },
  };
}

function browserWith(doc: { href: string; readyState: string }) {
  return {
    get contentDocument() {
      return {
        location: { href: doc.href },
        readyState: doc.readyState,
      };
    },
  };
}

afterEach(() => {
  if (originalZotero === undefined) delete (globalThis as any).Zotero;
  else (globalThis as any).Zotero = originalZotero;
});

describe("ReaderPane#waitForBrowserLoad", () => {
  it("ignores an already-complete about:blank and waits for reader.html", async () => {
    installHost();
    const pane = new ReaderPane(null);
    const doc = { href: "about:blank", readyState: "complete" };
    const promise = (pane as any).waitForBrowserLoad(browserWith(doc), 1000);
    let settled = false;
    void promise.then(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(settled).toBe(false);

    doc.href = "resource://zotero/reader/reader.html";
    await expect(promise).resolves.toBeUndefined();
  });

  it("does not settle while reader.html is still loading", async () => {
    installHost();
    const pane = new ReaderPane(null);
    const doc = {
      href: "resource://zotero/reader/reader.html",
      readyState: "interactive",
    };
    const promise = (pane as any).waitForBrowserLoad(browserWith(doc), 1000);
    let settled = false;
    void promise.then(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(settled).toBe(false);
    doc.readyState = "complete";
    await expect(promise).resolves.toBeUndefined();
  });

  it("resolves immediately when reader.html is already complete", async () => {
    installHost();
    const pane = new ReaderPane(null);
    const browser = browserWith({
      href: "resource://zotero/reader/reader.html",
      readyState: "complete",
    });
    await expect((pane as any).waitForBrowserLoad(browser, 1000)).resolves.toBeUndefined();
  });

  it("rejects instead of attaching to a document that never becomes reader.html", async () => {
    installHost();
    const pane = new ReaderPane(null);
    const browser = browserWith({ href: "about:blank", readyState: "complete" });
    await expect((pane as any).waitForBrowserLoad(browser, 25)).rejects.toThrow();
  });
});
