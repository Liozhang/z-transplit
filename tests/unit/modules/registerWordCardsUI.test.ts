/**
 * Word-cards library entry points — Zotero 11 multi-library-tab regression.
 *
 * Zotero 11 can own several LibraryViews per main window; each view has its
 * own toolbar DOM with suffixed ids. The button must be injected into every
 * view by onLibraryViewLoad, removed per view, and the Zotero 10 document-level
 * fallback must keep working.
 */

import { describe, expect, it } from "vitest";
import {
  registerWordCardsUIForWindow,
  registerWordCardsUIForLibraryView,
  unregisterWordCardsUIForWindow,
  unregisterWordCardsUIForLibraryView,
} from "../../../src/modules/registerWordCardsUI";

class FakeElement {
  tagName: string;
  id = "";
  className = "";
  children: FakeElement[] = [];
  parentNode: FakeElement | null = null;
  isConnected = false;
  removed = false;
  attrs: Record<string, string> = {};
  style = { setProperty: () => {} };
  classList = { add: () => {} };
  constructor(tagName: string) {
    this.tagName = tagName;
  }
  appendChild(child: FakeElement): FakeElement {
    child.parentNode = this;
    child.isConnected = true;
    child.removed = false;
    this.children.push(child);
    return child;
  }
  remove(): void {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
    this.isConnected = false;
    this.removed = true;
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = String(value);
  }
  addEventListener(): void {}
  querySelector(selector: string): FakeElement | null {
    const m = /^\[id="([^"]+)"\]$/.exec(selector);
    if (!m) return null;
    const walk = (el: FakeElement): FakeElement | null => {
      for (const child of el.children) {
        if (child.id === m[1]) return child;
        const nested = walk(child);
        if (nested) return nested;
      }
      return null;
    };
    return walk(this);
  }
}

function makeDoc() {
  const created: FakeElement[] = [];
  const toolsPopup = new FakeElement("menupopup");
  toolsPopup.id = "menu_ToolsPopup";
  created.push(toolsPopup);
  const doc: any = {
    createXULElement(tag: string) {
      const el = new FakeElement(tag);
      created.push(el);
      return el;
    },
    getElementById(id: string) {
      return created.find((el) => el.id === id && !el.removed) ?? null;
    },
  };
  return { doc, toolsPopup, created };
}

function makeView(toolbar: FakeElement, tabID: string) {
  return {
    tabID,
    ownerDocument: null as any,
    getElement(id: string) {
      return id === "zotero-items-toolbar" ? toolbar : null;
    },
    querySelector(selector: string) {
      return selector.includes("zotero-items-toolbar") ? toolbar : null;
    },
  };
}

describe("registerWordCardsUI — Zotero 11 library views", () => {
  it("injects one button per library view and a single Tools item", () => {
    const { doc, toolsPopup } = makeDoc();
    const primaryToolbar = new FakeElement("hbox");
    primaryToolbar.id = "zotero-items-toolbar";
    const secondaryToolbar = new FakeElement("hbox");
    secondaryToolbar.id = "zotero-items-toolbar-tab-2";
    const primary = makeView(primaryToolbar, "zotero-pane");
    const secondary = makeView(secondaryToolbar, "tab-2");
    primary.ownerDocument = doc;
    secondary.ownerDocument = doc;
    const win: any = {
      document: doc,
      ZoteroPane: { libraryViews: [primary, secondary], primaryLibraryView: primary },
    };

    registerWordCardsUIForWindow(win);
    expect(primaryToolbar.children.map((c) => c.id)).toEqual([
      "ztransplit-wordcards-button",
    ]);
    expect(secondaryToolbar.children.map((c) => c.id)).toEqual([
      "ztransplit-wordcards-button-tab-2",
    ]);
    expect(toolsPopup.children.map((c) => c.id)).toEqual([
      "ztransplit-tools-wordcards",
    ]);

    // Idempotent across repeated startup/hook calls.
    registerWordCardsUIForWindow(win);
    registerWordCardsUIForLibraryView(win, secondary);
    expect(primaryToolbar.children).toHaveLength(1);
    expect(secondaryToolbar.children).toHaveLength(1);
    expect(toolsPopup.children).toHaveLength(1);

    // Closing one library tab removes only that view's button.
    unregisterWordCardsUIForLibraryView(secondary);
    expect(secondaryToolbar.children).toHaveLength(0);
    expect(primaryToolbar.children).toHaveLength(1);
    expect(toolsPopup.children).toHaveLength(1);

    // Closing the window removes everything left for that window.
    unregisterWordCardsUIForWindow(win);
    expect(primaryToolbar.children).toHaveLength(0);
    expect(toolsPopup.children).toHaveLength(0);
  });

  it("injects a new button when a library view is loaded after the window", () => {
    const { doc, toolsPopup } = makeDoc();
    const win: any = { document: doc, ZoteroPane: { libraryViews: [] } };
    // onMainWindowLoad: no library view exists yet — no toolbar, no crash.
    registerWordCardsUIForWindow(win);

    const toolbar = new FakeElement("hbox");
    toolbar.id = "zotero-items-toolbar";
    const view = makeView(toolbar, "zotero-pane");
    view.ownerDocument = doc;
    win.ZoteroPane.libraryViews = [view];
    win.ZoteroPane.primaryLibraryView = view;
    registerWordCardsUIForLibraryView(win, view);
    expect(toolbar.children.map((c) => c.id)).toEqual([
      "ztransplit-wordcards-button",
    ]);
    unregisterWordCardsUIForWindow(win);
    expect(toolbar.children).toHaveLength(0);
    expect(toolsPopup.children).toHaveLength(0);
  });

  it("keeps the Zotero 10 document-level toolbar fallback", () => {
    const { doc, toolsPopup, created } = makeDoc();
    const toolbar = new FakeElement("hbox");
    toolbar.id = "zotero-items-toolbar";
    created.push(toolbar);
    const win: any = { document: doc };

    registerWordCardsUIForWindow(win);
    expect(toolbar.children.map((c) => c.id)).toEqual([
      "ztransplit-wordcards-button",
    ]);
    expect(toolsPopup.children.map((c) => c.id)).toEqual([
      "ztransplit-tools-wordcards",
    ]);

    // Second call sees both existing ids and does not duplicate.
    registerWordCardsUIForWindow(win);
    expect(toolbar.children).toHaveLength(1);
    expect(toolsPopup.children).toHaveLength(1);

    unregisterWordCardsUIForWindow(win);
    expect(toolbar.children).toHaveLength(0);
    expect(toolsPopup.children).toHaveLength(0);
  });
});
