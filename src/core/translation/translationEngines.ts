/**
 * translationEngines — Unified translation engine dispatcher.
 *
 * Supports nine engine types:
 *   - "ai"      → OpenAI-compatible chat-completions endpoint driven by a
 *                 user-owned, validated prompt template (translate.ai.*) via
 *                 src/core/translation/promptTemplate.ts. This is the port of
 *                 leadero's "ai" engine: unlike "custom" below it substitutes
 *                 the source/target language into the prompt and refuses to
 *                 translate while the template is invalid.
 *   - "google"  → Google Translate HTTP API (default; free endpoint or Cloud
 *                 Translation). A failure is reported as-is — the engine never
 *                 silently retries another provider behind the user's back.
 *   - "custom"  → OpenAI-compatible chat-completions endpoint with a fixed
 *                 formula-preserving prompt (translate.custom.apiUrl/apiKey/
 *                 model) via src/core/ai/openaiCompat.ts. Also the only engine
 *                 with batch JSON ability — see supportsBatching().
 *   - "bing"    → Azure Cognitive Services Translator
 *   - "bing-web" → keyless Bing web translator. Selectable since 2026-09-30:
 *                 it is the only keyless engine reachable in mainland China,
 *                 so it is the engine a China user picks explicitly (the
 *                 settings pane's network-region selector recommends it) —
 *                 never a silent substitute for a failing engine
 *                 (ported from z-search's 2026-09-28 change).
 *   - "deepl"   → DeepL API
 *   - "youdao"  → Youdao 智云 text translation (openapi.youdao.com), signed
 *                 with signType=v3 from a user-owned app id + secret. The
 *                 domestic provider for users who cannot reach the others;
 *                 see src/core/translation/youdaoTranslate.ts for the contract.
 *   - "youdao-web" → keyless Youdao demo endpoint (aidemo.youdao.com/trans),
 *                 the reverse-engineered endpoint behind fanyi.youdao.com.
 *                 Same risk class as "bing-web": no credentials, no stability
 *                 guarantee, and its failures are reported as failures — it is
 *                 never a silent substitute for a failing engine.
 *   - "zotero-pdf-translate" → external plugin bridge
 *
 * All engines return the same signature:
 *   { success: true, translatedText: string } or { success: false, error: string }
 *
 * Formula safety: no engine guarantees it on its own. The model-backed engines
 * ("ai" and "custom") get a prompt that asks for `$...$` spans to be kept, but
 * the traditional MT APIs (Google, Bing, DeepL, youdao, the Zotero bridge) have
 * no prompt mechanism at all — and Google is the factory default. Callers that
 * need formula safety must wrap the engine with the shield in
 * src/core/pdf/translation/formulaShield.ts, which takes the formulas out
 * before the request and puts them back after. That works for every engine
 * because it never asks the engine to cooperate.
 *
 * Ported from leadero's src/core/translation/translationEngines.ts: leadero's
 * ModelRouter/AIProviderRegistry coupling is replaced by the local
 * OpenAI-compatible client (twice over — once per model-backed engine), and
 * every leadero-specific dependency (utils/defaults, react locale wrapper) is
 * swapped for z-transplit's own src/utils/* helpers.
 */

import { z } from "zod";
import type {
  BatchTranslateResult,
  BatchTranslator,
  BatchTranslatorHandle,
  ParagraphTranslator,
} from "./types";
import {
  createOpenAICompatClient,
  parseCustomHeaders,
} from "../ai/openaiCompat";
import { resolveModelBudgets } from "../ai/modelCatalog";
import {
  appendGlossary,
  glossaryForRequest,
  glossaryPromptBlock,
  parseGlossary,
} from "./glossary";
import {
  YOUDAO_GENERIC_ERROR_KEY,
  YOUDAO_RATE_LIMIT_ERROR_KEY,
  YOUDAO_WEB_ENDPOINT,
  buildWebFormParams,
  buildYoudaoSignature,
  buildZhiyunUrl,
  isYoudaoThrottleCode,
  normalizeYoudaoDomain,
  toYoudaoLang,
  youdaoErrorKey,
} from "./youdaoTranslate";
import { getPrefDynamic } from "../../utils/prefs";
import { parseJsonFromMarkdown } from "../../utils/json";
import { toErrorMessage } from "../../utils/error";
import { getString } from "../../utils/locale";
import { abortSignalTimeout } from "../../utils/abort";
import { getLanguageName } from "../tool/language";
import {
  batchJsonPrompt,
  batchJsonPromptFromTemplate,
  formulaPreservingPrompt,
  sanitizeTranslations,
} from "./prompts";
import {
  promptFingerprint,
  renderPrompt,
  resolvePromptTemplate,
  validatePromptTemplate,
} from "./promptTemplate";
import {
  backoffDelayMs,
  isRateLimitError,
  rateLimitDelayMs,
  retryAfterFromHeaders,
  retryAfterOfError,
  MAX_RETRY_AFTER_SEC,
} from "../../utils/rateLimit";

export type TranslationEngineType =
  | "ai"
  | "google"
  | "bing"
  | "bing-web"
  | "deepl"
  | "custom"
  | "youdao"
  | "youdao-web"
  | "zotero-pdf-translate";

/**
 * Default engine. Must stay in lockstep with the `translate.engineType` default
 * declared in addon/prefs.js (z-transplit has no src/utils/defaults.ts — prefs.js
 * is the single source of truth for pref defaults).
 */
const DEFAULT_TRANSLATE_ENGINE_TYPE: TranslationEngineType = "google";

export interface GoogleTranslateOptions {
  apiKey?: string;
}

export interface BingTranslateOptions {
  apiKey: string;
  region: string;
}

export interface DeepLTranslateOptions {
  apiKey: string;
  useFreeEndpoint?: boolean;
}

export interface YoudaoTranslateOptions {
  /** Application id from the Youdao console (应用 ID). */
  appKey: string;
  /** Application secret (应用密钥). */
  appSecret: string;
  /** Optional glossary id (术语库 ID); sent only when non-empty. */
  vocabId?: string;
  /** Translation domain (general | computers | medicine | finance | game). */
  domain?: string;
}

export interface CustomTranslateOptions {
  apiUrl: string;
  apiKey?: string;
  model?: string;
  /**
   * Extra HTTP headers from translate.custom.headers (parsed). Merged after
   * the built-in ones, so a name collision lets the user's value win — the
   * one way to drive gateways that need e.g. a tenant id.
   */
  headers?: Record<string, string>;
  /**
   * User-set per-request output ceiling in tokens (translate.output.maxTokens;
   * undefined = auto). Reasoning models burn completion tokens on hidden
   * thinking, so the auto-derived cap can empty out mid-thought; an explicit
   * budget replaces the derived value AND caps the escalated empty-completion
   * retry — the budget stays a real ceiling.
   */
  maxOutputTokens?: number;
  /** Raw glossary pref (translate.glossary); "" = none. */
  glossary?: string;
}

export interface AITranslateOptions {
  apiUrl: string;
  /** Optional: local gateways (Ollama, LM Studio) usually need no key. */
  apiKey?: string;
  model?: string;
  /** Raw prompt template from prefs; "" = built-in default template. */
  prompt?: string;
  /** Extra HTTP headers from translate.ai.headers (parsed) — see above. */
  headers?: Record<string, string>;
  /** User-set per-request output ceiling — see CustomTranslateOptions. */
  maxOutputTokens?: number;
  /** Raw glossary pref (translate.glossary); "" = none. */
  glossary?: string;
}

/**
 * Map Zotero locale codes to ISO-639-1 codes used by translation APIs.
 */
function toApiSourceLang(code?: string): string {
  if (!code) return "auto";
  // Zotero uses zh-CN / zh-TW / en-US etc. Strip region for most APIs.
  const base = code.split("-")[0];
  if (base === "zh") return code; // keep zh-CN vs zh-TW distinction
  return base;
}

function toApiTargetLang(code: string): string {
  const base = code.split("-")[0];
  if (code.startsWith("zh")) return code; // keep zh-CN / zh-TW
  if (code.startsWith("pt")) return code; // pt-BR / pt-PT
  return base;
}

/**
 * DeepL-specific target language mapping.
 * DeepL expects uppercase without region for zh-CN (ZH), but keeps zh-TW.
 */
function toDeepLTargetLang(code: string): string {
  if (code === "zh-CN") return "ZH";
  if (code === "zh-TW") return "ZH-TW";
  return toApiTargetLang(code).toUpperCase();
}

/**
 * Timeout used for the machine-translation HTTP endpoints (Google free and
 * Cloud, Azure Translator, DeepL, Bing web). A blocked/unreachable endpoint
 * (e.g. Google in mainland China) must fail fast so the user sees the real
 * error instead of hanging on the OS network timeout (~60-120s per paragraph).
 * 10s is generous for a translate call and short enough that a whole document
 * of failures reports quickly.
 */
const MT_ENDPOINT_TIMEOUT_MS = 10000;

/**
 * Per-request timeout for the model-backed engines ("ai"). Generous compared to
 * the MT endpoints above because a chat completion of a long paragraph takes
 * far longer than a translate call, and the failure mode without it is a
 * request hanging on the OS network timeout (~60-120s) per paragraph.
 * leadero's MT helper omitted the timeout entirely (a latent bug); the port
 * passes one.
 */
const AI_ENDPOINT_TIMEOUT_MS = 120000;

/**
 * Floor for the model-backed engines' output budget. Reasoning-style models
 * spend completion tokens on hidden thinking before any visible text, so a
 * purely length-derived cap empties the budget mid-reasoning and returns no
 * content at all (observed on StepFun step-3.7-flash: a 37-char selection with
 * the length-derived cap came back finish_reason=length, content=""; 2048
 * returned the translation). 4096 leaves comfortable headroom for reasoning
 * plus the answer even on longer selections.
 */
const MODEL_OUTPUT_FLOOR_TOKENS = 4096;

/**
 * Cap for the single-paragraph request budget (before the floor applies). The
 * floor dominates for anything under ~4k chars; this only bounds very long
 * single passages so a pathological paste can't request an unbounded budget.
 */
