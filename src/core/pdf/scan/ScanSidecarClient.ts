/**
 * ScanSidecarClient — 调用扫描识别侧车（独立进程），收回一批页面的识别
 * 结果。
 *
 * 为什么走侧车而不是把模型搬进插件：识别零件（版面/文字/公式/表格）都在
 * Python 生态（PaddleOCR PP-StructureV3），Zotero 插件是纯 JavaScript 环
 * 境，加载不了这些运行时。侧车以子进程方式运行，与现有 OpenDataLoader
 * jar 的调用模式同构——同样复用 runProcess（Windows Subprocess + Unix sh、
 * 超时与 AbortSignal 协同取消），同样受信号量限流。
 *
 * 协议见 sidecarProtocol：--pdf/--pages/--out/--dpi 四个参数，侧车在
 * --out 目录写 result.json。本模块只负责"调用 + 读回 + 状态归类"，不
 * 解释识别内容（那是 ocrToAnalysis 的事）。
 *
 * Host-coupled：进程启动与临时目录依赖 Gecko/Zotero 全局。配置装载是
 * 独立的纯函数，测试可整体注入 argv 与参数而不碰宿主。
 *
 * @module core/pdf/scan/ScanSidecarClient
 */

import { safeDebug } from "../../../utils/logger";
import { getPrefDynamic } from "../../../utils/prefs";
import { Semaphore } from "../../../utils/Semaphore";
import { readFile, removePath, runProcess } from "../OpenDataLoaderPdfClient";
import {
  indexPages,
  parseCommandLine,
  parseSidecarBatchOutput,
  SIDECAR_EXIT_OK,
  SIDECAR_EXIT_PARTIAL,
  type SidecarBatchRun,
  type SidecarDiagnostics,
  type SidecarPageResult,
  type SidecarRunStatus,
} from "./sidecarProtocol";
import { createWorkDir, joinWorkPath } from "./workDir";

/** 侧车并发上限：与 JVM 一样每进程吃几百兆内存，2 是安全值。 */
const SIDECAR_SEMAPHORE = new Semaphore(2);

/** result.json 在 --out 目录下的固定文件名。 */
const RESULT_FILE_NAME = "result.json";

/** 侧车自己的输出目录前缀（与管线的账目目录区分，见 workDir）。 */
const SIDECAR_WORK_DIR_PREFIX = "ztransplit-scan-sidecar-";

export interface ScanSidecarConfig {
  /** 侧车命令行拆出的 argv；空数组表示未配置。 */
  argv: string[];
  dpi: number;
  timeoutMs: number;
  /** 每批页数（管线分批用；侧车协议本身不认识批次）。 */
  batchSize: number;
  /** 识别档位：light（缺省，本地）或 api（远程）。 */
  modelTier: string;
  /** api 档的远程服务商：paddleocr 或 mineru。 */
  apiProvider: string;
  /** api 档的访问令牌；light 档为空。 */
  apiToken: string;
}

/** 侧车认得的识别档位（与 sidecar.py 的 MODEL_TIERS 一致）。 */
export const SCAN_MODEL_TIERS = ["api", "light"] as const;

/** api 档认得的远程服务商（与 sidecar.py 的 API_PROVIDERS 一致）。 */
export const SCAN_API_PROVIDERS = ["paddleocr", "mineru"] as const;
export const DEFAULT_API_PROVIDER = "paddleocr";

/**
 * 缺省档位。轻量档：三个模型、权重合计约 52 MB，本地推理、内存峰值实测
 * 1.02 GB；公式与表格由版面模型给出区域坐标后按源 PDF 原图保留，不转成可搜索的
 * 结构。选轻量档是为了让「一键安装识别环境」只下 52 MB，也因为它是唯一不把
 * 用户文档发送到第三方的档位。
 * 与 sidecar.py 的 MODELS_DEFAULT、addon/prefs.js 的偏好缺省值一致。
 */
export const DEFAULT_MODEL_TIER = "light";

