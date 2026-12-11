/**
 * 菜单对勾的两个状态查询函数：
 *   - getActiveBilingualModeForItem（bilingualLauncher，真实实现，宿主依赖打桩：
 *     通过 startBilingualSession 驱动真实会话状态，再查询模式）；
 *   - findSplitTabForItem（splitViewCleanup，纯 stateMap 查询，直接填充状态）。
 *
 * 对勾语义在这里钉死：会话只在条目 id 完全相等时可见（-1 哨兵与会话外的
 * 条目一律不可见）；分屏查询按左右任一窗格的条目 id 匹配，窗格未完成挂载
 * （适配器无 item）时不命中也不抛错。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { enterBilingualSessionMock, exitBilingualSessionMock, buildInterleaveMock } =
  vi.hoisted(() => ({
    enterBilingualSessionMock: vi.fn(),
    exitBilingualSessionMock: vi.fn(),
    buildInterleaveMock: vi.fn(),
  }));

vi.mock("../../../../../src/core/pdf/sdt/sdtBridge", () => ({
  enterBilingualSession: enterBilingualSessionMock,
  exitBilingualSession: exitBilingualSessionMock,
}));

vi.mock("../../../../../src/core/pdf/sdt/interleaveView", () => ({
  buildInterleave: buildInterleaveMock,
}));

vi.mock("../../../../../src/core/translation/translationEngines", () => ({
  supportsBatching: () => false,
  createTranslator: () => async () => "x",
  createAIBatchTranslator: vi.fn(),
}));

vi.mock("../../../../../src/utils/locale", () => ({
  getString: (key: string) => key,
}));

import {
  getActiveBilingualModeForItem,
  startBilingualSession,
  startBilingualSessionByItemID,
  stopBilingualSession,
} from "../../../../../src/core/pdf/sdt/bilingualLauncher";
import { findSplitTabForItem } from "../../../../../src/core/pdf/splitview/splitViewCleanup";
import { stateMap } from "../../../../../src/core/pdf/splitview/splitViewSync";

/** 造一个可切换/查询模式的 InterleaveHandle 桩。 */
function makeHandleStub() {
  let currentMode: "interleave" | "transOnly" = "interleave";
  return {
    setMode: vi.fn((mode: "interleave" | "transOnly") => {
      currentMode = mode;
    }),
    getMode: vi.fn(() => currentMode),
    isAlive: vi.fn(() => true),
    dispose: vi.fn(async () => {}),
  };
}

async function startSession(itemID: number, mode: "interleave" | "transOnly") {
  const handle = makeHandleStub();
  buildInterleaveMock.mockResolvedValue(handle);
  await startBilingualSession({
    reader: {},
    itemID,
    mode,
    targetLanguage: "zh-CN",
    cacheIdentity: "test-identity",
  });
  return handle;
}

beforeEach(() => {
  enterBilingualSessionMock.mockReset().mockResolvedValue({});
  exitBilingualSessionMock.mockReset().mockResolvedValue(undefined);
  buildInterleaveMock.mockReset();
  stateMap.clear();
});

afterEach(async () => {
  await stopBilingualSession();
  stateMap.clear();
});

describe("getActiveBilingualModeForItem — 菜单对勾的会话查询", () => {
  it("会话进行中按条目 id 返回当前模式，其他条目返回 null", async () => {
    await startSession(7, "interleave");
    expect(getActiveBilingualModeForItem(7)).toBe("interleave");
    expect(getActiveBilingualModeForItem(8)).toBeNull();
  });

  it("同条目切换模式后查询跟随新模式，且不重建会话", async () => {
    await startSession(7, "interleave");
    await startSession(7, "transOnly");
    expect(getActiveBilingualModeForItem(7)).toBe("transOnly");
    expect(enterBilingualSessionMock).toHaveBeenCalledTimes(1);
  });

  it("停止会话后返回 null；-1 哨兵与 undefined 输入恒为 null", async () => {
    await startSession(7, "interleave");
    await stopBilingualSession();
    expect(getActiveBilingualModeForItem(7)).toBeNull();
    expect(getActiveBilingualModeForItem(-1)).toBeNull();
    expect(getActiveBilingualModeForItem(undefined)).toBeNull();
    expect(getActiveBilingualModeForItem(null)).toBeNull();
  });

  it("会话在另一条目上启动时旧的查询随之失效", async () => {
    await startSession(7, "interleave");
    await startSession(9, "transOnly");
    expect(getActiveBilingualModeForItem(7)).toBeNull();
    expect(getActiveBilingualModeForItem(9)).toBe("transOnly");
  });
});