const SINGLE_OUTPUT_MAX_TOKENS = 8192;

/**
 * Default merged-batch INPUT cap (translate.batchMaxTokens) in estimated
 * tokens — the pane's default and the fallback when the pref holds a
 * non-positive/garbage value.
 */
const DEFAULT_BATCH_MAX_TOKENS = 8192;

/**
 * How many times a non-compliant batch result (HTTP error, empty content,
 * JSON parse/schema failure, count mismatch) is retried before the chunk
 * degrades to per-paragraph — 1 initial attempt + 3 retries.
 */
const MAX_BATCH_RETRIES = 3;

/**
 * 非 2xx 响应 → 统一抛错。错误上附着 `status` 与 `retryAfterSec`（读自
 * Retry-After 响应头），供限流退避（utils/rateLimit.ts）识别与计迟。
 */
function httpStatusError(resp: Response, text: string): Error {
  const e = new Error(`HTTP ${resp.status}: ${text || resp.statusText}`) as Error & {
    status?: number;
    retryAfterSec?: number | null;
  };
  e.status = resp.status;
  e.retryAfterSec = retryAfterFromHeaders(resp.headers);
  return e;
}

async function httpPost(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs?: number,
): Promise<Response> {
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body,
    signal: timeoutMs ? abortSignalTimeout(timeoutMs) : undefined,
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw httpStatusError(resp, text);
  }
  return resp;
}

async function httpPostForm(
  url: string,
  headers: Record<string, string>,
  body: URLSearchParams,
  timeoutMs?: number,
): Promise<Response> {
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...headers,
    },
    body: body.toString(),
    signal: timeoutMs ? abortSignalTimeout(timeoutMs) : undefined,
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw httpStatusError(resp, text);
  }
  return resp;
}

async function httpGet(url: string, timeoutMs?: number): Promise<Response> {
  const resp = await fetch(url, {
    signal: timeoutMs ? abortSignalTimeout(timeoutMs) : undefined,
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw httpStatusError(resp, text);
  }
  return resp;
}

/**
 * 限流退避包装（429 一次重试；自 leadero 的 requestWithRateLimit 思想移植）。
 *
 * 首次 429 → 按 Retry-After 头等待（超过 120 秒视为「等太久」，直接终态），
 * 无头时按 5 秒 × 2^(n-1) 指数退避；重试仍 429 → 以限流专门文案终态，不再
 * 冒充普通失败。非 429 异常原样上抛，调用方的既有语义不变。
 */
async function withRateLimitRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!isRateLimitError(e)) throw e;
    const delayMs = rateLimitDelayMs(retryAfterOfError(e), 1);
    if (delayMs == null) {
      // 服务器要求等待过久（超过 120 秒上限）：这也是限流的一种终态，用
      // 专门文案说清「等太久，已放弃」——此前这里上抛原始错误，划词面板
      // 会把 "HTTP 429: {响应体 JSON}" 整段显示给用户（真机复现 2026-11-02）。
      throw new Error(getString("translation-error-rate-limited-wait-too-long"), {
        cause: e,
      });
    }
    await new Promise((r) => setTimeout(r, delayMs));
    try {
      return await fn();
    } catch (retryError) {
      if (isRateLimitError(retryError)) {
        throw new Error(getString("translation-error-rate-limited"), {
          cause: retryError,
        });
      }
      throw retryError;
    }
  }
}

/**
 * 失败原因的用户可见文案。
 *
 * 限流错误按实际形态转成两种专门文案之一——服务器要求等待过久（超过
 * 120 秒上限，我们拒绝等待）与「已等待并重试仍被拒」——其余错误取自身
 * 消息。批量结果的 error 字段会直达界面（双语进度行经 getLastEngineError、
 * 划词面板经 pane-translate-error），不能把原始 HTTP 报文冒泡上去。
 */
function rateLimitAwareMessage(e: unknown): string {
  if (isRateLimitError(e)) {
    const retryAfterSec = retryAfterOfError(e);
    if (retryAfterSec != null && retryAfterSec > MAX_RETRY_AFTER_SEC) {
      return getString("translation-error-rate-limited-wait-too-long");
    }
    return getString("translation-error-rate-limited");
  }
  return toErrorMessage(e);
}

/**
 * Google Translate.
 *
 * If apiKey is provided, uses Cloud Translation API v2:
 *   POST https://translation.googleapis.com/language/translate/v2
 *
 * Otherwise falls back to the undocumented free endpoint:
 *   GET https://translate.googleapis.com/translate_a/single?client=gtx&...
 *
 * The free endpoint has rate limits (~5k chars/day) and may break without notice,
 * but requires zero configuration and is useful as a quick fallback.
 */