/** 从偏好读取侧车配置。命令行为空或引号不闭合都按"未配置"处理。 */
export function loadScanSidecarConfig(): ScanSidecarConfig {
  const raw = String(getPrefDynamic("pdfParser.scan.sidecarPath") || "").trim();
  const argv = raw ? parseCommandLine(raw) : null;
  const dpi = Number(getPrefDynamic("pdfParser.scan.dpi"));
  const timeout = Number(getPrefDynamic("pdfParser.scan.timeout"));
  const batch = Number(getPrefDynamic("pdfParser.scan.batchSize"));
  const tier = String(getPrefDynamic("pdfParser.scan.models") || "").trim();
  return {
    argv: argv ?? [],
    dpi: Number.isFinite(dpi) && dpi >= 72 && dpi <= 600 ? Math.trunc(dpi) : 200,
    timeoutMs:
      Number.isFinite(timeout) && timeout >= 30 && timeout <= 3600
        ? Math.trunc(timeout) * 1000
        : 1_800_000,
    batchSize:
      Number.isFinite(batch) && batch >= 1 && batch <= 200 ? Math.trunc(batch) : 10,
    modelTier: (SCAN_MODEL_TIERS as readonly string[]).includes(tier)
      ? tier
      : DEFAULT_MODEL_TIER,
    apiProvider: normalizeApiProvider(
      String(getPrefDynamic("pdfParser.scan.apiProvider") || "").trim(),
    ),
    apiToken: String(getPrefDynamic("pdfParser.scan.apiToken") || "").trim(),
  };
}

/** 服务商名归一化：不认得就回退缺省值，不把错值传给侧车。 */
export function normalizeApiProvider(raw: string): string {
  return (SCAN_API_PROVIDERS as readonly string[]).includes(raw)
    ? raw
    : DEFAULT_API_PROVIDER;
}

export interface RunSidecarBatchParams {
  pdfPath: string;
  /** 1 基页码，按升序；空数组直接返回未配置态。 */
  pages: number[];
  dpi?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** 测试注入；缺省读偏好。 */
  argv?: string[];
  /** 测试注入；缺省读偏好。 */
  modelTier?: string;
  /** 测试注入；缺省读偏好。 */
  apiProvider?: string;
  /** 测试注入；缺省读偏好。 */
  apiToken?: string;
}

/** 识别工作目录：ztransplit-scan-sidecar-<时间戳>（见 workDir 的分族约定）。 */
function createScanWorkDir(): string {
  return createWorkDir(SIDECAR_WORK_DIR_PREFIX);
}

/**
 * 跑一批页面。任何单一失败模式都不抛异常——超时、进程崩溃、JSON 畸形
 * 都归类进 status，由上层账目决定重试或记账；唯一的例外是调用方取消
 * （signal 已中止），此时返回 aborted 态，上层按取消处理。
 */
