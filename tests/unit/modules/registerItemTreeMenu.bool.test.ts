/**
 * Item-tree submenu visibility — Zotero 11 XUL boolean-attribute regression.
 *
 * On Zotero 11 boolean XUL attributes are presence-based: setting
 * `hidden="false"` or `checked="false"` still means true. The menu must use
 * the reflected JS properties so it appears for a PDF selection and hides
 * again when the selection has no PDF.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  registerItemTreeMenuForWindow,
  unregisterItemTreeMenu,
} from "../../../src/modules/registerItemTreeMenu";

/** Fake XULElement with presence-based hidden/checked, matching Zotero 11. */
class FakeXul {
  tagName: string;
  id = "";
  parentNode: FakeXul | null = null;
  children: FakeXul[] = [];
  removed = false;
  attrs: Record<string, string> = {};
  listeners: Record<string, Array<(event: any) => void>> = {};
  classList = { add: () => {} };
  style = { setProperty: () => {} };
  constructor(tagName: string) {
    this.tagName = tagName;
  }
  get hidden(): boolean {
    return "hidden" in this.attrs;
  }
  set hidden(value: boolean) {
    if (value) this.attrs.hidden = "true";
    else delete this.attrs.hidden;
  }
  get checked(): boolean {
    return "checked" in this.attrs;
  }
  set checked(value: boolean) {
    if (value) this.attrs.checked = "true";
    else delete this.attrs.checked;
  }
  appendChild(child: FakeXul): FakeXul {
    child.parentNode = this;
    child.removed = false;
    this.children.push(child);
    return child;
  }
  remove(): void {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
    this.removed = true;
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = String(value);
  }
  addEventListener(type: string, fn: (event: any) => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  removeEventListener(type: string, fn: (event: any) => void): void {
    this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn);
  }
  dispatch(type: string): void {
    for (const fn of this.listeners[type] ?? []) fn({ target: this });
  }
}

function setup() {
  const created: FakeXul[] = [];
  const popup = new FakeXul("menupopup");
  popup.id = "zotero-itemmenu";
  created.push(popup);
  const doc: any = {
    createXULElement(tag: string) {
      const el = new FakeXul(tag);
      created.push(el);
      return el;
    },
    getElementById(id: string) {
      return created.find((el) => el.id === id && !el.removed) ?? null;
    },
  };
  const selection = { items: [] as any[] };
  const win: any = {
    document: doc,
    ZoteroPane: {
      itemsView: {
        getSelectedItems: () => selection.items,
      },
    },
  };
  return { created, popup, win, selection };
}

const pdf = {
  id: 7,
  isAttachment: () => true,
  attachmentContentType: "application/pdf",
  attachmentFilename: "paper.pdf",
  getField: () => "Paper",
};

beforeEach(() => {
  (globalThis as any).Zotero = {
    debug: () => {},
    logError: () => {},
    Prefs: { get: () => "" },
  };
});

afterEach(() => {
  unregisterItemTreeMenu();
  delete (globalThis as any).Zotero;
});

describe("registerItemTreeMenu — Zotero 11 boolean attributes", () => {
  it("shows the submenu for a PDF selection and hides it otherwise", () => {
    const { created, popup, win, selection } = setup();
    registerItemTreeMenuForWindow(win);
    const menu = created.find((el) => el.id === "ztransplit-itemmenu")!;
    const separator = created.find((el) => el.id === "ztransplit-itemmenu-sep")!;
    expect(menu).toBeTruthy();
    expect(separator).toBeTruthy();

    // Initially hidden until a PDF is selected (old code set hidden="false"
    // which is still true under Zotero 11 presence semantics).
    selection.items = [pdf];
    popup.dispatch("popupshowing");
    expect(menu.hidden).toBe(false);
    expect(separator.hidden).toBe(false);

    selection.items = [];
    popup.dispatch("popupshowing");
    expect(menu.hidden).toBe(true);
    expect(separator.hidden).toBe(true);

    // All stateful entries start unchecked (checked="false" used to be true).
    selection.items = [pdf];
    popup.dispatch("popupshowing");
    const items = menu.children[0].children;
    expect(items).toHaveLength(5);
    for (const item of items) expect(item.checked).toBe(false);
  });
});