async function translateWithGoogle(
  text: string,
  targetLanguage: string,
  sourceLanguage?: string,
  opts: GoogleTranslateOptions = {},
): Promise<{ success: boolean; translatedText?: string; error?: string }> {
  const src = toApiSourceLang(sourceLanguage);
  const tgt = toApiTargetLang(targetLanguage);

  try {
    if (opts.apiKey) {
      // Cloud Translation API v2 (paid, requires API key)
      const body = JSON.stringify({
        q: text,
        source: src === "auto" ? undefined : src,
        target: tgt,
        format: "text",
      });
      const resp = await httpPost(
        `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(opts.apiKey)}`,
        {},
        body,
        MT_ENDPOINT_TIMEOUT_MS,
      );
      const data = (await resp.json()) as any;
      const translated = data?.data?.translations?.[0]?.translatedText;
      if (!translated)
        throw new Error(getString("translation-error-google-empty"));
      return { success: true, translatedText: translated };
    } else {
      // Free undocumented endpoint (no key required)
      const url =
        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=` +
        encodeURIComponent(src) +
        `&tl=` +
        encodeURIComponent(tgt) +
        `&dt=t&q=` +
        encodeURIComponent(text);
      const resp = await httpGet(url, MT_ENDPOINT_TIMEOUT_MS);
      const data = (await resp.json()) as any;
      // Response shape: [[["translated","original",...]],null,"srcLang"]
      const sentences = data?.[0] ?? [];
      const translated = sentences.map((s: any) => s?.[0] ?? "").join("");
      if (!translated)
        throw new Error(getString("translation-error-google-empty"));
      return { success: true, translatedText: translated };
    }
  } catch (e: any) {
    return { success: false, error: toErrorMessage(e) };
  }
}

/**
 * Bing / Azure Cognitive Services Translator.
 *
 * Requires apiKey (Azure subscription key) and region (e.g. "global", "eastasia").
 * Docs: https://learn.microsoft.com/en-us/azure/cognitive-services/translator/
 */
async function translateWithBing(
  text: string,
  targetLanguage: string,
  sourceLanguage?: string,
  opts: BingTranslateOptions = { apiKey: "", region: "global" },
): Promise<{ success: boolean; translatedText?: string; error?: string }> {
  const src = toApiSourceLang(sourceLanguage);
  const tgt = toApiTargetLang(targetLanguage);

  try {
    const body = JSON.stringify([{ Text: text }]);
    const url =
      `https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=` +
      encodeURIComponent(src === "auto" ? "" : src) +
      `&to=` +
      encodeURIComponent(tgt);
    const resp = await httpPost(
      url,
      {
        "Ocp-Apim-Subscription-Key": opts.apiKey,
        "Ocp-Apim-Subscription-Region": opts.region,
      },
      body,
      MT_ENDPOINT_TIMEOUT_MS,
    );
    const data = (await resp.json()) as any;
    const translated = data?.[0]?.translations?.[0]?.text;
    if (!translated) throw new Error(getString("translation-error-bing-empty"));
    return { success: true, translatedText: translated };
  } catch (e: any) {
    return { success: false, error: toErrorMessage(e) };
  }
}

/**
 * Keyless Bing web translator (the Bing Translator web app endpoint, same
 * engine behind bing.com/translator). Reachable in regions where Google is not
 * (e.g. mainland China), which is why it backs the default Google engine —
 * and, since 2026-09-30, why it is also selectable as its own engine
 * ("bing-web"): a user who knows Google is blocked should be able to pick the
 * reachable engine up front instead of paying the 10s timeout per paragraph.
 *
 * Request shape reverse-engineered from the live page (2026-08-29):
 *   GET  https://www.bing.com/translator            (redirects to cn.bing.com in CN)
 *     → _G.IG page token, params_AbusePreventionHelper [key, token, expiryMs],
 *       container data-iid
 *   POST {origin}/ttranslatev3?isVertical=1&IG=…&IID=…&SFX=<counter>
 *        &token=…&key=…                              (auth params in the QUERY STRING)
 *     body: fromLang&to&text (form-urlencoded)
 *
 * Cookies are intentionally NOT forwarded manually — in Zotero the fetch goes
 * through the Firefox network stack, which keeps the bing.com cookie jar alive
 * between the token-page GET and the translate POST on its own.
 */

interface BingWebSession {
  origin: string;
  ig: string;
  iid: string;
  key: string;
  token: string;
  expiresAt: number;
  sfx: number;
}

let bingWebSession: BingWebSession | null = null;

/** Drop the cached Bing web session (tests; also correct after long suspend). */
export function resetBingWebSession(): void {
  bingWebSession = null;
}

/** Map Zotero locale codes to Bing web language ids (zh-CN → zh-Hans etc.). */
function toBingWebLang(code: string): string {
  // The live ttranslatev3 endpoint rejects fromLang=auto with
  // {"statusCode":400}; auto-detection must ask for "auto-detect" (verified
  // against cn.bing.com on 2026-09-24 — mocked tests can't see server-side
  // contract changes).
  if (!code || code === "auto") return "auto-detect";
  if (code === "zh-CN") return "zh-Hans";
  if (code === "zh-TW" || code === "zh-HK") return "zh-Hant";
  return code.split("-")[0];
}

/**
 * Script-based source-language guess for the Bing web engine (ported from
 * z-search's detectBingSourceLang, 2026-09-30).
 *
 * Bing 的 ttranslatev3 对源语言参数的容错远高于被参数缺失直接拒绝，但调用方
 * 完全不传源语言时（部分批量与摘要路径），本地按 Unicode 区段先判一次比把
 * 判定全部交给服务端更稳：常见文种（中日韩/西里尔/阿拉伯/泰/希伯来）按区段
 * 即可高置信区分，拉丁文种默认 en。返回 Zotero 风格代码，沿用 toBingWebLang
 * 的映射（zh-CN → zh-Hans）。
 */
function detectBingWebSourceLang(text: string): string {
  const sample = String(text ?? "").slice(0, 2000);
  if (/[\uac00-\ud7af]/.test(sample)) return "ko";
  if (/[\u3040-\u30ff]/.test(sample)) return "ja";
  if (/[\u4e00-\u9fff]/.test(sample)) return "zh-CN";
  if (/[\u0400-\u04ff]/.test(sample)) return "ru";
  if (/[\u0600-\u06ff]/.test(sample)) return "ar";
  if (/[\u0e00-\u0e7f]/.test(sample)) return "th";
  if (/[\u0590-\u05ff]/.test(sample)) return "he";
  return "en";
}

async function fetchBingWebSession(): Promise<BingWebSession> {
  if (bingWebSession && Date.now() < bingWebSession.expiresAt) {
    return bingWebSession;
  }
  const resp = await httpGet(
    "https://www.bing.com/translator",
    MT_ENDPOINT_TIMEOUT_MS,
  );
  const html = await resp.text();
  const ig = html.match(/IG:"([A-Fa-f0-9]{16,})"/)?.[1] || "";
  const abuse = html.match(
    /params_AbusePreventionHelper\s*=\s*\[\s*(\d+)\s*,\s*"([^"]+)"\s*,\s*(\d+)\s*\]/,
  );
  const iid =
    html.match(/id="rich_tta"\s+data-iid="(translator\.\d+)"/)?.[1] ||
    "translator.5023";
  if (!ig || !abuse) {
    throw new Error(getString("translation-error-bing-token-unavailable"));
  }
  const [, key, token, expiresMs] = abuse;
  bingWebSession = {
    // www.bing.com redirects to cn.bing.com in CN — POST to the final origin.
    origin: new URL(resp?.url || "https://www.bing.com").origin,
    ig,
    iid,
    key,
    token,
    // Refresh a minute ahead of the server-reported expiry (typically 1h).
    expiresAt: Date.now() + Math.max(60000, Number(expiresMs) - 60000),
    sfx: 0,
  };
  return bingWebSession;
}

async function postBingWebTranslate(
  text: string,
  targetLanguage: string,
  sourceLanguage: string,
  session: BingWebSession,
): Promise<{
  success: boolean;
  translatedText?: string;
  error?: string;
  tokenRejected?: boolean;
}> {
  try {
    // SFX is a per-session request counter on the live page (ei++).
    const sfx = session.sfx++;
    const url =
      `${session.origin}/ttranslatev3?isVertical=1` +
      `&IG=${encodeURIComponent(session.ig)}` +
      `&IID=${encodeURIComponent(session.iid)}` +
      `&SFX=${sfx}` +
      `&token=${encodeURIComponent(session.token)}` +
      `&key=${encodeURIComponent(session.key)}`;
    const body = new URLSearchParams({
      fromLang: toBingWebLang(sourceLanguage),
      to: toBingWebLang(targetLanguage),
      text,
      tryFetchingGenderDebiasedTranslations: "false",
    });
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Referer: `${session.origin}/translator`,
      },
      body: body.toString(),
      signal: abortSignalTimeout(MT_ENDPOINT_TIMEOUT_MS),
    });
    if (!resp.ok) {
      return {
        success: false,
        error: `HTTP ${resp.status}: ${resp.statusText}`,
        tokenRejected: resp.status === 401 || resp.status === 403,
      };
    }
    const data = (await resp.json()) as any;
    // Two observed shapes: [{ translations: [...] }] and [[{ translations: [...] }]].
    // Bing rejection (e.g. stale token): { statusCode: 400, errorMessage: "" }.
    const entry = Array.isArray(data?.[0])
      ? data[0].find((x: any) => x?.translations)
      : data?.[0];
    const translated = entry?.translations?.[0]?.text;
    if (!translated) {
      return {
        success: false,
        error:
          typeof data?.errorMessage === "string" && data.errorMessage
            ? getString("translation-error-bing-rejected", {
                status: String(data.statusCode ?? 400),
              })
            : getString("translation-error-bing-empty"),
        tokenRejected: true,
      };
    }
    return { success: true, translatedText: translated };
  } catch (e: any) {
    return { success: false, error: toErrorMessage(e) };
  }
}

async function translateWithBingWeb(
  text: string,
  targetLanguage: string,
  sourceLanguage?: string,
): Promise<{ success: boolean; translatedText?: string; error?: string }> {
  // 源语言二分（与 z-search 的区段判定互补）：调用方显式给了语言（含显式
  // "auto"）→ 走既有映射（auto → auto-detect，由 Bing 服务端判定）；完全没传
  // → 本地按 Unicode 区段判定，避免无依据的参数落在服务端。
  const src =
    sourceLanguage === undefined || sourceLanguage === ""
      ? detectBingWebSourceLang(text)
      : toApiSourceLang(sourceLanguage);
  try {
    let result = await postBingWebTranslate(
      text,
      targetLanguage,
      src,
      await fetchBingWebSession(),
    );
    if (!result.success && result.tokenRejected) {
      // Stale/invalid session — refetch the token page once and retry.
      bingWebSession = null;
      result = await postBingWebTranslate(
        text,
        targetLanguage,
        src,
        await fetchBingWebSession(),
      );
    }
    if (!result.success) {
      return {
        success: false,
        error: result.error || getString("translation-error-bing-failed"),
      };
    }
    return { success: true, translatedText: result.translatedText };
  } catch (e: any) {
    return { success: false, error: toErrorMessage(e) };
  }
}

/**
 * DeepL API.
 *
 * Requires apiKey (Auth Key from DeepL Pro/Free plan).
 * - Free tier: https://api-free.deepl.com/v2/translate
 * - Pro tier:   https://api.deepl.com/v2/translate
 *
 * Docs: https://developers.deepl.com/docs
 */
async function translateWithDeepL(
  text: string,
  targetLanguage: string,
  sourceLanguage?: string,
  opts: DeepLTranslateOptions = { apiKey: "" },
): Promise<{ success: boolean; translatedText?: string; error?: string }> {
  const src = toApiSourceLang(sourceLanguage);
  const tgt = toDeepLTargetLang(targetLanguage);

  try {
    const host = opts.useFreeEndpoint ? "api-free.deepl.com" : "api.deepl.com";
    const params = new URLSearchParams();
    params.set("target_lang", tgt);
    if (src !== "auto")
      params.set("source_lang", toApiTargetLang(src).toUpperCase());
    params.set("text", text);

    // DeepL 免费版并发与配额受限，是批量全文翻译最容易触发 429 的端点：
    // 包一层限流退避（Retry-After 优先），重试仍拒绝才以限流文案失败。
    const resp = await withRateLimitRetry(() =>
      httpPostForm(
        `https://${host}/v2/translate`,
        { Authorization: `DeepL-Auth-Key ${opts.apiKey}` },
        params,
        MT_ENDPOINT_TIMEOUT_MS,
      ),
    );
    const data = (await resp.json()) as any;
    const translated = data?.translations?.[0]?.text;
    if (!translated)
      throw new Error(getString("translation-error-deepl-empty"));
    return { success: true, translatedText: translated };
  } catch (e: any) {
    return { success: false, error: toErrorMessage(e) };
  }
}

// ── 有道限流闸门（两个有道引擎共享）────────────────────────────────────────
//
// 有道的端点会对连续请求限流：智云是文档化的 411（访问频率受限）/ 412（长
// 请求过于频繁），演示端点实测是网关级限流——连发 6 个请求即返回 HTTP 200 +
// {"msg":"请求频率过快","errorCode":411}，外加一个未文档化的 471（2026-11
// 真机复现：361 段文档前 6 段成功，随后成批失败，两个码同类）。这类限流的
// HTTP 状态是 200，429 退避包装（withRateLimitRetry）认不出，必须按 JSON
// errorCode 识别。
//
// 闸门是模块级的：一处触发，所有并行段都在窗口前排队等待，不再持续撞击
// 接口——这正是触发限流的调用形态（批量调度 8 段 × 并发 2）需要的反应。

/** 单段请求的最多尝试次数：1 次初试 + 2 次限流退避重试。 */
const YOUDAO_THROTTLE_MAX_ATTEMPTS = 3;

let youdaoThrottleUntilMs = 0;

/** 重置共享限流闸门（测试用；生产代码不需要）。 */
export function resetYoudaoThrottleGate(): void {
  youdaoThrottleUntilMs = 0;
}

/** 在限流窗口内则等待到窗口结束，窗口外立即通过。 */
async function youdaoAwaitThrottleWindow(): Promise<void> {
  const waitMs = youdaoThrottleUntilMs - Date.now();
  if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
}

/**
 * 记一次限流：把共享窗口延长到「现在 + 冷却时长」（取较大值，并发段陆续
 * 上报时不缩短窗口）。冷却走 backoffDelayMs 的 ±20% 抖动，防止多段同时
 * 醒来齐射重试。
 */
function youdaoNoteThrottled(attempt: number): void {
  const cooldownMs = backoffDelayMs(attempt, {
    baseMs: 15000,
    maxBackoffMs: 30000,
  });
  youdaoThrottleUntilMs = Math.max(
    youdaoThrottleUntilMs,
    Date.now() + cooldownMs,
  );
}

/** 退避重试仍被限流的终态：限流专门文案，携带原始错误码。 */
function youdaoThrottleFailure(
  code: string,
): { success: boolean; translatedText?: string; error?: string } {
  return {
    success: false,
    error: getString(YOUDAO_RATE_LIMIT_ERROR_KEY, { code }),
  };
}