describe("会话存活守卫 — 死会话不复用", () => {
  it("队列自停（isAlive=false）后同条目再启动会重建会话并停掉死 handle", async () => {
    const handleA = makeHandleStub();
    buildInterleaveMock.mockResolvedValueOnce(handleA);
    await startBilingualSession({
      reader: {},
      itemID: 7,
      mode: "interleave",
      targetLanguage: "zh-CN",
    });
    // 视图拆毁使懒队列自停：handle 不再存活，但 active 尚未被清。
    handleA.isAlive.mockReturnValue(false);
    const handleB = makeHandleStub();
    buildInterleaveMock.mockResolvedValueOnce(handleB);
    await startBilingualSession({
      reader: {},
      itemID: 7,
      mode: "interleave",
      targetLanguage: "zh-CN",
    });
    expect(enterBilingualSessionMock).toHaveBeenCalledTimes(2);
    expect(handleA.dispose).toHaveBeenCalled();
    expect(getActiveBilingualModeForItem(7)).toBe("interleave");
  });

  it("存活会话同条目再启动仍复用，不重建", async () => {
    const handleA = makeHandleStub();
    buildInterleaveMock.mockResolvedValueOnce(handleA);
    await startBilingualSession({
      reader: {},
      itemID: 7,
      mode: "interleave",
      targetLanguage: "zh-CN",
    });
    await startBilingualSession({
      reader: {},
      itemID: 7,
      mode: "transOnly",
      targetLanguage: "zh-CN",
    });
    expect(enterBilingualSessionMock).toHaveBeenCalledTimes(1);
    expect(handleA.setMode).toHaveBeenCalledWith("transOnly");
  });

  it("队列自停回调（onSessionDead）清空 active，菜单对勾随之失效", async () => {
    let capturedOpts: any = null;
    buildInterleaveMock.mockImplementation(async (_session: any, opts: any) => {
      capturedOpts = opts;
      return makeHandleStub();
    });
    await startBilingualSession({
      reader: {},
      itemID: 7,
      mode: "interleave",
      targetLanguage: "zh-CN",
    });
    expect(getActiveBilingualModeForItem(7)).toBe("interleave");
    expect(typeof capturedOpts.onSessionDead).toBe("function");
    capturedOpts.onSessionDead();
    expect(getActiveBilingualModeForItem(7)).toBeNull();
  });
});

describe("条目树入口找不到阅读器 — 报错可区分", () => {
  it("轮询找不到匹配阅读器时抛「无法确定当前阅读器」，而非误报 SDT 缺失", async () => {
    vi.useFakeTimers();
    try {
      const win = {
        Zotero_Tabs: { selectedID: "tab-x" },
        Zotero: { Reader: { getByTabID: () => null } },
      };
      const p = startBilingualSessionByItemID({ win, itemID: 7, mode: "interleave" });
      const assertion = expect(p).rejects.toThrow("itemtree-launch-no-reader");
      await vi.advanceTimersByTimeAsync(16000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("findSplitTabForItem — 菜单对勾的分屏查询", () => {
  const setState = (tabID: string, leftID: number | undefined, rightID: number | undefined) => {
    stateMap.set(tabID, {
      tabID,
      ...(leftID !== undefined ? { leftAdapter: { item: { id: leftID } } } : {}),
      ...(rightID !== undefined
        ? { rightAdapter: { item: { id: rightID } } }
        : {}),
    } as any);
  };

  it("左窗格或右窗格持有该条目即命中", () => {
    setState("tab-a", 11, 12);
    expect(findSplitTabForItem(11)?.tabID).toBe("tab-a");
    expect(findSplitTabForItem(12)?.tabID).toBe("tab-a");
    expect(findSplitTabForItem(13)).toBeUndefined();
  });

  it("窗格未完成挂载（适配器无 item）时不命中也不抛错", () => {
    setState("tab-b", undefined, 12);
    expect(findSplitTabForItem(12)?.tabID).toBe("tab-b");
    expect(findSplitTabForItem(11)).toBeUndefined();
  });

  it("undefined / null 输入直接返回 undefined", () => {
    setState("tab-c", 11, 12);
    expect(findSplitTabForItem(undefined)).toBeUndefined();
    expect(findSplitTabForItem(null)).toBeUndefined();
  });
});
