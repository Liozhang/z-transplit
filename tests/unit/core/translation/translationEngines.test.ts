/**
 * translationEngines real-logic tests.
 *
 * Real engine selection + wire contracts + cache behavior run against a
 * URL-routed global fetch stub. Prefs are map-backed (plugin-prefixed keys
 * via getPrefDynamic). The custom (OpenAI-compatible) engine path runs the
 * real openaiCompat client — only `fetch` is stubbed.
 *
 * Ported from leadero's tests/unit/core/translation/translationEngines.test.ts
 * with the "ai" engine removed: its cases now target the "custom" engine, and
 * the ModelRouter/translateParagraphs module mocks are gone (no such modules).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  fetchCalls: [] as any[],
  routes: [] as Array<{
    match: (url: string) => boolean;
    respond: (call: any) => any;
  }>,
}));

vi.mock("../../../../src/utils/locale", () => ({
  // 返回键名（带 args 时附 JSON），与 leadero 的 research.test.ts 同款——
  // 断言因此钉的是"走对了哪个错误分支"，而不是某个语言的文案。
  getString: (key: string, opts?: any) =>
    opts && Object.keys(opts).length > 0
      ? `${key}:${JSON.stringify(opts)}`
      : key,
}));

import {
  getEngineConfig,
  clearTranslationCache,
  resetBingWebSession,
  resetYoudaoThrottleGate,
  createTranslator,
  createAIBatchTranslator,
  supportsBatching,
  engineCacheIdentity,
} from "../../../../src/core/translation/translationEngines";
import { DEFAULT_AI_PROMPT } from "../../../../src/core/translation/promptTemplate";

// z-transplit has no shared vitest setup file (see vitest.config.ts), so the
// Zotero global the pref layer expects is installed here.
const Z: any = (globalThis as any).Zotero ?? {};

function jsonResponse(obj: any, ok = true, status = 200, statusText = "OK") {
  return {
    ok,
    status,
    statusText,
    json: async () => obj,
    text: async () => JSON.stringify(obj),
  };
}

function setPrefs(prefs: Record<string, unknown>) {
  Z.Prefs = {
    get: (k: string) => {
      for (const [suffix, v] of Object.entries(prefs)) {
        if (String(k).endsWith(suffix)) return v;
      }
      return undefined;
    },
  };
}

function route(match: string | RegExp, respond: (call: any) => any) {
  h.routes.push({
    match: (url) =>
      typeof match === "string" ? url.includes(match) : match.test(url),
    respond,
  });
}

beforeEach(() => {
  h.fetchCalls.length = 0;
  h.routes.length = 0;
  (globalThis as any).Zotero = Z;
  setPrefs({});
  clearTranslationCache();
  resetBingWebSession();
  // 有道的限流闸门是模块级的：上一个用例触发的冷却窗口不得泄漏到下一个。
  resetYoudaoThrottleGate();
  delete Z.PDFTranslate;

  vi.stubGlobal("fetch", (url: string, init: any = {}) => {
    const call = {
      url,
      method: init.method ?? "GET",
      headers: init.headers ?? {},
      body: init.body,
      signal: init.signal,
    };
    h.fetchCalls.push(call);
    for (const r of h.routes) {
      if (r.match(url)) return Promise.resolve(r.respond(call));
    }
    return Promise.resolve(jsonResponse({}, false, 404, "no route"));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getEngineConfig", () => {
  it("defaults: google engine (keyless), global bing region, empty custom model (server default)", () => {
    const cfg = getEngineConfig();
    expect(cfg).toMatchObject({
      engineType: "google",
      bingRegion: "global",
      customModel: "",
      deeplUseFree: false,
    });
  });

  it("reads engine settings from prefs (deepl free tier flag is a string)", () => {
    setPrefs({
      "translate.engineType": "deepl",
      "translate.deepl.apiKey": "key-1",
      "translate.deepl.useFree": "true",
      "translate.custom.model": "qwen-max",
    });
    const cfg = getEngineConfig();
    expect(cfg.engineType).toBe("deepl");
    expect(cfg.deeplApiKey).toBe("key-1");
    expect(cfg.deeplUseFree).toBe(true);
    expect(cfg.customModel).toBe("qwen-max");
  });
});

describe("engine wire contracts", () => {
  it("google free endpoint: sl/tl params, sentences joined", async () => {
    setPrefs({ "translate.engineType": "google" });
    route("translate_a/single", () =>
      jsonResponse([
        [
          ["你好", "hello", null, null],
          ["世界", "world", null, null],
        ],
        null,
        "en",
      ]),
    );

    const t = createTranslator("zh-CN");
    const out = await t("hello world", "zh-CN");
    expect(out).toBe("你好世界");
    expect(h.fetchCalls[0].method).toBe("GET");
    expect(h.fetchCalls[0].url).toContain("sl=auto");
    expect(h.fetchCalls[0].url).toContain("tl=zh-CN"); // zh region preserved
  });

  it("google with API key: v2 POST body {q, target, format}", async () => {
    setPrefs({
      "translate.engineType": "google",
      "translate.google.apiKey": "gk-1",
    });
    route("language/translate/v2", () =>
      jsonResponse({ data: { translations: [{ translatedText: "Salut" }] } }),
    );

    const t = createTranslator("fr-FR", "en-US");
    const out = await t("hello", "fr-FR", "en-US");
    expect(out).toBe("Salut");
    const call = h.fetchCalls[0];
    expect(call.method).toBe("POST");
    expect(call.url).toContain("key=gk-1");
    const body = JSON.parse(call.body);
    expect(body).toEqual({
      q: "hello",
      source: "en",
      target: "fr",
      format: "text",
    });
  });

  it("bing: subscription headers, Text array body, empty from for auto", async () => {
    setPrefs({
      "translate.engineType": "bing",
      "translate.bing.apiKey": "bk-1",
      "translate.bing.region": "eastasia",
    });
    route("cognitive.microsofttranslator", () =>
      jsonResponse([{ translations: [{ text: "Hola" }] }]),
    );

    const t = createTranslator("es-ES");
    expect(await t("hello", "es-ES")).toBe("Hola");
    const call = h.fetchCalls[0];
    expect(call.headers["Ocp-Apim-Subscription-Key"]).toBe("bk-1");
    expect(call.headers["Ocp-Apim-Subscription-Region"]).toBe("eastasia");
    expect(call.url).toContain("from=&");
    expect(JSON.parse(call.body)).toEqual([{ Text: "hello" }]);
    // Azure 端点也要有超时：无 signal 的请求会挂到操作系统网络超时。
    expect(call.signal).toBeDefined();
  });

  it("bing without a key fails fast with a configuration error", async () => {
    setPrefs({ "translate.engineType": "bing" });
    const t = createTranslator("es-ES");
    await expect(t("hello", "es-ES")).rejects.toThrow(
      "translation-error-bing-not-configured",
    );
    expect(h.fetchCalls).toHaveLength(0);
  });

  it("deepl: zh-CN→ZH mapping, free host, auth header, form body", async () => {
    setPrefs({
      "translate.engineType": "deepl",
      "translate.deepl.apiKey": "dk-1:fx",
      "translate.deepl.useFree": "true",
    });
    route("api-free.deepl.com", (call) => {
      const params = new URLSearchParams(call.body);
      return jsonResponse({
        translations: [
          { text: `[${params.get("target_lang")}]{${params.get("text")}}` },
        ],
      });
    });

    const t = createTranslator("zh-CN", "en-US");
    expect(await t("hello", "zh-CN", "en-US")).toBe("[ZH]{hello}");
    const call = h.fetchCalls[0];
    expect(call.url).toContain("https://api-free.deepl.com/v2/translate");
    expect(call.headers.Authorization).toBe("DeepL-Auth-Key dk-1:fx");
    expect(call.headers["Content-Type"]).toBe(
      "application/x-www-form-urlencoded",
    );
    expect(new URLSearchParams(call.body).get("source_lang")).toBe("EN");
    // DeepL 同样带超时（免费版配额紧，429 退避另见专测）。
    expect(call.signal).toBeDefined();
  });

  it("deepl auto source omits source_lang; pro host by default", async () => {
    setPrefs({
      "translate.engineType": "deepl",
      "translate.deepl.apiKey": "dk-2",
    });
    route("api.deepl.com", () =>
      jsonResponse({ translations: [{ text: "ok" }] }),
    );

    const t = createTranslator("de-DE");
    await t("hi", "de-DE");
    const body = new URLSearchParams(h.fetchCalls[0].body);
    expect(body.get("target_lang")).toBe("DE");
    expect(body.has("source_lang")).toBe(false);
  });

  it("custom endpoint: URL normalized, model + bounded max_tokens, response trimmed", async () => {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "http://localhost:11434/v1/",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
    });
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "  Bonjour  " } }] }),
    );

    const t = createTranslator("fr-FR");
    expect(await t("hello", "fr-FR")).toBe("Bonjour");
    const call = h.fetchCalls[0];
    expect(call.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(call.headers.Authorization).toBe("Bearer ck-1");
    const body = JSON.parse(call.body);
    expect(body.model).toBe("llama3");
    expect(body.max_tokens).toBe(4096); // reasoning floor > min(len*2, 8192)
    expect(body.temperature).toBe(0.3);
    expect(body.messages[0].role).toBe("system");
    // formula-preserving prompt (the ex-"ai" engine's contract, now on custom)
    expect(body.messages[0].content).toContain("from auto-detect to French");
    expect(body.messages[0].content).toContain("$...$");
    expect(body.messages[1]).toEqual({ role: "user", content: "hello" });
    // 与 AI 引擎同一档超时：自定义端点面向本地网关，无 signal 会挂到操作系统超时。
    expect(call.signal).toBeDefined();
  });

  it("custom endpoint already ending in /chat/completions is not double-suffixed", async () => {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1/chat/completions",
    });
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "x" } }] }),
    );

    const t = createTranslator("en-US");
    await t("hi", "en-US");
    expect(h.fetchCalls[0].url).toBe("https://gw.example/v1/chat/completions");
  });

  it("custom endpoint with a /v4 base keeps its version segment (GLM/Zhipu)", async () => {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://open.bigmodel.cn/api/paas/v4",
    });
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "你好" } }] }),
    );

    const t = createTranslator("zh-CN");
    await t("hello", "zh-CN");
    expect(h.fetchCalls[0].url).toBe(
      "https://open.bigmodel.cn/api/paas/v4/chat/completions",
    );
  });

  it("custom endpoint without a URL fails fast", async () => {
    setPrefs({ "translate.engineType": "custom" });
    const t = createTranslator("en-US");
    await expect(t("hi", "en-US")).rejects.toThrow(
      "translation-error-custom-url-missing",
    );
  });

  it("custom engine maps zh-CN to a language name in the prompt", async () => {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example",
    });
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "ok" } }] }),
    );

    const t = createTranslator("zh-CN", "en-US");
    await t("hello", "zh-CN", "en-US");
    const body = JSON.parse(h.fetchCalls[0].body);
    expect(body.messages[0].content).toContain(
      "from English to Simplified Chinese",
    );
  });

  it("zotero-pdf-translate: delegates via the plugin API and maps task status", async () => {
    setPrefs({ "translate.engineType": "zotero-pdf-translate" });

    // plugin missing → actionable configuration error
    const noPlugin = createTranslator("zh-CN");
    await expect(noPlugin("hi", "zh-CN")).rejects.toThrow(
      "translation-error-pdf-translate-missing",
    );

    Z.PDFTranslate = {
      api: {
        translate: async (raw: string, opts: any) => {
          if (raw === "bad") return { status: "failed", result: "engine boom" };
          return { status: "success", result: `译:${raw}`, opts };
        },
      },
    };
    const t = createTranslator("zh-CN");
    expect(await t("hi", "zh-CN", "en-US")).toBe("译:hi");
    await expect(t("bad", "zh-CN")).rejects.toThrow("engine boom");
  });

  it("google failure fails: no silent second provider, one request only", async () => {
    // 用户选的是 Google。端点不可达时必须看到 Google 自己的错误，而不是
    // 一段来路不明的译文。Bing 网页路由故意不注册：真被调用只会 404，
    // 本测试随之失败——这就是「不得兜底」的断言。
    setPrefs({ "translate.engineType": "google" });
    route("translate_a/single", () =>
      jsonResponse({ message: "blocked" }, false, 500, "Internal Server Error"),
    );

    const t = createTranslator("zh-CN");
    await expect(t("hello", "zh-CN")).rejects.toThrow("HTTP 500");
    expect(h.fetchCalls).toHaveLength(1);
    expect(h.fetchCalls[0].url).toContain("translate_a/single");
  });

  it("google failure is not sticky: every paragraph asks Google again", async () => {
    // 反向护栏：没有会话级「Google 不可达」标记，故障期间每一段都如实付一次
    // 超时并拿到错误。用户要免等待就自己换引擎（设置面板的网络区域，或直接
    // 选 Bing 网页端），插件不替他换。
    setPrefs({ "translate.engineType": "google" });
    route("translate_a/single", () =>
      jsonResponse({ message: "blocked" }, false, 500, "Internal Server Error"),
    );

    const t = createTranslator("zh-CN");
    await expect(t("hello", "zh-CN")).rejects.toThrow("HTTP 500");
    await expect(t("world", "zh-CN")).rejects.toThrow("HTTP 500");
    expect(
      h.fetchCalls.filter((c) => c.url.includes("translate_a/single")),
    ).toHaveLength(2);
  });

  it("a successful google round keeps hitting google on every paragraph", async () => {
    setPrefs({ "translate.engineType": "google" });
    route("translate_a/single", () =>
      jsonResponse([[["你好", "hello", null, null, 1]], null, "en"]),
    );

    const t = createTranslator("zh-CN");
    expect(await t("hello", "zh-CN")).toBe("你好");
    expect(await t("world", "zh-CN")).toBe("你好");
    expect(h.fetchCalls.filter((c) => c.url.includes("translate_a/single"))).toHaveLength(2);
  });

  it("switching engines has no fallback state to clear", async () => {
    // 旧的粘性降级标记随兜底链路一起移除：切走再切回 Google，端点每次都被
    // 重新探测，不存在「被一次旧故障钉死在别的引擎上」的状态。
    setPrefs({ "translate.engineType": "google" });
    route("translate_a/single", () =>
      jsonResponse({ message: "blocked" }, false, 500, "Internal Server Error"),
    );

    const t = createTranslator("zh-CN");
    await expect(t("hello", "zh-CN")).rejects.toThrow("HTTP 500");

    setPrefs({ "translate.engineType": "bing-web" });
    createTranslator("zh-CN");

    setPrefs({ "translate.engineType": "google" });
    const t2 = createTranslator("zh-CN");
    const before = h.fetchCalls.filter((c) => c.url.includes("translate_a/single")).length;
    await expect(t2("world", "zh-CN")).rejects.toThrow("HTTP 500");
    const after = h.fetchCalls.filter((c) => c.url.includes("translate_a/single")).length;
    expect(after).toBe(before + 1); // google 端点被重新探测
  });

  it("bing web rejection (statusCode 400) refreshes the session and retries once", async () => {
    resetBingWebSession();
    setPrefs({ "translate.engineType": "bing-web" });
    let tokenPageHits = 0;
    route("www.bing.com/translator", () => {
      tokenPageHits++;
      const html =
        '<html><script>var _G={IG:"CE47A2D005A84FF09AA51E7D3B6C25F1"};' +
        'var params_AbusePreventionHelper = [1690000000000,"abuseToken123",3600000];</script>' +
        '<div id="rich_tta" data-iid="translator.5023"></div></html>';
      return {
        ok: true,
        status: 200,
        statusText: "OK",
        url: "https://cn.bing.com/translator",
        text: async () => html,
      } as any;
    });
    let translateHits = 0;
    route("ttranslatev3", () => {
      translateHits++;
      // First call (fresh session, SFX=0) rejects with the live-page rejection
      // body; the retried call — after the session refresh — succeeds.
      if (translateHits === 1) {
        return jsonResponse({ statusCode: 400, errorMessage: "" });
      }
      return jsonResponse([
        [{ translations: [{ text: "你好", to: "zh-Hans" }] }],
      ]);
    });

    const t = createTranslator("zh-CN");
    expect(await t("hello", "zh-CN")).toBe("你好");
    // Rejected → session dropped → token page refetched → retry succeeds.
    expect(tokenPageHits).toBe(2);
    expect(translateHits).toBe(2);
    // A fresh session restarts its SFX counter at 0 (matches the live page,
    // where the counter is per page load).
    const lastUrl = new URL(h.fetchCalls[h.fetchCalls.length - 1].url);
    expect(lastUrl.searchParams.get("SFX")).toBe("0");
  });

  it("unreachable google surfaces google's own error, not a substitute", async () => {
    // 端点不可达 + 限流两种形态都只呈现 Google 自己的错误。Bing 路由故意
    // 不注册：被调用只会 404，测试随之失败。
    setPrefs({ "translate.engineType": "google" });
    route("translate_a/single", () =>
      jsonResponse({}, false, 429, "Too Many Requests"),
    );

    const t = createTranslator("zh-CN");
    await expect(t("hello", "zh-CN")).rejects.toThrow("HTTP 429");
    expect(h.fetchCalls).toHaveLength(1);
  });

  it("HTTP failures surface with status + body", async () => {
    setPrefs({ "translate.engineType": "google" });
    route("translate_a/single", () =>
      jsonResponse(
        { message: "quota exceeded" },
        false,
        429,
        "Too Many Requests",
      ),
    );

    const t = createTranslator("zh-CN");
    await expect(t("hello", "zh-CN")).rejects.toThrow("HTTP 429");
  });
});

describe("custom engine (OpenAI-compatible)", () => {
  function customPrefs(overrides: Record<string, unknown> = {}) {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
      ...overrides,
    });
  }

  it("supportsBatching is true only for the custom engine", () => {
    customPrefs();
    expect(supportsBatching()).toBe(true);
    setPrefs({ "translate.engineType": "google" });
    expect(supportsBatching()).toBe(false);
  });

  it("createAIBatchTranslator exposes the token budgets and the batch JSON contract", async () => {
    customPrefs();
    route("chat/completions", () =>
      jsonResponse({
        choices: [{ message: { content: '{"translations":["a","b"]}' } }],
      }),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    // INPUT: min(128000 − 600 − 16384, batchMaxTokens 8192) = 8192 tokens × 2.5
    // chars/token. OUTPUT: 16384 × 0.85 × 2.5 (before any usage calibration).
    expect(handle.inputBudgetChars).toBe(20480);
    expect(handle.outputBudgetChars).toBe(34815);

    const result = await handle.translate(["x", "y"]);
    expect(result).toEqual({ translations: ["a", "b"], failedIndices: [] });

    const body = JSON.parse(h.fetchCalls[0].body);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.model).toBe("llama3");
    expect(body.temperature).toBe(0.1);
    // batch prompt: segments in, translations out, formula/token preservation
    expect(body.messages[0].content).toContain('{"segments"');
    expect(body.messages[0].content).toContain("Simplified Chinese");
    expect(body.messages[1]).toEqual({
      role: "user",
      content: '{"segments":["x","y"]}',
    });
  });

  it("batch: empty translations fall back to the originals and are flagged", async () => {
    customPrefs();
    route("chat/completions", () =>
      jsonResponse({
        choices: [{ message: { content: '{"translations":["","ok"]}' } }],
      }),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["keep", "second"]);
    expect(result).toEqual({
      translations: ["keep", "ok"],
      failedIndices: [0],
    });
  });

  it("batch: degrades to manual JSON parsing when structured output is unusable", async () => {
    customPrefs();
    let call = 0;
    route("chat/completions", () => {
      call++;
      // chatJson retries once (attempt 2 also garbage), then level 2's plain
      // chat succeeds with the same envelope.
      if (call <= 2) return jsonResponse({ choices: [{ message: { content: "not json at all" } }] });
      return jsonResponse({
        choices: [
          { message: { content: '```json\n{"translations":["p","q"]}\n```' } },
        ],
      });
    });

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["x", "y"]);
    expect(result).toEqual({ translations: ["p", "q"], failedIndices: [] });
    expect(h.fetchCalls).toHaveLength(3);
    // Level 1 asks for structured output; level 2 does not.
    expect(JSON.parse(h.fetchCalls[0].body).response_format).toEqual({
      type: "json_object",
    });
    expect(JSON.parse(h.fetchCalls[2].body).response_format).toBeUndefined();
  });

  it("batch: 兜底拿到 JSON 信封时解包，不把整串 JSON 当译文", async () => {
    customPrefs();
    // 端点对批量请求一律 500（逼走逐段兜底），对逐段请求回 JSON 信封——
    // 配了 response_format: json_object 的网关正是这个行为：无视提示词里
    // 「只输出译文」的要求，仍旧包信封。
    route("chat/completions", (call) => {
      const body = JSON.parse(call.body);
      const user = body.messages[body.messages.length - 1]?.content ?? "";
      if (String(user).includes("segments")) {
        return jsonResponse({ error: "boom" }, false, 500, "Internal Server Error");
      }
      return jsonResponse({
        choices: [
          { message: { content: '{"translations":["注意力资源的重组发生在训练后期"]}' } },
        ],
      });
    });

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["The reorganization of attentional resources"]);
    expect(result.translations).toEqual(["注意力资源的重组发生在训练后期"]);
    expect(result.failedIndices).toEqual([]);
  });

  it("batch: 兜底拿到多元素 JSON 信封时判失败，不把整串 JSON 当译文渲染", async () => {
    customPrefs();
    // 批量请求一律 500 逼走逐段兜底；兜底回一个多元素信封——单段输入解不出
    // 唯一译文。整串 JSON 当译文渲染是假成功，应保留原文并标记该段失败。
    route("chat/completions", (call) => {
      const body = JSON.parse(call.body);
      const user = body.messages[body.messages.length - 1]?.content ?? "";
      if (String(user).includes("segments")) {
        return jsonResponse({ error: "boom" }, false, 500, "Internal Server Error");
      }
      return jsonResponse({
        choices: [{ message: { content: '{"translations":["译文一","译文二"]}' } }],
      });
    });

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["The reorganization of attentional resources"]);
    expect(result.translations).toEqual(["The reorganization of attentional resources"]);
    expect(result.failedIndices).toEqual([0]);
  });

  it("batch: 兜底拿到普通文本时原样使用（信封解包不误伤正常译文）", async () => {
    customPrefs();
    route("chat/completions", (call) => {
      const body = JSON.parse(call.body);
      const user = body.messages[body.messages.length - 1]?.content ?? "";
      if (String(user).includes("segments")) {
        return jsonResponse({ error: "boom" }, false, 500, "Internal Server Error");
      }
      return jsonResponse({ choices: [{ message: { content: "注意力资源的重组" } }] });
    });

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["The reorganization"]);
    expect(result.translations).toEqual(["注意力资源的重组"]);
    expect(result.failedIndices).toEqual([]);
  });

  it("batch: falls back to per-paragraph, then originals, when the endpoint is down", async () => {
    customPrefs();
    route("chat/completions", () =>
      jsonResponse({ error: "boom" }, false, 500, "Internal Server Error"),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["x", "y"]);
    expect(result.translations).toEqual(["x", "y"]);
    expect(result.failedIndices).toEqual([0, 1]);
    // 兜底首段失败的原因上浮（非限流：两段都真实发过请求）。
    expect(result.error).toContain("HTTP 500");
    // 2 (chatJson with its built-in retry) + 3 (manual retries) + 2 (per-paragraph)
    expect(h.fetchCalls).toHaveLength(7);
    // Per-paragraph level uses the single-paragraph formula prompt.
    const last = JSON.parse(h.fetchCalls[h.fetchCalls.length - 1].body);
    expect(last.messages[0].content).toContain("$...$");
    expect(last.messages[1]).toEqual({ role: "user", content: "y" });
  });

  it("batch: an aborted signal cancels before any call", async () => {
    customPrefs();
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: '{"translations":[]}' } }] }),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    await expect(
      handle.translate(["x"], AbortSignal.abort()),
    ).rejects.toThrow("translation_cancelled");
    expect(h.fetchCalls).toHaveLength(0);
  });

  it("createAIBatchTranslator throws when the custom engine has no URL", async () => {
    setPrefs({ "translate.engineType": "custom" });
    await expect(createAIBatchTranslator("zh-CN")).rejects.toThrow(
      "translation-error-custom-url-missing",
    );
  });

  it("batch: a persistent count mismatch retries 3 times before degrading to per-paragraph", async () => {
    customPrefs();
    route("chat/completions", (call) => {
      const body = JSON.parse(call.body);
      const isBatch = String(body.messages?.[1]?.content || "").startsWith(
        '{"segments"',
      );
      if (isBatch) {
        // Valid JSON, wrong count — non-compliant, never usable.
        return jsonResponse({
          choices: [{ message: { content: '{"translations":["only-one"]}' } }],
        });
      }
      // Per-paragraph fallback calls return empty → original preserved.
      return jsonResponse({ choices: [{ message: { content: "" } }] });
    });

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["x", "y"]);
    expect(result.translations).toEqual(["x", "y"]);
    expect(result.failedIndices).toEqual([0, 1]);
    // 兜底首段失败的原因（空结果）优先于批级原因（计数不符）上浮——
    // 前者才是这段文字失败的直接原因。
    expect(result.error).toBe("translation-error-custom-empty");
    // 1 structured attempt + 3 manual retries + 2 per-paragraph paragraphs,
    // each of which retries once at the escalated budget on its empty answer
    // (4 + 2×2 = 8).
    expect(h.fetchCalls).toHaveLength(8);
    // Attempt 1 asks for structured output; the three retries do not.
    expect(JSON.parse(h.fetchCalls[0].body).response_format).toEqual({
      type: "json_object",
    });
    expect(JSON.parse(h.fetchCalls[1].body).response_format).toBeUndefined();
    expect(JSON.parse(h.fetchCalls[3].body).response_format).toBeUndefined();
  });

  it("translate.batchMaxTokens caps the merged batch input budget", async () => {
    customPrefs({ "translate.batchMaxTokens": 2000 });
    route("chat/completions", () =>
      jsonResponse({
        choices: [{ message: { content: '{"translations":["a"]}' } }],
      }),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    expect(handle.inputBudgetChars).toBe(5000); // 2000 tokens × 2.5 chars/token
  });
});

describe("ai engine (OpenAI-compatible + prompt template)", () => {
  function aiPrefs(overrides: Record<string, unknown> = {}) {
    setPrefs({
      "translate.engineType": "ai",
      "translate.ai.apiUrl": "https://gw.example/v1",
      "translate.ai.apiKey": "ak-1",
      "translate.ai.model": "qwen-max",
      ...overrides,
    });
  }

  function aiRoute(content = "译文") {
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content } }] }),
    );
  }

  it("getEngineConfig exposes the ai engine settings", () => {
    aiPrefs({ "translate.ai.prompt": "custom template" });
    const cfg = getEngineConfig();
    expect(cfg).toMatchObject({
      engineType: "ai",
      aiApiUrl: "https://gw.example/v1",
      aiApiKey: "ak-1",
      aiModel: "qwen-max",
      aiPrompt: "custom template",
    });
  });

  it("default template: one user message with the text and both language names substituted", async () => {
    aiPrefs();
    aiRoute();
    const t = createTranslator("zh-CN", "en-US");
    expect(await t("hello", "zh-CN", "en-US")).toBe("译文");
    const body = JSON.parse(h.fetchCalls[0].body);
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].role).toBe("user");
    const prompt = body.messages[0].content as string;
    expect(prompt).toContain("from English to Simplified Chinese");
    expect(prompt).toContain("hello");
    // The built-in template keeps the {vn} formula contract.
    expect(prompt).toContain("$...$");
    // And the raw placeholders never reach the model.
    expect(prompt).not.toContain("{{text}}");
    expect(prompt).not.toContain("{{sourceLang}}");
    expect(prompt).not.toContain("{{targetLang}}");
  });

  it("unknown source language is sent as the auto-detect sentinel", async () => {
    aiPrefs();
    aiRoute();
    const t = createTranslator("zh-CN");
    await t("hello", "zh-CN");
    const prompt = JSON.parse(h.fetchCalls[0].body).messages[0].content;
    expect(prompt).toContain("from auto-detect to Simplified Chinese");
  });

  it("user template: the stored prompt is used verbatim around the substitutions", async () => {
    aiPrefs({
      "translate.ai.prompt":
        "TASK: {{sourceLang}} -> {{targetLang}} | {{text}} | reply terse",
    });
    aiRoute();
    const t = createTranslator("ja-JP", "fr-FR");
    await t("bonjour", "ja-JP", "fr-FR");
    expect(JSON.parse(h.fetchCalls[0].body).messages[0].content).toBe(
      "TASK: French -> Japanese | bonjour | reply terse",
    );
  });

  it("wire contract: URL normalized, model, bounded max_tokens, temperature, timeout", async () => {
    aiPrefs({ "translate.ai.apiUrl": "http://localhost:11434/v1/" });
    aiRoute();
    const t = createTranslator("zh-CN");
    await t("hello", "zh-CN");
    const call = h.fetchCalls[0];
    expect(call.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(call.headers.Authorization).toBe("Bearer ak-1");
    const body = JSON.parse(call.body);
    expect(body.model).toBe("qwen-max");
    expect(body.max_tokens).toBe(4096); // reasoning floor > min(len*2, 8192)
    expect(body.temperature).toBe(0.3);
    expect(call.signal).toBeDefined();
  });

  it("a long selection caps the output budget at 8192 above the reasoning floor", async () => {
    aiPrefs();
    aiRoute();
    const t = createTranslator("zh-CN");
    await t("word ".repeat(1000).trim(), "zh-CN"); // 5000 chars
    const body = JSON.parse(h.fetchCalls[0].body);
    expect(body.max_tokens).toBe(8192); // max(4096, min(len*2, 8192))
  });

  it("no key configured: no Authorization header is sent", async () => {
    aiPrefs({ "translate.ai.apiKey": "" });
    aiRoute();
    const t = createTranslator("zh-CN");
    await t("hello", "zh-CN");
    expect(h.fetchCalls[0].headers.Authorization).toBeUndefined();
  });

  it("empty completion is reported with the ai engine's own message", async () => {
    aiPrefs();
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "" } }] }),
    );
    const t = createTranslator("zh-CN");
    await expect(t("hello", "zh-CN")).rejects.toThrow(
      "translation-error-ai-empty",
    );
  });

  it("an empty completion from a reasoning-exhausted budget retries once at the escalated budget", async () => {
    aiPrefs();
    route("chat/completions", (call) => {
      const body = JSON.parse(call.body);
      if ((body.max_tokens ?? 0) < 32768) {
        // Simulate a reasoning-style model that consumed the whole budget on
        // hidden thinking and returned no visible content.
        return jsonResponse({ choices: [{ message: { content: "" } }] });
      }
      return jsonResponse({ choices: [{ message: { content: "最终译文" } }] });
    });
    const t = createTranslator("zh-CN");
    expect(await t("hello", "zh-CN")).toBe("最终译文");
    expect(JSON.parse(h.fetchCalls[0].body).max_tokens).toBe(4096);
    expect(JSON.parse(h.fetchCalls[1].body).max_tokens).toBe(32768);
  });

  it("an invalid stored template fails before any request, with the exact reason", async () => {
    aiPrefs({ "translate.ai.prompt": "translate this: {{txt}}" });
    const t = createTranslator("zh-CN");
    await expect(t("hello", "zh-CN")).rejects.toThrow(
      "translation-error-ai-prompt-unknown-placeholder",
    );
    expect(h.fetchCalls).toHaveLength(0);
  });

  it("missing API URL fails fast with an actionable error", async () => {
    aiPrefs({ "translate.ai.apiUrl": "" });
    const t = createTranslator("zh-CN");
    await expect(t("hello", "zh-CN")).rejects.toThrow(
      "translation-error-ai-url-missing",
    );
    expect(h.fetchCalls).toHaveLength(0);
  });

  it("supportsBatching covers both model-backed engines, not the MT ones", () => {
    aiPrefs();
    expect(supportsBatching()).toBe(true);
    setPrefs({ "translate.engineType": "custom" });
    expect(supportsBatching()).toBe(true);
    setPrefs({ "translate.engineType": "google" });
    expect(supportsBatching()).toBe(false);
  });

  it("ai engine batches through its own endpoint with a template-derived prompt", async () => {
    aiPrefs();
    route("chat/completions", () =>
      jsonResponse({
        choices: [{ message: { content: '{"translations":["甲","乙"]}' } }],
      }),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["x", "y"]);
    expect(result).toEqual({ translations: ["甲", "乙"], failedIndices: [] });

    const call = h.fetchCalls[0];
    expect(call.url).toBe("https://gw.example/v1/chat/completions");
    expect(call.headers.Authorization).toBe("Bearer ak-1");
    const body = JSON.parse(call.body);
    expect(body.model).toBe("qwen-max");
    // The batch system prompt is derived from the user's template: the
    // template's rendered opening and the language substitution both show up.
    expect(body.messages[0].content).toContain(
      "Translate the following text from English to Simplified Chinese",
    );
    expect(body.messages[0].content).toContain('{"segments"');
    expect(body.messages[1]).toEqual({
      role: "user",
      content: '{"segments":["x","y"]}',
    });
  });

  it("ai engine batch fallback renders the user template per paragraph", async () => {
    aiPrefs();
    route("chat/completions", () =>
      jsonResponse({ error: "boom" }, false, 500, "Internal Server Error"),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["x"]);
    expect(result.translations).toEqual(["x"]);
    expect(result.failedIndices).toEqual([0]);
    // 失败原因随结果上浮：修复前原因在批量函数里被丢弃，双语进度行只能
    // 显示「未知错误」（真机复现 2026-11-02）。
    expect(result.error).toContain("HTTP 500");
    // Last call: the per-paragraph fallback carrying the rendered template.
    const last = JSON.parse(h.fetchCalls[h.fetchCalls.length - 1].body);
    expect(last.messages[0].role).toBe("user");
    expect(last.messages[0].content).toContain("x");
    expect(last.messages[0].content).toContain(
      "from English to Simplified Chinese",
    );
  });

  it("429 is retried once with backoff, then fails with the rate-limit message", async () => {
    aiPrefs();
    route("chat/completions", () =>
      jsonResponse({ error: "quota" }, false, 429, "Too Many Requests"),
    );
    const t = createTranslator("zh-CN");
    // 两次 429 后以限流专门文案终态（Node 环境无 Fluent，getString 回落键名），
    // 不再以原始 HTTP 429 冒充普通失败。
    await expect(t("hello", "zh-CN")).rejects.toThrow(
      "translation-error-rate-limited",
    );
    // 恰好两次请求：一次初试 + 一次退避重试。
    expect(h.fetchCalls).toHaveLength(2);
  });

  it("Retry-After beyond the wait ceiling fails with the wait-too-long message", async () => {
    aiPrefs();
    // 429 + Retry-After: 300（超过 120 秒上限）：不等待、不重试，以「等太久」
    // 专门文案终态。修复前这里上抛原始错误，划词面板会把
    // "HTTP 429: {响应体 JSON}" 整段显示给用户（真机复现 2026-11-02）。
    route("chat/completions", () => ({
      ...jsonResponse({ error: "slow down" }, false, 429, "Too Many Requests"),
      headers: { get: (k: string) => (k === "retry-after" ? "300" : null) },
    }));
    const t = createTranslator("zh-CN");
    await expect(t("hello", "zh-CN")).rejects.toThrow(
      "translation-error-rate-limited-wait-too-long",
    );
    // 恰好一次请求：等太久，直接终态，不退避重试。
    expect(h.fetchCalls).toHaveLength(1);
  });

  it("batch 429: the reason rides on the result and the fallback stops asking", async () => {
    aiPrefs();
    // Retry-After: 1：批间退避恰好 1 秒（响应头值是精确秒，无抖动），
    // 测试不必真等指数退避。
    route("chat/completions", () => ({
      ...jsonResponse({ error: "quota" }, false, 429, "Too Many Requests"),
      headers: { get: (k: string) => (k === "retry-after" ? "1" : null) },
    }));
    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["甲", "乙", "丙"]);
    expect(result.failedIndices).toEqual([0, 1, 2]);
    // 原因是限流专门文案而非原始 HTTP 报文——双语进度行直接显示它。
    expect(result.error).toBe("translation-error-rate-limited");
    // 4 次批量尝试——chatJson 自带一次内部重试（2 次）+ 3 次手动重试——
    // 加兜底首段 1 次：确认限流后剩余段落不再发送。修复前 3 段会连发 3 个
    // 请求（真机复现：7 段在 20 毫秒内全部打出，全部 429）。
    expect(h.fetchCalls).toHaveLength(6);
  });

  it("batch 429 with an over-long Retry-After records the wait-too-long reason", async () => {
    aiPrefs();
    route("chat/completions", () => ({
      ...jsonResponse({ error: "slow down" }, false, 429, "Too Many Requests"),
      headers: { get: (k: string) => (k === "retry-after" ? "300" : null) },
    }));
    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate(["甲", "乙"]);
    expect(result.failedIndices).toEqual([0, 1]);
    expect(result.error).toBe("translation-error-rate-limited-wait-too-long");
    // chatJson 自带一次内部重试（2 次）+ 兜底首段确认限流后停止（1 次）。
    expect(h.fetchCalls).toHaveLength(3);
  });

  it("cache: repeat translations of the same text hit the endpoint once", async () => {
    aiPrefs();
    aiRoute();
    const t = createTranslator("zh-CN");
    await t("same text", "zh-CN");
    await t("same text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(1);
  });

  it("cache: editing the prompt invalidates cached translations", async () => {
    aiPrefs();
    aiRoute();
    const t1 = createTranslator("zh-CN");
    await t1("text", "zh-CN");
    await t1("text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(1);

    aiPrefs({
      "translate.ai.prompt": "other template {{text}} {{sourceLang}} {{targetLang}}",
    });
    const t2 = createTranslator("zh-CN");
    await t2("text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(2);
  });

  it("cache: switching the model or endpoint invalidates cached translations", async () => {
    aiPrefs();
    aiRoute();
    const t1 = createTranslator("zh-CN");
    await t1("text", "zh-CN");
    aiPrefs({ "translate.ai.model": "other-model" });
    const t2 = createTranslator("zh-CN");
    await t2("text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(2);

    aiPrefs({ "translate.ai.apiUrl": "https://other.example/v1" });
    const t3 = createTranslator("zh-CN");
    await t3("text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(3);
  });

  it("engineCacheIdentity folds in the effective prompt template", () => {
    aiPrefs();
    const base = engineCacheIdentity();
    expect(base.startsWith("ai|")).toBe(true);
    // The default template is reachable as "" and as its literal text — both
    // must produce the same identity, or the persistent cache would miss.
    expect(engineCacheIdentity()).toBe(base);
    aiPrefs({ "translate.ai.prompt": DEFAULT_AI_PROMPT });
    expect(engineCacheIdentity()).toBe(base);
    // An invalid template is never sent (the engine refuses), and it resolves
    // to the default — so it must not look like a different configuration.
    aiPrefs({ "translate.ai.prompt": "broken {{txt}}" });
    expect(engineCacheIdentity()).toBe(base);
    aiPrefs({
      "translate.ai.prompt": "changed {{text}} {{sourceLang}} {{targetLang}}",
    });
    expect(engineCacheIdentity()).not.toBe(base);
  });
});

describe("translation cache", () => {
  function googleRoute() {
    route("translate_a/single", () =>
      jsonResponse([[["x", "y", null, null]], null, "en"]),
    );
  }

  it("repeat translations of the same text hit the engine once", async () => {
    setPrefs({ "translate.engineType": "google" });
    googleRoute();
    const t = createTranslator("zh-CN");
    await t("same text", "zh-CN");
    await t("same text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(1);
  });

  it("clearTranslationCache forces a refetch", async () => {
    setPrefs({ "translate.engineType": "google" });
    googleRoute();
    const t = createTranslator("zh-CN");
    await t("text", "zh-CN");
    clearTranslationCache();
    await t("text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(2);
  });

  it("texts over 5000 chars bypass the cache entirely", async () => {
    setPrefs({ "translate.engineType": "google" });
    googleRoute();
    const t = createTranslator("zh-CN");
    const long = "a".repeat(5001);
    await t(long, "zh-CN");
    await t(long, "zh-CN");
    expect(h.fetchCalls).toHaveLength(2);
  });

  it("changing the credential pref invalidates the cache key (L-23)", async () => {
    setPrefs({
      "translate.engineType": "google",
      "translate.google.apiKey": "key-AAAAAA",
    });
    route("language/translate/v2", () =>
      jsonResponse({ data: { translations: [{ translatedText: "x" }] } }),
    );

    const t1 = createTranslator("zh-CN");
    await t1("text", "zh-CN");
    await t1("text", "zh-CN"); // cached
    expect(h.fetchCalls).toHaveLength(1);

    setPrefs({
      "translate.engineType": "google",
      "translate.google.apiKey": "key-BBBBBB",
    });
    const t2 = createTranslator("zh-CN");
    await t2("text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(2); // new fingerprint → refetch
  });

  it("different language pairs cache separately", async () => {
    setPrefs({ "translate.engineType": "google" });
    googleRoute();
    const t = createTranslator("zh-CN");
    await t("text", "zh-CN");
    await t("text", "zh-TW");
    expect(h.fetchCalls).toHaveLength(2);
  });

  // 回归：会话缓存键曾不含术语表与自定义请求头。改术语表后持久缓存指纹变了
  // （正确未命中），会话缓存却仍命中，同一段返回的是改动前的译文——与 README
  // 「修改后相关翻译重新请求，不会读到旧结果」相反。
  it("editing the glossary invalidates the cached translation", async () => {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
      "translate.glossary": "transformer=变换器",
    });
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "译文" } }] }),
    );

    const t1 = createTranslator("zh-CN");
    expect(await t1("the transformer", "zh-CN")).toBe("译文");
    await t1("the transformer", "zh-CN"); // 同一配置：命中缓存
    expect(h.fetchCalls).toHaveLength(1);

    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
      "translate.glossary": "transformer=变压器",
    });
    const t2 = createTranslator("zh-CN");
    await t2("the transformer", "zh-CN");
    expect(h.fetchCalls).toHaveLength(2); // 新术语表 → 重新请求
    expect(JSON.parse(h.fetchCalls[1].body).messages[0].content).toContain(
      "transformer = 变压器",
    );
  });

  it("editing the custom headers invalidates the cached translation", async () => {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
    });
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "x" } }] }),
    );

    const t1 = createTranslator("zh-CN");
    await t1("hello", "zh-CN");
    await t1("hello", "zh-CN");
    expect(h.fetchCalls).toHaveLength(1);

    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
      "translate.custom.headers": "X-Tenant-Id: team-a",
    });
    const t2 = createTranslator("zh-CN");
    await t2("hello", "zh-CN");
    expect(h.fetchCalls).toHaveLength(2); // 换网关 → 重新请求
    expect(h.fetchCalls[1].headers["X-Tenant-Id"]).toBe("team-a");
  });

  it("a blank glossary or headers equals none: the cache key does not change", async () => {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
    });
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "x" } }] }),
    );

    const t1 = createTranslator("zh-CN");
    await t1("hello", "zh-CN");
    await t1("hello", "zh-CN");
    expect(h.fetchCalls).toHaveLength(1);

    // 空串与纯空白都表示「无术语表 / 无自定义头」：键不能变，否则一次毫无
    // 意义的重译（与 engineCacheIdentity 的同名契约一致）。
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
      "translate.glossary": "  \n ",
      "translate.custom.headers": "\n",
    });
    const t2 = createTranslator("zh-CN");
    await t2("hello", "zh-CN");
    expect(h.fetchCalls).toHaveLength(1); // 仍是同一配置 → 命中
  });

  it("bing region is part of the session cache key", async () => {
    setPrefs({
      "translate.engineType": "bing",
      "translate.bing.apiKey": "bk-1",
      "translate.bing.region": "eastasia",
    });
    route("cognitive.microsofttranslator", () =>
      jsonResponse([{ translations: [{ text: "Hola" }] }]),
    );

    const t1 = createTranslator("es-ES");
    await t1("hello", "es-ES");
    await t1("hello", "es-ES");
    expect(h.fetchCalls).toHaveLength(1);

    setPrefs({
      "translate.engineType": "bing",
      "translate.bing.apiKey": "bk-1",
      "translate.bing.region": "chinanorth",
    });
    const t2 = createTranslator("es-ES");
    await t2("hello", "es-ES");
    expect(h.fetchCalls).toHaveLength(2); // 换订阅区域 → 重新请求
    expect(h.fetchCalls[1].headers["Ocp-Apim-Subscription-Region"]).toBe(
      "chinanorth",
    );
  });
});

describe("translate.output.maxTokens — 输出预算", () => {
  function budgetCustomPrefs(overrides: Record<string, unknown> = {}) {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
      ...overrides,
    });
  }

  function chatRoute(content = "ok") {
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content } }] }),
    );
  }

  it("无预算时维持现状：单段按长度推导（4096 下限），空回后升级重试到 32768", async () => {
    budgetCustomPrefs();
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "" } }] }),
    );

    const t = createTranslator("fr-FR");
    await expect(t("hello", "fr-FR")).rejects.toThrow();
    expect(h.fetchCalls).toHaveLength(2); // 原预算 4096 + 升级重试 32768
    expect(JSON.parse(h.fetchCalls[0].body).max_tokens).toBe(4096);
    expect(JSON.parse(h.fetchCalls[1].body).max_tokens).toBe(32768);
  });

  it("显式预算整体替换单段推导值", async () => {
    budgetCustomPrefs({ "translate.output.maxTokens": 1234 });
    chatRoute();

    const t = createTranslator("fr-FR");
    await t("hello", "fr-FR");
    expect(JSON.parse(h.fetchCalls[0].body).max_tokens).toBe(1234);
  });

  it("显式预算约束空回升级重试：不再越过预算，直接报空结果", async () => {
    budgetCustomPrefs({ "translate.output.maxTokens": 8192 });
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "" } }] }),
    );

    const t = createTranslator("fr-FR");
    await expect(t("hello", "fr-FR")).rejects.toThrow();
    expect(h.fetchCalls).toHaveLength(1); // 无升级重试
    expect(JSON.parse(h.fetchCalls[0].body).max_tokens).toBe(8192);
  });

  it("批量路径：预算替换输出上限，并反映到输出预算字符数", async () => {
    budgetCustomPrefs({ "translate.output.maxTokens": 1234 });
    route("chat/completions", () =>
      jsonResponse({
        choices: [{ message: { content: '{"translations":["a","b"]}' } }],
      }),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    // outputBudgetTokens = floor(1234 × 0.85) = 1048；×2.5 chars/token = 2620
    expect(handle.outputBudgetChars).toBe(2620);
    await handle.translate(["x", "y"]);
    expect(JSON.parse(h.fetchCalls[0].body).max_tokens).toBe(1234);
  });
});

describe("translate.glossary — 术语表注入", () => {
  function glossaryPrefs(overrides: Record<string, unknown> = {}) {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
      ...overrides,
    });
  }

  function chatRoute(content = "译文") {
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content } }] }),
    );
  }

  it("custom 引擎：术语表接在系统提示之后，且只注入本段出现的术语", async () => {
    glossaryPrefs({
      "translate.glossary": "transformer=变换器\nembedding=嵌入\nbroken line",
    });
    chatRoute();

    const t = createTranslator("fr-FR");
    await t("the transformer is broken", "fr-FR");
    const system = JSON.parse(h.fetchCalls[0].body).messages[0].content;
    expect(system).toContain("- transformer = 变换器");
    expect(system).not.toContain("- embedding = 嵌入");
    expect(system).toContain("from auto-detect to French");
    expect(system).not.toContain("broken line");
  });

  it("ai 引擎：术语表作为独立的 system 消息，用户模板保持在 user 消息", async () => {
    setPrefs({
      "translate.engineType": "ai",
      "translate.ai.apiUrl": "https://gw.example/v1",
      "translate.ai.apiKey": "ak-1",
      "translate.ai.model": "qwen-max",
      "translate.glossary": "embedding=嵌入",
    });
    chatRoute();

    const t = createTranslator("zh-CN");
    await t("the embedding layer", "zh-CN");
    const messages = JSON.parse(h.fetchCalls[0].body).messages;
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("- embedding = 嵌入");
    expect(messages[1].role).toBe("user");
    expect(messages[1].content).toContain("the embedding layer");
  });

  it("无术语表时 ai 引擎不发多余的系统消息", async () => {
    setPrefs({
      "translate.engineType": "ai",
      "translate.ai.apiUrl": "https://gw.example/v1",
      "translate.ai.model": "qwen-max",
      "translate.glossary": "",
    });
    chatRoute();

    const t = createTranslator("zh-CN");
    await t("hello", "zh-CN");
    const messages = JSON.parse(h.fetchCalls[0].body).messages;
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe("user");
  });

  it("批量翻译器的系统提示同样带术语表（模板派生与固定文案两路）", async () => {
    glossaryPrefs({
      "translate.engineType": "ai",
      "translate.ai.apiUrl": "https://gw.example/v1",
      "translate.ai.apiKey": "ak-1",
      "translate.ai.model": "qwen-max",
      "translate.glossary": "LLM=大模型\nembedding=嵌入",
    });
    route("chat/completions", () =>
      jsonResponse({
        choices: [{ message: { content: '{"translations":["a","b"]}' } }],
      }),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    await handle.translate(["the LLM is large", "y"]);
    const system = JSON.parse(h.fetchCalls[0].body).messages[0].content;
    expect(system).toContain("- LLM = 大模型");
    expect(system).not.toContain("- embedding = 嵌入");
    expect(system).toContain('"segments"'); // 模板派生的批量信封仍在
  });

  it("ai 引擎：两次请求各注入各段出现的术语", async () => {
    setPrefs({
      "translate.engineType": "ai",
      "translate.ai.apiUrl": "https://gw.example/v1",
      "translate.ai.apiKey": "ak-1",
      "translate.ai.model": "qwen-max",
      "translate.glossary": "transformer=变换器\nembedding=嵌入",
    });
    chatRoute();

    const t = createTranslator("zh-CN");
    await t("the transformer is broken", "zh-CN");
    let messages = JSON.parse(h.fetchCalls[0].body).messages;
    expect(messages[0].content).toContain("- transformer = 变换器");
    expect(messages[0].content).not.toContain("- embedding = 嵌入");

    await t("the embedding layer", "zh-CN");
    messages = JSON.parse(h.fetchCalls[1].body).messages;
    expect(messages[0].content).toContain("- embedding = 嵌入");
    expect(messages[0].content).not.toContain("- transformer = 变换器");
  });

  it("AI 批量兜底按段携带术语表（修复前整个丢掉）", async () => {
    glossaryPrefs({
      "translate.engineType": "ai",
      "translate.ai.apiUrl": "https://gw.example/v1",
      "translate.ai.apiKey": "ak-1",
      "translate.ai.model": "qwen-max",
      "translate.glossary": "transformer=变换器",
    });
    route("chat/completions", () =>
      jsonResponse({ error: "boom" }, false, 500, "Internal Server Error"),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    const result = await handle.translate([
      "the transformer is broken",
      "plain text",
    ]);
    expect(result.failedIndices).toEqual([0, 1]);
    // 兜底调用 = 请求体不带批量信封的那些（批量尝试含 chatJson 自带的
    // 一次内部重试，具体条数不钉）。
    const fallbackCalls = h.fetchCalls
      .map((c) => JSON.parse(c.body))
      .filter((b) =>
        !String(b.messages?.[1]?.content || "").startsWith('{"segments"'),
      );
    expect(fallbackCalls).toHaveLength(2);
    // 兜底第 1 段含术语：system 消息带上过滤后的术语表，形态与单段路径一致。
    const first = fallbackCalls[0].messages;
    expect(first[0].role).toBe("system");
    expect(first[0].content).toContain("- transformer = 变换器");
    expect(first[1].role).toBe("user");
    expect(first[1].content).toContain("the transformer is broken");
    // 兜底第 2 段不含术语：不发多余的 system 消息。
    const second = fallbackCalls[1].messages;
    expect(second).toHaveLength(1);
    expect(second[0].role).toBe("user");
  });

  it("custom 批量兜底按段过滤术语表，公式保护提示仍在", async () => {
    glossaryPrefs({ "translate.glossary": "transformer=变换器\nembedding=嵌入" });
    route("chat/completions", () =>
      jsonResponse({ error: "boom" }, false, 500, "Internal Server Error"),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    await handle.translate(["the transformer is broken", "plain text"]);
    const fallbackCalls = h.fetchCalls
      .map((c) => JSON.parse(c.body))
      .filter((b) =>
        !String(b.messages?.[1]?.content || "").startsWith('{"segments"'),
      );
    expect(fallbackCalls).toHaveLength(2);
    const first = fallbackCalls[0].messages;
    expect(first[0].role).toBe("system");
    expect(first[0].content).toContain("- transformer = 变换器");
    expect(first[0].content).not.toContain("- embedding = 嵌入");
    expect(first[0].content).toContain("CRITICAL"); // 公式保护提示还在
    const second = fallbackCalls[1].messages;
    expect(second[0].role).toBe("system");
    expect(second[0].content).not.toContain("transformer = 变换器");
  });

  it("改动术语表使翻译缓存失效；空白等同未配置", () => {
    glossaryPrefs();
    const base = engineCacheIdentity();

    glossaryPrefs({ "translate.glossary": "" });
    expect(engineCacheIdentity()).toBe(base);
    glossaryPrefs({ "translate.glossary": "  \n " });
    expect(engineCacheIdentity()).toBe(base);

    glossaryPrefs({ "translate.glossary": "LLM=大模型" });
    const withGlossary = engineCacheIdentity();
    expect(withGlossary).not.toBe(base);
    glossaryPrefs({ "translate.glossary": "LLM=语言模型" });
    expect(engineCacheIdentity()).not.toBe(withGlossary);
  });
});

describe("translate.*.headers — 自定义请求头", () => {
  function customChatPrefs(overrides: Record<string, unknown> = {}) {
    setPrefs({
      "translate.engineType": "custom",
      "translate.custom.apiUrl": "https://gw.example/v1",
      "translate.custom.apiKey": "ck-1",
      "translate.custom.model": "llama3",
      ...overrides,
    });
  }

  function chatRoute() {
    route("chat/completions", () =>
      jsonResponse({ choices: [{ message: { content: "ok" } }] }),
    );
  }

  it("custom 引擎：合法行原样上线，非法行丢弃，内置头保留", async () => {
    customChatPrefs({
      "translate.custom.headers": "X-Tenant-Id: my-team\r\nbroken line",
    });
    chatRoute();

    const t = createTranslator("fr-FR");
    await t("hello", "fr-FR");
    expect(h.fetchCalls[0].headers["X-Tenant-Id"]).toBe("my-team");
    expect(h.fetchCalls[0].headers.Authorization).toBe("Bearer ck-1");
    expect(JSON.stringify(h.fetchCalls[0].headers)).not.toContain("broken line");
  });

  it("ai 引擎：translate.ai.headers 同样上线", async () => {
    setPrefs({
      "translate.engineType": "ai",
      "translate.ai.apiUrl": "https://gw.example/v1",
      "translate.ai.apiKey": "ak-1",
      "translate.ai.model": "qwen-max",
      "translate.ai.headers": "X-Org: 42",
    });
    chatRoute();

    const t = createTranslator("zh-CN");
    await t("hello", "zh-CN");
    expect(h.fetchCalls[0].headers["X-Org"]).toBe("42");
    expect(h.fetchCalls[0].headers.Authorization).toBe("Bearer ak-1");
  });

  it("批量翻译器同样携带自定义请求头", async () => {
    customChatPrefs({ "translate.custom.headers": "X-Tenant-Id: my-team" });
    route("chat/completions", () =>
      jsonResponse({
        choices: [{ message: { content: '{"translations":["a","b"]}' } }],
      }),
    );

    const handle = await createAIBatchTranslator("zh-CN", "en-US");
    await handle.translate(["x", "y"]);
    expect(h.fetchCalls[0].headers["X-Tenant-Id"]).toBe("my-team");
  });

  it("改动请求头使翻译缓存失效；空白行等同未配置", async () => {
    customChatPrefs();
    const base = engineCacheIdentity();
    expect(engineCacheIdentity()).toBe(base);

    // 空串与纯空白都表示「无自定义头」，不得让持久缓存整体失效。
    customChatPrefs({ "translate.custom.headers": "" });
    expect(engineCacheIdentity()).toBe(base);
    customChatPrefs({ "translate.custom.headers": "  \n " });
    expect(engineCacheIdentity()).toBe(base);

    customChatPrefs({ "translate.custom.headers": "X-Tenant-Id: my-team" });
    const withHeaders = engineCacheIdentity();
    expect(withHeaders).not.toBe(base);
    customChatPrefs({ "translate.custom.headers": "X-Tenant-Id: other" });
    expect(engineCacheIdentity()).not.toBe(withHeaders);
  });
});

describe("engineCacheIdentity — 机器翻译端点维度", () => {
  it("Azure 非默认订阅区域入指纹；global 与空值保持原样", () => {
    setPrefs({
      "translate.engineType": "bing",
      "translate.bing.apiKey": "bk-1",
    });
    const base = engineCacheIdentity();

    // 空串与 global 都表示「全球资源」：不得改变身份（否则升级即整体重译）。
    setPrefs({
      "translate.engineType": "bing",
      "translate.bing.apiKey": "bk-1",
      "translate.bing.region": "global",
    });
    expect(engineCacheIdentity()).toBe(base);
    setPrefs({
      "translate.engineType": "bing",
      "translate.bing.apiKey": "bk-1",
      "translate.bing.region": "",
    });
    expect(engineCacheIdentity()).toBe(base);

    // 另一个区域是另一个 Translator 端点，可能跑不同版本的模型。
    setPrefs({
      "translate.engineType": "bing",
      "translate.bing.apiKey": "bk-1",
      "translate.bing.region": "chinanorth",
    });
    expect(engineCacheIdentity()).not.toBe(base);
  });

  it("机器翻译凭据不入指纹，端点档位差异入指纹", () => {
    setPrefs({
      "translate.engineType": "deepl",
      "translate.deepl.apiKey": "dk-1",
    });
    const base = engineCacheIdentity();

    // 换账号不改变译文，折叠它只会迫使整库重译。
    setPrefs({
      "translate.engineType": "deepl",
      "translate.deepl.apiKey": "dk-2",
    });
    expect(engineCacheIdentity()).toBe(base);

    // 免费/Pro 是不同端点，必须区分。
    setPrefs({
      "translate.engineType": "deepl",
      "translate.deepl.apiKey": "dk-2",
      "translate.deepl.useFree": "true",
    });
    expect(engineCacheIdentity()).not.toBe(base);
  });
});

describe("youdao / youdao-web — 有道翻译", () => {
  function youdaoPrefs(overrides: Record<string, unknown> = {}) {
    setPrefs({
      "translate.engineType": "youdao",
      "translate.youdao.appKey": "app-1",
      "translate.youdao.appSecret": "secret-1",
      "translate.youdao.domain": "general",
      ...overrides,
    });
  }

  function zhiyunRoute(translation: string[] = ["你好"], errorCode = "0") {
    route("openapi.youdao.com", (call) => {
      const q = new URL(call.url).searchParams;
      return jsonResponse({
        errorCode,
        translation,
        // 回显便于断言请求形状
        query: q.get("q"),
      });
    });
  }

  it("智云：签名参数逐项上线，signType=v3，sign 是 64 位小写 hex", async () => {
    youdaoPrefs();
    zhiyunRoute();

    const t = createTranslator("zh-CN", "en-US");
    expect(await t("hello world", "zh-CN", "en-US")).toBe("你好");
    const call = h.fetchCalls[0];
    const q = new URL(call.url).searchParams;
    expect(call.url.startsWith("https://openapi.youdao.com/api?")).toBe(true);
    expect(q.get("q")).toBe("hello+world");
    expect(q.get("appKey")).toBe("app-1");
    expect(q.get("from")).toBe("en"); // en-US → 主码
    expect(q.get("to")).toBe("zh-CHS"); // zh-CN → 简体中文
    expect(q.get("signType")).toBe("v3");
    expect(q.get("domain")).toBe("general");
    expect(q.get("sign")).toMatch(/^[0-9a-f]{64}$/);
    expect(q.get("salt")).toMatch(/^\d+$/);
    expect(q.get("curtime")).toMatch(/^\d+$/);
    // 空 vocabId 不发送
    expect(q.has("vocabId")).toBe(false);
    // 密钥绝不进 URL（只在签名里）
    expect(call.url).not.toContain("secret-1");
    // 超时signal：无 signal 的请求会挂到操作系统网络超时
    expect(call.signal).toBeDefined();
  });

  it("智云：术语库 ID 与领域按设置发送", async () => {
    youdaoPrefs({ "translate.youdao.vocabId": "vocab-9", "translate.youdao.domain": "medicine" });
    zhiyunRoute();

    const t = createTranslator("zh-CN", "en-US");
    await t("hi", "zh-CN", "en-US");
    const q = new URL(h.fetchCalls[0].url).searchParams;
    expect(q.get("vocabId")).toBe("vocab-9");
    expect(q.get("domain")).toBe("medicine");
  });

  it("智云：源语言缺省发 auto", async () => {
    youdaoPrefs();
    zhiyunRoute();

    const t = createTranslator("zh-CN");
    await t("hi", "zh-CN");
    expect(new URL(h.fetchCalls[0].url).searchParams.get("from")).toBe("auto");
  });

  it("智云：多段译文拼接（官方端点按空串连接）", async () => {
    youdaoPrefs();
    zhiyunRoute(["第一段", "第二段"]);

    const t = createTranslator("zh-CN", "en-US");
    expect(await t("a\n\nb", "zh-CN", "en-US")).toBe("第一段第二段");
  });

  it("智云：缺应用 ID 或密钥时不发请求，直接报配置错误", async () => {
    youdaoPrefs({ "translate.youdao.appSecret": "" });
    const t = createTranslator("zh-CN");
    await expect(t("hi", "zh-CN")).rejects.toThrow(
      "translation-error-youdao-not-configured",
    );
    expect(h.fetchCalls).toHaveLength(0);

    youdaoPrefs({ "translate.youdao.appKey": "" });
    const t2 = createTranslator("zh-CN");
    await expect(t2("hi", "zh-CN")).rejects.toThrow(
      "translation-error-youdao-not-configured",
    );
    expect(h.fetchCalls).toHaveLength(0);
  });

  it("智云：已知错误码转成可操作的文案", async () => {
    youdaoPrefs();
    zhiyunRoute([], "108");
    const t = createTranslator("zh-CN");
    await expect(t("hi", "zh-CN")).rejects.toThrow(
      "translation-error-youdao-code-108",
    );
  });

  it("智云：202（签名失败）同样给可操作文案", async () => {
    youdaoPrefs();
    zhiyunRoute([], "202");
    const t = createTranslator("zh-CN");
    await expect(t("hi", "zh-CN")).rejects.toThrow(
      "translation-error-youdao-code-202",
    );
  });

  it("智云：未知错误码带原始码透出", async () => {
    youdaoPrefs();
    zhiyunRoute([], "999");
    const t = createTranslator("zh-CN");
    await expect(t("hi", "zh-CN")).rejects.toThrow(
      /translation-error-youdao-code-other/,
    );
  });

  it("智云：空译文按失败处理", async () => {
    youdaoPrefs();
    zhiyunRoute([]);
    const t = createTranslator("zh-CN");
    await expect(t("hi", "zh-CN")).rejects.toThrow(
      "translation-error-youdao-empty",
    );
  });

  it("免密钥端点：表单三字段，无任何凭据，多段按换行拼接", async () => {
    setPrefs({ "translate.engineType": "youdao-web" });
    route("aidemo.youdao.com", () =>
      jsonResponse({ errorCode: "0", translation: ["你好", "世界"] }),
    );

    const t = createTranslator("zh-CN", "en-US");
    expect(await t("hello world", "zh-CN", "en-US")).toBe("你好\n世界");
    const call = h.fetchCalls[0];
    expect(call.method).toBe("POST");
    expect(call.url).toBe("https://aidemo.youdao.com/trans");
    const body = new URLSearchParams(call.body);
    expect(body.get("from")).toBe("en");
    expect(body.get("to")).toBe("zh-CHS");
    expect(body.get("q")).toBe("hello world");
    expect(call.body).not.toContain("appKey");
    expect(call.body).not.toContain("secret");
    expect(call.signal).toBeDefined();
  });

  it("免密钥端点：错误码按失败处理", async () => {
    setPrefs({ "translate.engineType": "youdao-web" });
    route("aidemo.youdao.com", () => jsonResponse({ errorCode: "108" }));
    const t = createTranslator("zh-CN");
    await expect(t("hi", "zh-CN")).rejects.toThrow(
      "translation-error-youdao-code-108",
    );
  });

  it("免密钥端点：471（未文档化限流码）退避后重试成功", async () => {
    // 2026-11 真机：361 段文档前 6 段成功后成批返回 471。旧实现按普通失败
    // 处理，用户只能手动逐段重试；现在识别为限流，等共享冷却窗口过后重试。
    vi.useFakeTimers();
    try {
      setPrefs({ "translate.engineType": "youdao-web" });
      let hits = 0;
      route("aidemo.youdao.com", () => {
        hits++;
        return hits === 1
          ? jsonResponse({ errorCode: 471, msg: "请求频率过快" })
          : jsonResponse({ errorCode: "0", translation: ["你好"] });
      });
      const t = createTranslator("zh-CN");
      const p = t("hi", "zh-CN");
      // 推过一次最长冷却（15 秒 ×1.2 抖动 ≈ 18 秒），取 31 秒留余量。
      await vi.advanceTimersByTimeAsync(31_000);
      await expect(p).resolves.toBe("你好");
      expect(h.fetchCalls).toHaveLength(2); // 一次初试 + 一次退避重试
    } finally {
      vi.useRealTimers();
    }
  });

  it("免密钥端点：三次限流（411）后以限流专门文案终态", async () => {
    vi.useFakeTimers();
    try {
      setPrefs({ "translate.engineType": "youdao-web" });
      route("aidemo.youdao.com", () =>
        jsonResponse({ errorCode: 411, msg: "请求频率过快" }),
      );
      const t = createTranslator("zh-CN");
      const p = t("hi", "zh-CN");
      // 预挂观察者：终态拒绝发生在推进时钟的 await 期间，那时还没有
      // rejects 观察者，Node 会记「异步处理拒绝」告警，被 vitest 当成
      // 未处理错误。落定即停的步进也防止虚拟时钟越过断言需要的窗口。
      let settled = false;
      p.catch(() => {
        settled = true;
      });
      for (let i = 0; i < 60 && !settled; i++) {
        await vi.advanceTimersByTimeAsync(5_000);
      }
      // 恰好三次请求（1 次初试 + 2 次退避重试），终态文案携带原始码。
      await expect(p).rejects.toThrow(/translation-error-youdao-rate-limited/);
      expect(h.fetchCalls).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("智云：411 触发退避重试，重试带全新签名（salt 不复用）", async () => {
    // 接口以 salt+curtime 防重放（错误码 207），复用旧签名重发必被拒，
    // 因此每次尝试必须重新签名。
    vi.useFakeTimers();
    try {
      youdaoPrefs();
      const salts: string[] = [];
      let hits = 0;
      route("openapi.youdao.com", (call) => {
        hits++;
        salts.push(new URL(call.url).searchParams.get("salt") ?? "");
        return hits === 1
          ? jsonResponse({ errorCode: "411" })
          : jsonResponse({ errorCode: "0", translation: ["你好"] });
      });
      const t = createTranslator("zh-CN");
      const p = t("hi", "zh-CN");
      await vi.advanceTimersByTimeAsync(31_000);
      await expect(p).resolves.toBe("你好");
      expect(h.fetchCalls).toHaveLength(2);
      expect(salts[0]).not.toBe(salts[1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("限流闸门共享：窗口期内后续段先排队等待再发请求", async () => {
    // 第一段把窗口推到最远冷却点后，紧接着的第二段必须先被闸门拦住——
    // 批量调度 8 段 × 并发 2 齐射正是触发限流的形态，不能撞完再撞。
    // route 按注册顺序首条匹配，同一个 URL 用一个按次数变化的响应器。
    vi.useFakeTimers();
    try {
      setPrefs({ "translate.engineType": "youdao-web" });
      let hits = 0;
      route("aidemo.youdao.com", () => {
        hits++;
        return hits <= 3
          ? jsonResponse({ errorCode: 411, msg: "请求频率过快" })
          : jsonResponse({ errorCode: "0", translation: ["好"] });
      });
      const t = createTranslator("zh-CN");
      const p1 = t("a", "zh-CN");
      // 预挂观察者（防「异步处理拒绝」告警）＋ 5 秒步进落定即停：
      // 一次推 120 秒会把虚拟时钟推过 p1 自己设置的冷却窗口，后面的
      // 「p2 停在闸门上」断言就没有意义了。
      let settled = false;
      p1.catch(() => {
        settled = true;
      });
      for (let i = 0; i < 40 && !settled; i++) {
        await vi.advanceTimersByTimeAsync(5_000);
      }
      await expect(p1).rejects.toThrow(/translation-error-youdao-rate-limited/);
      expect(h.fetchCalls).toHaveLength(3);

      const p2 = t("b", "zh-CN");
      await vi.advanceTimersByTimeAsync(0); // 只跑微任务：p2 应停在闸门上
      expect(h.fetchCalls).toHaveLength(3); // 没有新请求出闸
      await vi.advanceTimersByTimeAsync(60_000); // 冷却窗口最长 36 秒
      await expect(p2).resolves.toBe("好");
      expect(h.fetchCalls).toHaveLength(4); // 放行后的 1 次请求
    } finally {
      vi.useRealTimers();
    }
  });

  it("免密钥端点：空结果按失败处理", async () => {
    setPrefs({ "translate.engineType": "youdao-web" });
    route("aidemo.youdao.com", () =>
      jsonResponse({ errorCode: "0", translation: [] }),
    );
    const t = createTranslator("zh-CN");
    await expect(t("hi", "zh-CN")).rejects.toThrow(
      "translation-error-youdao-empty",
    );
  });

  it("两个有道引擎都不走批量（传统机器翻译）", () => {
    youdaoPrefs();
    expect(supportsBatching()).toBe(false);
    setPrefs({ "translate.engineType": "youdao-web" });
    expect(supportsBatching()).toBe(false);
  });

  it("换应用 ID 使已缓存译文失效（凭据尾号入会话键）", async () => {
    youdaoPrefs();
    zhiyunRoute();
    const t1 = createTranslator("zh-CN");
    await t1("same text", "zh-CN");
    await t1("same text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(1);

    youdaoPrefs({ "translate.youdao.appKey": "app-2" });
    const t2 = createTranslator("zh-CN");
    await t2("same text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(2); // 另一个应用 → 重新请求
  });

  it("同一应用只换密钥：缓存仍然命中（输出不随密钥变化）", async () => {
    youdaoPrefs();
    zhiyunRoute();
    const t1 = createTranslator("zh-CN");
    await t1("same text", "zh-CN");
    await t1("same text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(1);

    youdaoPrefs({ "translate.youdao.appSecret": "secret-2" });
    const t2 = createTranslator("zh-CN");
    await t2("same text", "zh-CN");
    expect(h.fetchCalls).toHaveLength(1); // 同一应用，译文可互换
  });

  it("cache identity: 应用 ID 尾号与领域入指纹，密钥不入", () => {
    youdaoPrefs();
    const base = engineCacheIdentity();

    // 换密钥不改变译文（同一个应用），折叠它只会迫使整库重译
    youdaoPrefs({ "translate.youdao.appSecret": "secret-2" });
    expect(engineCacheIdentity()).toBe(base);

    // 换应用 ID：另一个应用，译文不可互换
    youdaoPrefs({ "translate.youdao.appKey": "app-2" });
    expect(engineCacheIdentity()).not.toBe(base);

    // 换领域：领域改变译文
    youdaoPrefs({ "translate.youdao.domain": "medicine" });
    expect(engineCacheIdentity()).not.toBe(base);

    // 空领域等同 general（避免毫无意义的重译）
    youdaoPrefs({ "translate.youdao.domain": "" });
    expect(engineCacheIdentity()).toBe(base);

    // 免密钥端点：裸身份（同 bing-web）
    setPrefs({ "translate.engineType": "youdao-web" });
    expect(engineCacheIdentity()).toBe("youdao-web");
  });
});