/**
 * Youdao 智云 text translation (signType=v3).
 *
 * GET with the signature in the query string, exactly as documented:
 *   sign = sha256hex(appKey + truncate(q) + salt + curtime + appSecret)
 * A missing digest is an error, never an unsigned request — a request the
 * server would reject with an opaque signature failure is worse than saying
 * "this host cannot sign".
 *
 * Throttled attempts (411/412, and the undocumented 471 the gate comment
 * covers) wait out the shared cooldown window and retry; every attempt
 * REBUILDS the signature — the API rejects replayed salt+curtime pairs
 * (errorCode 207), so a reused sign is guaranteed to fail.
 */
async function translateWithYoudaoZhiyun(
  text: string,
  targetLanguage: string,
  sourceLanguage: string | undefined,
  opts: YoudaoTranslateOptions,
): Promise<{ success: boolean; translatedText?: string; error?: string }> {
  let throttledCode: string | null = null;
  for (let attempt = 1; attempt <= YOUDAO_THROTTLE_MAX_ATTEMPTS; attempt++) {
    // 闸门在循环顶：本段首次请求与限流后的重试走同一条排队路径。
    await youdaoAwaitThrottleWindow();
    const salt = String(Date.now());
    const curtime = String(Math.round(Date.now() / 1000));
    const sign = await buildYoudaoSignature({
      appKey: opts.appKey,
      appSecret: opts.appSecret,
      query: text,
      salt,
      curtime,
    });
    if (!sign) {
      return {
        success: false,
        error: getString("translation-error-youdao-sign-unavailable"),
      };
    }
    const url = buildZhiyunUrl({
      appKey: opts.appKey,
      appSecret: opts.appSecret,
      vocabId: opts.vocabId,
      domain: normalizeYoudaoDomain(opts.domain),
      query: text,
      from: toYoudaoLang(sourceLanguage) || "auto",
      to: toYoudaoLang(targetLanguage),
      salt,
      curtime,
      sign,
    });
    try {
      const resp = await httpGet(url, MT_ENDPOINT_TIMEOUT_MS);
      const data = (await resp.json()) as any;
      // errorCode 是字符串形式的数字；0 才算成功，其余一律按失败处理。
      if (String(data?.errorCode ?? "0") !== "0") {
        const code = String(data?.errorCode);
        if (isYoudaoThrottleCode(code)) {
          // 延长共享窗口后回到循环顶排队；三次都被拒则以下方限流终态收场。
          youdaoNoteThrottled(attempt);
          throttledCode = code;
          continue;
        }
        const key = youdaoErrorKey(code);
        return {
          success: false,
          error: key
            ? getString(key)
            : getString(YOUDAO_GENERIC_ERROR_KEY, { code }),
        };
      }
      const translated = Array.isArray(data?.translation)
        ? data.translation.join("")
        : "";
      if (!translated)
        return {
          success: false,
          error: getString("translation-error-youdao-empty"),
        };
      return { success: true, translatedText: translated };
    } catch (e: any) {
      return { success: false, error: toErrorMessage(e) };
    }
  }
  // 三次尝试全被限流才会走到这里（其余分支都在循环内返回）。
  return youdaoThrottleFailure(throttledCode ?? "unknown");
}

/**
 * Keyless Youdao demo endpoint (aidemo.youdao.com/trans) — the endpoint behind
 * fanyi.youdao.com. Reverse-engineered, so it can change without notice; a
 * shape mismatch or an errorCode is reported as a failure, never retried
 * against another provider — EXCEPT the throttle codes, which wait out the
 * shared cooldown window and retry (this endpoint demonstrably throttles
 * burst traffic, which batch translation is).
 */
async function translateWithYoudaoWeb(
  text: string,
  targetLanguage: string,
  sourceLanguage: string | undefined,
): Promise<{ success: boolean; translatedText?: string; error?: string }> {
  const params = buildWebFormParams({
    from: toYoudaoLang(sourceLanguage) || "auto",
    to: toYoudaoLang(targetLanguage),
    query: text,
  });
  let throttledCode: string | null = null;
  for (let attempt = 1; attempt <= YOUDAO_THROTTLE_MAX_ATTEMPTS; attempt++) {
    // 闸门在循环顶：本段首次请求与限流后的重试走同一条排队路径。
    await youdaoAwaitThrottleWindow();
    try {
      const resp = await httpPostForm(
        YOUDAO_WEB_ENDPOINT,
        {},
        params,
        MT_ENDPOINT_TIMEOUT_MS,
      );
      const data = (await resp.json()) as any;
      if (data?.errorCode && String(data.errorCode) !== "0") {
        const code = String(data.errorCode);
        if (isYoudaoThrottleCode(code)) {
          // 延长共享窗口后回到循环顶排队；三次都被拒则以下方限流终态收场。
          youdaoNoteThrottled(attempt);
          throttledCode = code;
          continue;
        }
        const key = youdaoErrorKey(code);
        return {
          success: false,
          error: key
            ? getString(key)
            : getString(YOUDAO_GENERIC_ERROR_KEY, { code }),
        };
      }
      const translated = Array.isArray(data?.translation)
        ? data.translation.join("\n")
        : "";
      if (!translated)
        return {
          success: false,
          error: getString("translation-error-youdao-empty"),
        };
      return { success: true, translatedText: translated };
    } catch (e: any) {
      return { success: false, error: toErrorMessage(e) };
    }
  }
  // 三次尝试全被限流才会走到这里（其余分支都在循环内返回）。
  return youdaoThrottleFailure(throttledCode ?? "unknown");
}

/**
 * Model-backed translation ("ai" engine) — the port of leadero's "ai" engine
 * onto z-transplit's own OpenAI-compatible client.
 *
 * The prompt is not hard-coded: it comes from the user's template
 * (translate.ai.prompt, "" = built-in default) with the language pair and the
 * text substituted into it. The template is validated first and a rejected
 * template fails the request with the exact reason instead of sending a
 * half-broken prompt to the model.
 *
 * The rendered template is the whole user message — the template owns where
 * the text goes, so a separate system message would either bypass it or send
 * the text twice.
 */
async function translateWithAI(
  text: string,
  targetLanguage: string,
  sourceLanguage: string | undefined,
  opts: AITranslateOptions,
): Promise<{ success: boolean; translatedText?: string; error?: string }> {
  // Language descriptors are resolved here (not in the template) so the user
  // writes "{{sourceLang}}" and the plugin decides it means "Simplified Chinese".
  const targetDesc = getLanguageName(targetLanguage);
  const sourceDesc = sourceLanguage
    ? getLanguageName(sourceLanguage)
    : "auto-detect";

  const check = validatePromptTemplate(opts.prompt);
  if (!check.ok) {
    return {
      success: false,
      error: getString(`translation-error-ai-prompt-${check.reason}`),
    };
  }

  try {
    const client = createOpenAICompatClient({
      apiUrl: opts.apiUrl,
      apiKey: opts.apiKey,
      defaultModel: opts.model,
      emptyResultErrorKey: "translation-error-ai-empty",
      extraHeaders: opts.headers,
      // 显式预算就是上限：空回重试不得越过用户设的输出预算。
      emptyCompletionRetryMaxTokens: opts.maxOutputTokens,
    });
    // 术语表按本段实际内容过滤：这段出现了哪些术语就钉哪些，未出现的不占
    // 提示词（命中数记入调试日志）。
    const glossaryBlock = glossaryPromptBlock(
      glossaryForRequest(opts.glossary || "", text),
    );

    // AI 端点同样有配额与并发限流；单段路径包一次限流退避，避免批量并发
    // 下的 429 直接变成段落失败。
    const result = await withRateLimitRetry(() =>
      client.chat({
        messages: [
          ...(glossaryBlock
            ? [{ role: "system" as const, content: glossaryBlock }]
            : []),
          {
            role: "user",
            content: renderPrompt(check.template, {
              text,
              sourceLang: sourceDesc,
              targetLang: targetDesc,
            }),
          },
        ],
        maxTokens:
          opts.maxOutputTokens ??
          Math.max(
            MODEL_OUTPUT_FLOOR_TOKENS,
            Math.min(text.length * 2, SINGLE_OUTPUT_MAX_TOKENS),
          ),
        temperature: 0.3,
        timeoutMs: AI_ENDPOINT_TIMEOUT_MS,
      }),
    );

    return { success: true, translatedText: result.content };
  } catch (e: any) {
    return { success: false, error: toErrorMessage(e) };
  }
}

/**
 * Custom OpenAI-compatible endpoint.
 *
 * Sends a chat completion with the formula-preserving system prompt (see
 * src/core/translation/prompts.ts) through the shared OpenAI-compatible client.
 * Useful for self-hosted models (Ollama, LM Studio, vLLM, etc.) or any
 * OpenAI-compatible API — this is also the only engine with batch JSON ability.
 */
async function translateWithCustom(
  text: string,
  targetLanguage: string,
  sourceLanguage: string | undefined,
  opts: CustomTranslateOptions,
): Promise<{ success: boolean; translatedText?: string; error?: string }> {
  const targetDesc = getLanguageName(targetLanguage);
  const sourceDesc = sourceLanguage
    ? getLanguageName(sourceLanguage)
    : "auto-detect";

  try {
    const client = createOpenAICompatClient({
      apiUrl: opts.apiUrl,
      apiKey: opts.apiKey,
      defaultModel: opts.model,
      extraHeaders: opts.headers,
      // 显式预算就是上限：空回重试不得越过用户设的输出预算。
      emptyCompletionRetryMaxTokens: opts.maxOutputTokens,
    });

    // 与 AI 引擎同源的自定义端点也走限流退避（同一个 openaiCompat 客户端，
    // 同一种 429 形态）。
    // timeoutMs 与 AI 引擎一致：自定义端点面向的正是 Ollama / LM Studio 这类
    // 本地网关，本地模型生成慢、服务无响应时若没有超时，请求会挂到操作系统
    // 网络超时（约 60–120 秒）才算完，而单段 translator 又没有取消通道。
    const result = await withRateLimitRetry(() =>
      client.chat({
        messages: [
          {
            role: "system",
            content: appendGlossary(
              formulaPreservingPrompt(targetDesc, sourceDesc),
              glossaryForRequest(opts.glossary || "", text),
            ),
          },
          { role: "user", content: text },
        ],
        maxTokens:
          opts.maxOutputTokens ??
          Math.max(
            MODEL_OUTPUT_FLOOR_TOKENS,
            Math.min(text.length * 2, SINGLE_OUTPUT_MAX_TOKENS),
          ),
        temperature: 0.3,
        timeoutMs: AI_ENDPOINT_TIMEOUT_MS,
      }),
    );

    return { success: true, translatedText: result.content };
  } catch (e: any) {
    return { success: false, error: toErrorMessage(e) };
  }
}