export async function runSidecarBatch(
  params: RunSidecarBatchParams,
): Promise<SidecarBatchRun> {
  // 测试整体注入 argv 时完全不碰偏好系统（无 Zotero 全局也能跑）。
  const injected = params.argv !== undefined;
  const config: ScanSidecarConfig = injected
    ? {
        argv: params.argv as string[],
        dpi: params.dpi ?? 200,
        timeoutMs: params.timeoutMs ?? 1_800_000,
        batchSize: 10,
        modelTier: params.modelTier ?? DEFAULT_MODEL_TIER,
        apiProvider: params.apiProvider ?? DEFAULT_API_PROVIDER,
        apiToken: params.apiToken ?? "",
      }
    : loadScanSidecarConfig();
  const dpi = params.dpi ?? config.dpi;
  const timeoutMs = params.timeoutMs ?? config.timeoutMs;

  if (config.argv.length === 0) {
    return { status: "unconfigured", pages: new Map(), stderr: "" };
  }
  // 没有要识别的页：不启动进程，直接回报空结果（上层按空批处理）。
  if (params.pages.length === 0) {
    return { status: "ok", pages: new Map(), stderr: "" };
  }

  // 先建工作目录再取信号量：建目录失败不能拖着已占用的槽位（泄漏会让
  // 后续批次永久排队）。
  const outDir = createScanWorkDir();
  const release = await SIDECAR_SEMAPHORE.acquire();
  let status: SidecarRunStatus = "failed";
  try {
    const args = [
      ...config.argv.slice(1),
      "--pdf",
      params.pdfPath,
      "--pages",
      // 升序：管线按页序散回结果，侧车按页码回报，顺序确定性让批 manifest
      // 可重放、可对账。
      [...params.pages].sort((a, b) => a - b).join(","),
      "--out",
      outDir,
      "--dpi",
      String(dpi),
      // 模型档位显式传给侧车：侧车没有读偏好这回事，缺省是 light。用户
      // 在设置里换档之后，这一步是唯一让它生效的地方。
      "--models",
      config.modelTier,
      // api 档才需要的两个参数。light 档也一并传：侧车对 light 档忽略它们，
      // 而少一个条件分支就少一条"改档位时漏传"的路径。
      "--api-provider",
      config.apiProvider,
      "--api-token",
      config.apiToken,
    ];
    const result = await runProcess(
      config.argv[0],
      args,
      timeoutMs,
      params.signal,
      // 侧车是 Python 进程，不是 JVM：显式关掉 Windows 上的 JVM 编码属性注入
      // （Python 见到 -D 会以「Unknown option」退出）。
      { jvmEncodingArgs: false },
    );

    if (result.aborted) {
      status = "aborted";
      return { status, pages: new Map(), stderr: result.stderr };
    }
    if (result.timedOut) {
      status = "timeout";
      return { status, pages: new Map(), stderr: result.stderr, workDir: outDir };
    }

    // 读 result.json。读不到或解析失败都按 failed，但保留目录供排障。
    let raw: string;
    try {
      raw = await readFile(joinWorkPath(outDir, RESULT_FILE_NAME));
    } catch (e) {
      safeDebug("[Z-Transplit] ScanSidecarClient: result.json unreadable: " + e);
      status = "failed";
      return {
        status,
        pages: new Map(),
        stderr: `result.json unreadable: ${result.stderr}`.trim(),
        workDir: outDir,
      };
    }
    let parsed: ReturnType<typeof parseSidecarBatchOutput> = null;
    try {
      parsed = parseSidecarBatchOutput(JSON.parse(raw));
    } catch (e) {
      safeDebug("[Z-Transplit] ScanSidecarClient: result.json malformed: " + e);
      status = "failed";
      return {
        status,
        pages: new Map(),
        stderr: `result.json malformed: ${result.stderr}`.trim(),
        workDir: outDir,
      };
    }
    if (!parsed) {
      status = "failed";
      return { status, pages: new Map(), stderr: result.stderr, workDir: outDir };
    }

    status =
      result.exitCode === SIDECAR_EXIT_OK
        ? "ok"
        : result.exitCode === SIDECAR_EXIT_PARTIAL
          ? "partial"
          : "failed";
    return {
      status,
      pages: indexPages(parsed.pages),
      diagnostics: parsed.diagnostics,
      stderr: result.stderr,
      ...(status === "failed" ? { workDir: outDir } : {}),
    };
  } finally {
    release();
    // 成功、部分成功与取消的批都清掉临时目录：前两者的成果已在内存里，
    // 取消意味着用户不要中间产物。失败与超时的批保留（result.workDir
    // 指向它），临时目录由操作系统回收。
    if (status === "ok" || status === "partial" || status === "aborted") {
      await cleanupScanWorkDir(outDir);
    }
  }
}

/** 清理侧车临时目录（成功/部分成功/取消的批在 finally 里调用；失败与
 *  超时的批保留供排障，由操作系统回收临时目录）。 */
export async function cleanupScanWorkDir(outDir: string): Promise<void> {
  try {
    await removePath(outDir);
  } catch (e) {
    safeDebug("[Z-Transplit] ScanSidecarClient: cleanup failed: " + e);
  }
}

/** 测试与调试用：侧车信号量当前占用数。 */
export function sidecarConcurrencyInUse(): number {
  return (SIDECAR_SEMAPHORE as any).running as number;
}

export type { SidecarDiagnostics, SidecarPageResult };