/**
 * Zotero PDF Translate plugin bridge.
 *
 * Delegates translation to the external zotero-pdf-translate plugin via its
 * public API: `Zotero.PDFTranslate.api.translate(raw, options)`.
 * The call returns a TranslateTask whose `result` is already populated
 * because the API awaits `runTranslationTask` internally.
 */
async function translateWithZoteroPdfTranslate(
  text: string,
  targetLanguage: string,
  sourceLanguage?: string,
): Promise<{ success: boolean; translatedText?: string; error?: string }> {
  try {
    const api =
      typeof Zotero === "undefined"
        ? undefined
        : (Zotero as any)?.PDFTranslate?.api;
    if (!api?.translate) {
      return {
        success: false,
        error: getString("translation-error-pdf-translate-missing"),
      };
    }

    const task = await api.translate(text, {
      pluginID: "ztransplit@zotero.org",
      langfrom: sourceLanguage,
      langto: targetLanguage,
    });

    if (task.status === "success" && task.result) {
      return { success: true, translatedText: task.result };
    }

    return {
      success: false,
      error: task.result || getString("translation-error-pdf-translate-failed"),
    };
  } catch (e: any) {
    return { success: false, error: toErrorMessage(e) };
  }
}

export interface EngineConfig {
  engineType: TranslationEngineType;
  googleApiKey?: string;
  bingApiKey?: string;
  bingRegion?: string;
  deeplApiKey?: string;
  deeplUseFree?: boolean;
  youdaoAppKey?: string;
  youdaoAppSecret?: string;
  youdaoVocabId?: string;
  youdaoDomain?: string;
  customApiUrl?: string;
  customApiKey?: string;
  customModel?: string;
  /** Raw `Name: value` lines (translate.custom.headers); "" = none. */
  customHeaders?: string;
  aiApiUrl?: string;
  aiApiKey?: string;
  aiModel?: string;
  /** Raw prompt template ("" = built-in default). */
  aiPrompt?: string;
  /** Raw `Name: value` lines (translate.ai.headers); "" = none. */
  aiHeaders?: string;
  /** Raw glossary lines (translate.glossary); "" = none. */
  glossary?: string;
  /**
   * User-set per-request output ceiling in tokens
   * (translate.output.maxTokens; undefined = auto / model-derived).
   */
  maxOutputTokens?: number;
  /**
   * User-set cap on one merged batch's INPUT size, in estimated tokens
   * (translate.batchMaxTokens; undefined = default). planTranslationChunks
   * packs paragraphs up to this budget — a paragraph that would overflow
   * starts the next batch, i.e. the overflowing batch ships one paragraph
   * short rather than exceeding the cap.
   */
  batchMaxTokens?: number;
}

/**
 * Read the current engine config from dynamic prefs.
 */
export function getEngineConfig(): EngineConfig {
  const get = (key: string, fallback?: string) => {
    const v = getPrefDynamic(key);
    return v !== undefined && v !== null ? String(v) : fallback;
  };

  return {
    engineType:
      (get("translate.engineType") as TranslationEngineType) ||
      DEFAULT_TRANSLATE_ENGINE_TYPE,
    googleApiKey: get("translate.google.apiKey") || undefined,
    bingApiKey: get("translate.bing.apiKey") || undefined,
    bingRegion: get("translate.bing.region") || "global",
    deeplApiKey: get("translate.deepl.apiKey") || undefined,
    deeplUseFree: get("translate.deepl.useFree") === "true",
    youdaoAppKey: get("translate.youdao.appKey") || undefined,
    youdaoAppSecret: get("translate.youdao.appSecret") || undefined,
    youdaoVocabId: get("translate.youdao.vocabId") || undefined,
    // 领域偏好归一化在请求侧做（normalizeYoudaoDomain），这里只做「有值」判断。
    youdaoDomain: get("translate.youdao.domain") || undefined,
    customApiUrl: get("translate.custom.apiUrl") || undefined,
    customApiKey: get("translate.custom.apiKey") || undefined,
    // Empty string = no model override: openaiCompat omits the wire `model`
    // field so the server picks its default, as the preferences pane promises.
    customModel: get("translate.custom.model") || "",
    customHeaders: get("translate.custom.headers") || "",
    aiApiUrl: get("translate.ai.apiUrl") || undefined,
    aiApiKey: get("translate.ai.apiKey") || undefined,
    // Same "empty = server default" contract as customModel above.
    aiModel: get("translate.ai.model") || "",
    aiPrompt: get("translate.ai.prompt") || "",
    aiHeaders: get("translate.ai.headers") || "",
    glossary: get("translate.glossary") || "",
    maxOutputTokens: (() => {
      const raw = Number(get("translate.output.maxTokens"));
      return Number.isFinite(raw) && raw > 0 ? raw : undefined;
    })(),
    batchMaxTokens: (() => {
      const raw = Number(get("translate.batchMaxTokens"));
      return Number.isFinite(raw) && raw > 0 ? raw : undefined;
    })(),
  };
}

/**
 * Configuration dimensions that change WHAT the model answers without being
 * part of the engine's wire identity: the glossary (it is injected into the
 * prompt) and the extra HTTP headers (a different gateway answers). Both are
 * folded in ONLY when actually configured — a headerless, glossary-free
 * install keeps the identity it always had, so upgrading never wipes a cache
 * for nothing.
 *
 * One helper serves both caches: engineCacheIdentity() (persistent) and the
 * in-memory key in createTranslator(). They must agree — editing the glossary
 * used to change the persistent identity but not the session key, and the
 * session cache then answered a repeated paragraph with its pre-edit
 * translation (README promises the opposite).
 */
function contentConfigParts(glossaryRaw: string, headersRaw: string): string[] {
  const parts: string[] = [];
  const headers = parseCustomHeaders(headersRaw || "");
  if (Object.keys(headers).length > 0) {
    parts.push("h:" + promptFingerprint(JSON.stringify(headers)));
  }
  const glossary = parseGlossary(glossaryRaw || "");
  if (glossary.length > 0) {
    parts.push("g:" + promptFingerprint(JSON.stringify(glossary)));
  }
  return parts;
}

/**
 * Stable fingerprint of the engine configuration for the persistent translation
 * cache (translationCache.ts). Two runs with the same identity are assumed to
 * produce interchangeable translations, so cached paragraphs are reused.
 * Credentials only enter as a short fingerprint (never the full secret).
 *
 * What folds in, and why:
 *   - model-backed engines ("ai", "custom"): model, endpoint, credential tail,
 *     prompt template (the template *is* the engine's behaviour — a cached
 *     paragraph from prompt A is not one from prompt B), glossary, headers.
 *   - MT engines (google / bing / deepl): the endpoint tier only — keyed vs
 *     keyless for Google, free vs pro for DeepL, and for Azure the subscription
 *     region, because another region is another Translator endpoint that can
 *     serve a different model version. Credentials are deliberately NOT folded
 *     in: the account behind an MT key does not change the translation, so
 *     including it would only force a needless re-translation of the corpus.
 *     (The session cache in createTranslator is stricter — it keeps the
 *     credential tail per L-23; a session-local miss costs nothing.)
 *
 * The in-memory key folds in the same dimensions through contentConfigParts(),
 * so an edit invalidates both caches or neither.
 */
export function engineCacheIdentity(): string {
  const cfg = getEngineConfig();
  const parts: string[] = [cfg.engineType];
  if (cfg.engineType === "ai") {
    parts.push(
      cfg.aiModel || "",
      cfg.aiApiUrl || "",
      (cfg.aiApiKey || "").slice(-6),
      promptFingerprint(resolvePromptTemplate(cfg.aiPrompt)),
    );
    parts.push(
      ...contentConfigParts(cfg.glossary || "", cfg.aiHeaders || ""),
    );
  } else if (cfg.engineType === "custom") {
    parts.push(cfg.customModel || "", cfg.customApiUrl || "", (cfg.customApiKey || "").slice(-6));
    parts.push(
      ...contentConfigParts(cfg.glossary || "", cfg.customHeaders || ""),
    );
  } else if (cfg.engineType === "google") {
    parts.push(cfg.googleApiKey ? "keyed" : "keyless");
  } else if (cfg.engineType === "deepl") {
    parts.push(cfg.deeplUseFree ? "free" : "pro");
  } else if (cfg.engineType === "bing") {
    // Azure has no keyless mode, so an unconfigured install keeps the bare
    // identity; a non-default region is another endpoint and is folded in.
    if (cfg.bingRegion && cfg.bingRegion !== "global") {
      parts.push("r:" + cfg.bingRegion);
    }
  } else if (cfg.engineType === "youdao") {
    // Credential tail + domain: another app key or another domain is another
    // service, so the translations are not interchangeable. The domain is
    // normalized first so an empty value and an explicit "general" are the
    // same identity (no needless re-translation after a no-op edit).
    parts.push(
      (cfg.youdaoAppKey || "").slice(-6),
      normalizeYoudaoDomain(cfg.youdaoDomain),
    );
  }
  return parts.join("|");
}

/** In-memory LRU cache for translation results.
 *  Eliminates repeat API calls for the same text + language + engine combo.
 *  Session-scoped (not persisted) — translations are cheap to redo on restart. */
const TRANSLATION_CACHE = new Map<string, string>();
const TRANSLATION_CACHE_MAX = 500;

/** Clear the translation cache (e.g. when engine settings change). */
export function clearTranslationCache(): void {
  TRANSLATION_CACHE.clear();
}

/**
 * Create a ParagraphTranslator based on the current prefs.
 *
 * The returned translator is wrapped with an LRU cache so that repeated
 * translations of the same text (e.g. retry, language toggle) return instantly
 * without an additional API call.
 */
export function createTranslator(
  targetLanguage: string,
  sourceLanguage?: string,
): ParagraphTranslator {
  const cfg = getEngineConfig();
  const inner = createTranslatorUncached(targetLanguage, sourceLanguage);

  // L-23: fold the configuration that changes the RESULT into the cache key —
  // engine, model, credential tail, endpoint, prompt template — so switching
  // any of them mid-session never serves the previous configuration's
  // translation. The glossary and the custom headers go through the SAME
  // helper engineCacheIdentity() uses (contentConfigParts), so an edit
  // invalidates this cache exactly when it invalidates the persistent one:
  // editing the glossary used to change the persistent identity but not this
  // key, and a repeated paragraph came back with its pre-edit translation.
  // Hoisted out of the closure: a translator is created per request, so this is
  // as fresh as `cfg` and costs one fingerprint per request instead of per
  // paragraph. Only the model-backed engines get the content dimensions —
  // they are the only ones with a prompt to inject into.
  const modelKey =
    cfg.engineType === "ai" ? cfg.aiModel || "" : cfg.customModel || "";
  const credKey =
    cfg.engineType === "google"
      ? cfg.googleApiKey
      : cfg.engineType === "bing"
        ? cfg.bingApiKey
        : cfg.engineType === "deepl"
          ? cfg.deeplApiKey
          : cfg.engineType === "youdao"
            ? cfg.youdaoAppKey
            : cfg.engineType === "ai"
              ? cfg.aiApiKey
              : cfg.engineType === "custom"
                ? cfg.customApiKey
                : "";
  // The endpoint is part of a model-backed engine's configuration identity —
  // the same key/model against a different apiUrl serves a different service.
  const apiUrlKey =
    cfg.engineType === "custom"
      ? cfg.customApiUrl || ""
      : cfg.engineType === "ai"
        ? cfg.aiApiUrl || ""
        : "";
  // …and so is the prompt: same endpoint, different template, different
  // translations. Resolving first keeps the key stable for the default
  // template (empty pref), so switching from edited to default re-hits it.
  const promptKey =
    cfg.engineType === "ai"
      ? promptFingerprint(resolvePromptTemplate(cfg.aiPrompt))
      : "";
  const contentKey =
    cfg.engineType === "ai" || cfg.engineType === "custom"
      ? contentConfigParts(
          cfg.glossary || "",
          (cfg.engineType === "ai" ? cfg.aiHeaders : cfg.customHeaders) || "",
        ).join(",")
      : "";
  // Azure's subscription region identifies another Translator endpoint, so the
  // session cache must not hand one region's paragraph to another.
  const regionKey = cfg.engineType === "bing" ? cfg.bingRegion || "" : "";

  return async (text: string, tgt: string, src?: string) => {
    // Only cache texts under 5000 chars to avoid memory bloat from long PDFs.
    if (text.length > 5000) return inner(text, tgt, src);

    const key = `${cfg.engineType}:${modelKey}:${(credKey || "").slice(-6)}:${apiUrlKey}:${promptKey}:${contentKey}:${regionKey}:${tgt || targetLanguage}:${src || sourceLanguage || "auto"}:${text}`;
    const cached = TRANSLATION_CACHE.get(key);
    if (cached !== undefined) {
      // LRU refresh: delete + re-insert moves entry to end (most recently used).
      TRANSLATION_CACHE.delete(key);
      TRANSLATION_CACHE.set(key, cached);
      return cached;
    }

    const result = await inner(text, tgt, src);
    if (result) {
      // Evict oldest entry (first in Map iteration order) if at capacity.
      if (TRANSLATION_CACHE.size >= TRANSLATION_CACHE_MAX) {
        const oldest = TRANSLATION_CACHE.keys().next().value;
        if (oldest !== undefined) TRANSLATION_CACHE.delete(oldest);
      }
      TRANSLATION_CACHE.set(key, result);
    }
    return result;
  };
}

function createTranslatorUncached(
  targetLanguage: string,
  sourceLanguage?: string,
): ParagraphTranslator {
  const cfg = getEngineConfig();

  switch (cfg.engineType) {
    case "ai":
      return async (text: string) => {
        if (!cfg.aiApiUrl)
          throw new Error(getString("translation-error-ai-url-missing"));
        const result = await translateWithAI(
          text,
          targetLanguage,
          sourceLanguage,
          {
            apiUrl: cfg.aiApiUrl,
            apiKey: cfg.aiApiKey,
            model: cfg.aiModel,
            prompt: cfg.aiPrompt,
            headers: parseCustomHeaders(cfg.aiHeaders || ""),
            maxOutputTokens: cfg.maxOutputTokens,
            glossary: cfg.glossary,
          },
        );
        if (!result.success)
          throw new Error(
            result.error || getString("translation-error-ai-failed"),
          );
        return result.translatedText || "";
      };
    case "google": {
      // Google 失败就是失败：不静默改走别的引擎。用户选了 Google，不可达时
      // 必须看到 Google 的错误（超时 / 429 / 5xx），否则他会以为选中的引擎
      // 在工作，而译文其实来自另一家——这正是「引擎不可达却照样出译文」的
      // 由来。换引擎是用户的选择：设置面板的「网络区域」选中国大陆会把推荐
      // 引擎改成免密钥可达的 Bing 网页端，也可以直接选它。
      return async (text: string) => {
        const result = await translateWithGoogle(
          text,
          targetLanguage,
          sourceLanguage,
          {
            apiKey: cfg.googleApiKey,
          },
        );
        if (!result.success)
          throw new Error(
            result.error || getString("translation-error-google-failed"),
          );
        return result.translatedText!;
      };
    }
    case "bing":
      return async (text: string) => {
        if (!cfg.bingApiKey)
          throw new Error(getString("translation-error-bing-not-configured"));
        const result = await translateWithBing(
          text,
          targetLanguage,
          sourceLanguage,
          {
            apiKey: cfg.bingApiKey,
            region: cfg.bingRegion || "global",
          },
        );
        if (!result.success)
          throw new Error(
            result.error || getString("translation-error-bing-failed"),
          );
        return result.translatedText!;
      };
    case "bing-web":
      return async (text: string) => {
        const result = await translateWithBingWeb(
          text,
          targetLanguage,
          sourceLanguage,
        );
        if (!result.success)
          throw new Error(
            result.error || getString("translation-error-bing-failed"),
          );
        return result.translatedText!;
      };
    case "deepl":
      return async (text: string) => {
        if (!cfg.deeplApiKey)
          throw new Error(getString("translation-error-deepl-not-configured"));
        const result = await translateWithDeepL(
          text,
          targetLanguage,
          sourceLanguage,
          {
            apiKey: cfg.deeplApiKey,
            useFreeEndpoint: cfg.deeplUseFree,
          },
        );
        if (!result.success)
          throw new Error(
            result.error || getString("translation-error-deepl-failed"),
          );
        return result.translatedText || "";
      };
    case "youdao":
      return async (text: string) => {
        if (!cfg.youdaoAppKey || !cfg.youdaoAppSecret)
          throw new Error(getString("translation-error-youdao-not-configured"));
        const result = await translateWithYoudaoZhiyun(
          text,
          targetLanguage,
          sourceLanguage,
          {
            appKey: cfg.youdaoAppKey,
            appSecret: cfg.youdaoAppSecret,
            vocabId: cfg.youdaoVocabId,
            domain: cfg.youdaoDomain,
          },
        );
        if (!result.success)
          throw new Error(
            result.error || getString("translation-error-youdao-failed"),
          );
        return result.translatedText || "";
      };
    case "youdao-web":
      return async (text: string) => {
        const result = await translateWithYoudaoWeb(
          text,
          targetLanguage,
          sourceLanguage,
        );
        if (!result.success)
          throw new Error(
            result.error || getString("translation-error-youdao-failed"),
          );
        return result.translatedText || "";
      };
    case "zotero-pdf-translate":
      return async (text: string) => {
        const result = await translateWithZoteroPdfTranslate(
          text,
          targetLanguage,
          sourceLanguage,
        );
        if (!result.success)
          throw new Error(
            result.error || getString("translation-error-pdf-translate-failed"),
          );
        return result.translatedText || "";
      };
    case "custom":
    // Unknown engine id falls through to the custom engine: it is the only
    // engine that can honour a system prompt without a user-owned template, and
    // it fails with an actionable configuration error when unconfigured.
    default:
      return async (text: string) => {
        if (!cfg.customApiUrl)
          throw new Error(getString("translation-error-custom-url-missing"));
        const result = await translateWithCustom(
          text,
          targetLanguage,
          sourceLanguage,
          {
            apiUrl: cfg.customApiUrl,
            apiKey: cfg.customApiKey,
            model: cfg.customModel,
            headers: parseCustomHeaders(cfg.customHeaders || ""),
            maxOutputTokens: cfg.maxOutputTokens,
            glossary: cfg.glossary,
          },
        );
        if (!result.success)
          throw new Error(
            result.error || getString("translation-error-custom-failed"),
          );
        return result.translatedText || "";
      };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Batch translation (custom / OpenAI-compatible engine only)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Zod schema for the batch translation response. chatJson validates against it
 * on the structured-output path, and the manual JSON path re-parses the same
 * shape, so both levels share one contract.
 *
 * A bare string array (not `{id, translation}` objects) keeps the schema simple
 * and reduces the model error surface — alignment is positional, so array order
 * is the source of truth.
 */
const BatchTranslationSchema = z.object({
  translations: z.array(z.string()),
});

/**
 * Whether the currently configured engine benefits from batch translation.
 * The model-backed engines ("custom" and "ai") do: paragraphs are packed into
 * one model call with structured JSON output, which gives the model
 * cross-paragraph context and cuts call count ~25-50×. For "ai" the user's
 * template is single-text, so the batch system prompt is derived FROM that
 * template (see prompts.ts#batchJsonPromptFromTemplate) — each segment takes
 * the template's {{text}} role. Traditional MT APIs (Google/Bing/DeepL) are
 * stateless and accept single text, so per-paragraph dispatch stays
 * appropriate for them.
 */
export function supportsBatching(): boolean {
  const t = getEngineConfig().engineType;
  return t === "custom" || t === "ai";
}

/**
 * Token budgets. leadero read these off the resolved provider
 * (getContextWindow/getMaxOutputTokens); this port now mirrors that via the
 * model-name lookup in core/ai/modelCatalog.ts (unknown models keep the
 * original constants below — see FALLBACK_MODEL_BUDGETS).
 */
const DEFAULT_CONTEXT_WINDOW_TOKENS = 128000;
// Batch output cap. Reasoning models burn completion tokens on hidden thinking
// that scales with the packed batch size, so this deliberately overshoots the
// expected translation length — max_tokens is a ceiling, not a target, and
// well-behaved models still stop at their own end-of-sequence.
const DEFAULT_MAX_OUTPUT_TOKENS = 16384;
const SYSTEM_RESERVE_TOKENS = 600; // batch prompt + JSON wrapper overhead
const SAFETY_MARGIN = 0.15; // 15% for estimation error + delimiter overhead

/**
 * Chars-per-token ratio. Starts at 2.5 (Chinese-mixed text average) and
 * self-calibrates with an exponential moving average from reported usage —
 * same semantics as leadero's TokenBudgetEstimator (clamp 1..6, alpha 0.3).
 * Fixed 2.5 underestimates tokens for CJK-heavy text (~1.5-2 chars/token),
 * oversizing the input budget until the API rejects the call.
 */
const INITIAL_CHARS_PER_TOKEN = 2.5;
const CHARS_PER_TOKEN_EMA_ALPHA = 0.3;
let charsPerToken = INITIAL_CHARS_PER_TOKEN;

function calibrateCharsPerToken(
  totalChars: number,
  actualInputTokens: number,
): void {
  if (actualInputTokens <= 0 || totalChars <= 0) return;
  const measured = totalChars / actualInputTokens;
  // Clamp to reasonable range (1..6 chars/token)
  const clamped = Math.max(1, Math.min(6, measured));
  charsPerToken =
    charsPerToken * (1 - CHARS_PER_TOKEN_EMA_ALPHA) +
    clamped * CHARS_PER_TOKEN_EMA_ALPHA;
}

/** Sentinel message for user-initiated cancellation. */
const CANCELLED = "translation_cancelled";

function isCancelled(e: unknown): boolean {
  return e instanceof Error && e.message === CANCELLED;
}

const RETRY_BACKOFF_MS = 500;

function backoff(): Promise<void> {
  return new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS));
}

/**
 * Race a promise against an optional abort signal and optional total timeout.
 * Used for chatJson (non-streaming → no idleness detection).
 */
function raceAbort<T>(
  work: Promise<T>,
  signal?: AbortSignal,
  timeoutMs?: number,
): Promise<T> {
  if (signal?.aborted) return Promise.reject(new Error(CANCELLED));

  const racers: Promise<unknown>[] = [work];
  let timer: ReturnType<typeof setTimeout> | undefined;

  if (signal) {
    racers.push(
      new Promise<never>((_, reject) =>
        signal.addEventListener("abort", () => reject(new Error(CANCELLED)), {
          once: true,
        }),
      ),
    );
  }
  if (timeoutMs) {
    racers.push(
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
      }),
    );
  }

  if (racers.length === 1) return work;
  for (const r of racers) r.catch(() => {});
  return Promise.race(racers).finally(() => {
    if (timer) clearTimeout(timer);
  }) as Promise<T>;
}

/**
 * Execute a client call with a timeout and cooperative cancellation.
 *
 * leadero resets this timer on every onStream event for true idleness
 * detection. openaiCompat is non-streaming (it returns the full completion at
 * once), so there is no token event to reset on: the idle budget degenerates
 * into a total timeout — exactly how leadero's own non-streaming providers
 * (Google/custom) degrade.
 */
async function executeWithIdleTimeout<T>(
  call: () => Promise<T>,
  idleMs: number,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) throw new Error(CANCELLED);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const idleP = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            `idle timeout — no completion for ${Math.round(idleMs / 1000)}s`,
          ),
        ),
      idleMs,
    );
  });

  const racers: Promise<unknown>[] = [call(), idleP];
  if (signal) {
    racers.push(
      new Promise<never>((_, reject) => {
        if (signal.aborted) return reject(new Error(CANCELLED));
        signal.addEventListener("abort", () => reject(new Error(CANCELLED)), {
          once: true,
        });
      }),
    );
  }
  for (const r of racers) r.catch(() => {});

  try {
    return (await Promise.race(racers)) as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Create a batch translator that packs multiple paragraphs into a single
 * model call via structured JSON output.
 *
 * The returned translator NEVER throws — on any failure it degrades:
 *   1. Structured batch pass (response_format json_object + zod schema)
 *   2. Up to MAX_BATCH_RETRIES manual-parse retries of the same batch request
 *      (no response_format — some gateways mishandle it; prose-wrapped JSON is
 *      the next most common failure shape)
 *   3. Per-paragraph chat (the original single-paragraph path)
 *   4. Original text preserved (marked as failed)
 *
 * At every level the result always contains exactly `texts.length` strings.
 *
 * Also computes the token-budget parameters (inputBudgetChars,
 * outputBudgetChars), so the orchestrator can size chunks correctly.
 *
 * @throws if the custom engine has no API URL configured.
 */
export async function createAIBatchTranslator(
  targetLanguage: string,
  sourceLanguage?: string,
): Promise<BatchTranslatorHandle> {
  const cfg = getEngineConfig();
  // Both model-backed engines share this batch path; they differ in where the
  // credentials come from and whose wording drives the prompt.
  const isAI = cfg.engineType === "ai";
  const apiUrl = isAI ? cfg.aiApiUrl : cfg.customApiUrl;
  const apiKey = isAI ? cfg.aiApiKey : cfg.customApiKey;
  const model = isAI ? cfg.aiModel : cfg.customModel;
  if (!apiUrl) {
    throw new Error(
      getString(isAI ? "translation-error-ai-url-missing" : "translation-error-custom-url-missing"),
    );
  }

  const client = createOpenAICompatClient({
    apiUrl,
    apiKey,
    defaultModel: model,
    extraHeaders: parseCustomHeaders(
      (isAI ? cfg.aiHeaders : cfg.customHeaders) || "",
    ),
    // 显式预算就是上限：批内空回重试不得越过用户设的输出预算。
    emptyCompletionRetryMaxTokens: cfg.maxOutputTokens,
  });

  // ── Language descriptors ──
  const targetDesc = getLanguageName(targetLanguage);
  const sourceDesc = sourceLanguage
    ? getLanguageName(sourceLanguage)
    : "auto-detect";

  // ── Prompts ──
  // "custom" keeps its fixed batch wording; "ai" derives the batch prompt from
  // the user's own template so a custom prompt still governs every segment
  // (rendered once with a symbolic {{text}} role — see prompts.ts).
  // 术语表不在这里拼：它按每次调用的实际待译内容过滤（见下面 translate()
  // 开头的 prompt），一批只为自己的段落里出现的术语付上下文。
  const template = resolvePromptTemplate(cfg.aiPrompt);
  const batchPromptBase = isAI
    ? batchJsonPromptFromTemplate(template, targetDesc, sourceDesc)
    : batchJsonPrompt(targetDesc, sourceDesc);
  const singlePromptBase = formulaPreservingPrompt(targetDesc, sourceDesc);

  // ── Token budgets ──
  // Two hard constraints: contextWindow (input + output must fit) and
  // maxOutputTokens (output cap). Output is usually the tighter bottleneck.
  // 供应商内省：按模型名查表取上下文窗口与输出上限（unknown 沿用常量兜底），
  // 取代原先写死的 128000 / 16384。
  // The user-set translate.batchMaxTokens caps one merged batch's INPUT —
  // planTranslationChunks closes a batch before the paragraph that would
  // overflow it, so an over-budget batch ships one paragraph short. The
  // context-window remainder is a ceiling the pref can only lower.
  // `||` (not `??`) on both: a 0 return means "unknown", not "zero".
  const modelBudgets = resolveModelBudgets(model);
  const contextWindow = modelBudgets.contextWindowTokens || DEFAULT_CONTEXT_WINDOW_TOKENS;
  // 用户显式预算优先；思考型模型的隐藏推理随批规模增长，自动推导的
  // 16384 上限会中途耗尽（StepFun step-3.7-flash 实测），预算交给用户抬。
  const maxOutput =
    cfg.maxOutputTokens || modelBudgets.maxOutputTokens || DEFAULT_MAX_OUTPUT_TOKENS;

  const outputBudgetTokens = Math.floor(maxOutput * (1 - SAFETY_MARGIN));
  const outputBudgetChars = Math.max(
    1000,
    Math.floor(outputBudgetTokens * charsPerToken),
  );
  const inputBudgetTokens = Math.max(
    1000,
    Math.min(
      contextWindow - SYSTEM_RESERVE_TOKENS - maxOutput,
      Math.floor(cfg.batchMaxTokens || DEFAULT_BATCH_MAX_TOKENS),
    ),
  );
  const inputBudgetChars = Math.max(
    1000,
    Math.floor(inputBudgetTokens * charsPerToken),
  );

  // ── 逐段兜底：把引擎内容里的 JSON 信封解成唯一一条译文 ──
  // 定义与用法见下方兜底循环内的注释。
  const unwrapSingleTranslation = (content: string): string | null => {
    const trimmed = content.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
    const parsed = parseJsonFromMarkdown(trimmed);
    if (!parsed || typeof parsed !== "object") return null;
    const arr = Array.isArray(parsed) ? parsed : parsed.translations;
    if (!Array.isArray(arr) || arr.length !== 1) return null;
    return typeof arr[0] === "string" ? arr[0] : null;
  };

  // 多元素译文信封：兜底提示词要求纯文本，端点却回 {"translations":[…]} / […]
  // 且不止一条。解不出唯一译文时把整串 JSON 当译文渲染是假成功——应判失败、
  // 保留原文。只认「字符串元素数组」形态，避免误伤 [12] 这类引用标记开头的
  // 正常译文（其元素是数字、或数组长度为 1）。
  const isMultiTranslationEnvelope = (content: string): boolean => {
    const trimmed = content.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return false;
    const parsed = parseJsonFromMarkdown(trimmed);
    if (!parsed || typeof parsed !== "object") return false;
    const arr = Array.isArray(parsed) ? parsed : parsed.translations;
    return (
      Array.isArray(arr) &&
      arr.length !== 1 &&
      arr.every((x) => typeof x === "string")
    );
  };

  // ── Timeouts ──
  // chatJson is a single non-streaming round trip → generous total timeout.
  // chat() likewise returns once, so the idle budget acts as a total timeout.
  // The totals assume a reasoning model on a full batch (16384-token ceiling):
  // minutes, not seconds — an idle-based guard covers the hung-connection case.
  const TOTAL_TIMEOUT_BATCH_MS = 300000; // 5 min
  const IDLE_TIMEOUT_BATCH_MS = 120000; // 2 min for batch calls
  const IDLE_TIMEOUT_SINGLE_MS = 60000; // 1 min for single-paragraph

  // ── Batch translator (batch-first with bounded retries; throws CANCELLED
  //    on abort) ──
  const translate: BatchTranslator = async (
    texts: string[],
    signal?: AbortSignal,
  ): Promise<BatchTranslateResult> => {
    const inputJson = JSON.stringify({ segments: texts });

    // 术语表按本次批量的实际内容过滤：整表注入会让每一批都为不出现的术语
    // 付上下文；命中数由 glossaryForRequest 记入调试日志。同一批内的所有
    // 段落共享这份过滤结果，段间译法因此保持一致。
    const prompt = appendGlossary(
      batchPromptBase,
      glossaryForRequest(cfg.glossary || "", texts.join("\n")),
    );

    // Batch phase — up to 1 + MAX_BATCH_RETRIES attempts on the SAME chunk.
    // A non-compliant result (HTTP error, empty content, JSON parse/schema
    // failure, or a count mismatch) is retried rather than falling straight
    // through to per-paragraph: reasoning-style models occasionally mangle the
    // JSON envelope on a first pass but recover cleanly on a second. Attempt 1
    // asks for structured output; the retries drop response_format and parse
    // manually — some gateways 400 on (or behave worse with) response_format,
    // and prose-wrapped JSON is the next most common failure shape.
    let lastError: unknown = null;
    for (let attempt = 0; attempt <= MAX_BATCH_RETRIES; attempt++) {
      if (signal?.aborted) throw new Error(CANCELLED);
      try {
        if (attempt === 0) {
          // Structured pass: chatJson validates against the zod schema.
          // Non-streaming → generous total timeout via raceAbort.
          const result = await raceAbort(
            client.chatJson(
              {
                messages: [
                  { role: "system", content: prompt },
                  { role: "user", content: inputJson },
                ],
                maxTokens: maxOutput,
                temperature: 0.1,
                signal,
              },
              BatchTranslationSchema,
            ),
            signal,
            TOTAL_TIMEOUT_BATCH_MS,
          );
          if (result.usage?.promptTokens) {
            calibrateCharsPerToken(inputJson.length, result.usage.promptTokens);
          }
          const out = result.data.translations;
          if (out.length === texts.length) {
            return sanitizeTranslations(out, texts);
          }
          // Count mismatch — non-compliant, retry.
          lastError = new Error(
            `batch count mismatch: ${out.length} of ${texts.length}`,
          );
        } else {
          // Manual pass: same shape contract, no response_format.
          const result = await executeWithIdleTimeout(
            () =>
              client.chat({
                messages: [
                  { role: "system", content: prompt },
                  { role: "user", content: inputJson },
                ],
                maxTokens: maxOutput,
                temperature: 0.1,
                signal,
              }),
            IDLE_TIMEOUT_BATCH_MS,
            signal,
          );
          if (result.usage?.promptTokens) {
            calibrateCharsPerToken(inputJson.length, result.usage.promptTokens);
          }
          const parsed = parseJsonFromMarkdown(result.content);
          const arr = Array.isArray(parsed) ? parsed : parsed?.translations;
          if (Array.isArray(arr) && arr.length === texts.length) {
            const translations = arr.map((x: any) =>
              typeof x === "string" ? x : (x?.translation ?? x?.text ?? ""),
            );
            return sanitizeTranslations(translations, texts);
          }
          // Non-compliant — retry.
          lastError = new Error("batch JSON non-compliant after manual parse");
        }
      } catch (e) {
        if (isCancelled(e)) throw e;
        lastError = e;
      }
      if (attempt < MAX_BATCH_RETRIES) {
        // 限流感知的批间间隔：上一轮因 429 失败时按 Retry-After / 指数退避
        // 等待，而不是固定 500ms 连发；Retry-After 超长则放弃批处理重试，
        // 直接落逐段兜底。
        if (isRateLimitError(lastError)) {
          const delayMs = rateLimitDelayMs(
            retryAfterOfError(lastError),
            attempt + 1,
          );
          if (delayMs == null) break;
          await new Promise((r) => setTimeout(r, delayMs));
        } else {
          await backoff();
        }
      }
    }

    // Per-paragraph last resort: the batch contract never came back compliant
    // within the retry budget. Each paragraph ships on its own (original text
    // preserved + flagged on failure), so the chunk still completes.
    const translations: string[] = [];
    const failedIndices: number[] = [];
    // 兜底同样要尊重限流：确认被限流后，剩余段落不再发送。对限流端点连发
    // 只会加重拒绝（真机复现 2026-11-02：一个 7 段的块在批量重试预算用尽
    // 后，7 个请求 20 毫秒内连续打出，全部 429）。与 Google 路径失败后粘性
    // 走 Bing 是同一思想——限流是端点级状态，不是段落级状态。
    let rateLimited = false;
    // 兜底失败的首个原因：这段文字失败的直接原因，优先于批级原因上浮
    // （批级可能是「JSON 不合规」这类与单段无关的内部细节）。
    let fallbackReason: string | null = null;
    for (let i = 0; i < texts.length; i++) {
      if (signal?.aborted) throw new Error(CANCELLED);
      if (rateLimited) {
        translations.push(texts[i]);
        failedIndices.push(i);
        continue;
      }
      // 兜底同样按段过滤：这一段出现哪些术语就钉哪些。AI 兜底此前整个丢掉
      // 术语表（与 1.14.0 宣称的「单段、批量、逐段兜底三路覆盖」不符），
      // 这里补上，形态与单段路径一致——术语表独占一条 system 消息。
      const paraGlossary = glossaryForRequest(cfg.glossary || "", texts[i]);
      const paraBlock = glossaryPromptBlock(paraGlossary);
      try {
        const result = await executeWithIdleTimeout(
          () =>
            isAI
              ? client.chat({
                  // The user's template governs the fallback too: the rendered
                  // template IS the request, same as the single-paragraph path —
                  // and, like that path, the glossary rides its own system
                  // message ahead of it.
                  messages: [
                    ...(paraBlock
                      ? [{ role: "system" as const, content: paraBlock }]
                      : []),
                    {
                      role: "user",
                      content: renderPrompt(template, {
                        text: texts[i],
                        sourceLang: sourceDesc,
                        targetLang: targetDesc,
                      }),
                    },
                  ],
                  maxTokens:
                    cfg.maxOutputTokens ??
                    Math.max(
                      MODEL_OUTPUT_FLOOR_TOKENS,
                      Math.min(texts[i].length * 2, SINGLE_OUTPUT_MAX_TOKENS),
                    ),
                  temperature: 0.1,
                  signal,
                })
              : client.chat({
                  messages: [
                    {
                      role: "system",
                      content: appendGlossary(singlePromptBase, paraGlossary),
                    },
                    { role: "user", content: texts[i] },
                  ],
                  maxTokens:
                    cfg.maxOutputTokens ??
                    Math.max(
                      MODEL_OUTPUT_FLOOR_TOKENS,
                      Math.min(texts[i].length * 2, SINGLE_OUTPUT_MAX_TOKENS),
                    ),
                  temperature: 0.1,
                  signal,
                }),
          IDLE_TIMEOUT_SINGLE_MS,
          signal,
        );
        const raw = result.content || "";
        // 兜底路径的提示词要求「只输出译文」，但配了 response_format:
        // json_object 的端点会无视这条要求，仍旧回 {"translations":["..."]}。
        // 信封不解包，整串 JSON 就会当成译文渲染进 PDF。能解出唯一一条译文
        // 就用它，解不出才按纯文本用。
        const content =
          unwrapSingleTranslation(raw) ??
          (isMultiTranslationEnvelope(raw) ? "" : raw);
        translations.push(content || texts[i]);
        if (!content && texts[i].trim()) failedIndices.push(i);
      } catch (e) {
        if (isCancelled(e)) throw e;
        translations.push(texts[i]);
        failedIndices.push(i);
        if (isRateLimitError(e)) rateLimited = true;
        fallbackReason ??= rateLimitAwareMessage(e);
      }
    }
    return {
      translations,
      failedIndices,
      // 失败原因随结果上浮：批量失败只以 failedIndices 返回、从不抛出，
      // 不带上原因的话调用方（双语进度行经 getLastEngineError）只能显示
      // 「未知错误」——真机复现 2026-11-02：AI 批量 429 时 95 段全败，
      // 进度行只有 "Unknown error"，原因在批量函数里被丢弃。
      ...(failedIndices.length > 0
        ? { error: fallbackReason ?? rateLimitAwareMessage(lastError) }
        : {}),
    };
  };

  return { translate, inputBudgetChars, outputBudgetChars };
}

export type { BatchTranslatorHandle, BatchTranslator, BatchTranslateResult };
