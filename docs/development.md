# 开发文档

面向贡献者的架构说明与构建、质量门控、测试、发布流程。用户向说明见
[README](../README.md) / [README.zh-CN](../README.zh-CN.md)。

## 架构

```
src/
├── index.ts / addon.ts / hooks.ts     插件入口（bootstrap 生命周期）
├── modules/                           UI 注册：条目面板 section、文献列表右键菜单
├── ui/                                原生 DOM 面板：划词翻译面板、双语对照控制条
├── core/
│   ├── translation/                  翻译引擎适配、AI 提示词模板、内容寻址缓存
│   ├── pdf/                           保排版全文翻译流水线
│   │   ├── OpenDataLoaderPdfClient.ts  本地 JVM（jar）进程封装
│   │   ├── ai/providerPresets.ts   AI 服务商预设表（面板镜像同内容）
│   │   ├── ai/connectionTest.ts    AI「测试连接」：最小请求 + 结果分类
│   │   ├── JavaRuntimeManager.ts      托管 JRE：缺失时自动下载便携版（官方 API 取校验和 + 国内镜像取件 + 官方兜底、SHA-256 校验复用、暂存目录原子安装、损坏自愈）
│   │   ├── javaLocator.ts             跨平台定位 java（JAVA_HOME → 各平台真实安装位置枚举 → PATH）
│   │   ├── translation/                版式解析 → 逐段翻译 → 重排渲染 → 译文入库
│   │   └── splitview/                  分屏 Tab：浏览器装载、同步、清理
│   ├── pdf/sdt/                       Zotero 10 阅读模式（SDT）双语插入视图
│   └── readAloud/                     句级朗读（PDF 文本层 / 双语块定位）
├── utils/                             prefs / locale / logger / abort 等公共件
└── typings/                           bundle 注入的全局声明（global.d.ts）

addon/
├── manifest.json / bootstrap.js / prefs.js
├── content/                           设置面板（xhtml + js + css）、图标
├── core/pdf/lib/                      运行期 jar（PDF 解析后端）
└── locale/                            en-US / zh-CN 三份 Fluent 文案
```

生命周期要点：

- `hooks.onStartup` 依次注册条目面板 section、阅读器右键菜单、文献列表右键菜单，
  失败只降级不阻断；`_globalThis.addon.data.initialized` 做进程内幂等。
- Fluent 本地化由 `initLocale()` 在进程内创建 `Localization` 实例，`getString()`
  走 `formatMessagesSync`；消息 id 在源码里不带 `ztransplit-` 前缀，构建时由
  scaffold 加（见 `zotero-plugin.config.ts` 的 `build.fluent`）。
- 设置面板在 `bootstrap.js#startup` 里注册（唯一带完整 Zotero/Services 作用域的文件），
  这样即使 bundle 起不来，面板仍然可达。
- 偏好默认值统一声明在 `addon/prefs.js`，代码通过 `src/utils/prefs.ts` 的
  `getPref` / `getPrefDynamic` 读取；注意 `Zotero.Prefs.get(key, global)` 的第二参是
  「key 是否已是全路径」，传 true 才是读用户值。

## 构建

```bash
npm install
npm run dev          # zotero-plugin serve：启动 Zotero + 热重载
npm run build        # tsc --noEmit + zotero-plugin build → .scaffold/build/z-transplit.xpi
```

要求 Node.js ≥ 22.8（`zotero-plugin-scaffold@0.8` 的 engines 约束）。
jar 更新后必须跑 `npm run check:jar`（与 `PROVENANCE.json` 的 sha256 对账）。

## 发布

变更日志与发布说明的约定：

- CHANGELOG.md 与 GitHub Release 说明一律使用纯英文。发布说明面向全部用户，
  界面文案已由 Fluent 语言包按 Zotero 语言切换，发布说明不再做本地化。
- 引用代码里的原始字面量（例如正则匹配的中文错误文本）可保留原文，其余
  行文必须是英文。
- 功能与修复提交在 CHANGELOG.md 顶部维护 `## [Unreleased]` 节（英文，
  Keep a Changelog 的 Added / Changed / Fixed / Removed 分节）；发布时把这个
  标题改成 `[x.y.z] - YYYY-MM-DD`，再同步 package.json 的 `version` 并打
  `vX.Y.Z` 标签。只记用户可见的改动，内部开发工具（真机测试台、脚本）不进
  发布说明。
- `zotero-plugin.config.ts` 已把 `release.changelog` 配置为
  `node scripts/release-notes.mjs`：走 `npx zotero-plugin release`（需要
  GITHUB_TOKEN）时，GitHub Release 说明自动取自 CHANGELOG.md 当前版本段落，
  不会用中文提交信息生成。手工发布时同样以 CHANGELOG.md 对应段落为正文。
  该脚本按 package.json 的版本号取段，`## [Unreleased]` 在版本号改动前不会被
  取走。
- 推送 `v*` 标签后由 CI（`.github/workflows/ci.yml` 的 release 任务）自动
  完成发布：门禁通过 → 构建精简版与完整版 XPI → `scripts/make-update-
  manifests.mjs` 生成自动更新清单 → 创建 GitHub Release 并上传 → 把清单
  同步到 `release` 标签预发布。手工发布必须手工补做最后一步——Zotero 的
  updateURL 指向 `release` 标签上的清单，忘了同步就是 1.9.0–1.12.2 自动
  更新失效五个版本的原因。日常推送与 PR 由同一工作流的 test 任务跑全量
  门禁，不需要本地先跑一遍再推。

外部 issue 的处理节奏（2026-10 起的既定做法）：先在 issue 下回复已收到，
说明将验证；然后本地复现——issue 描述与实际问题可能不一致，先复现再动手；
修复与测试后真机验证，发布；最后把结果回复到原 issue 并关闭。回复宜简短，
抓症状与结论，不堆测量细节；复现中顺带发现的问题留作后续观察。

### 原文删除器 jar（ztransplit-region-text-remover）

`src/core/pdf/lib/ztransplit-region-text-remover.jar` 由本仓库自有 Java 源构建
（源码在 `java/region-text-remover/src/`，依赖 pdfbox/fontbox/commons-logging
在 `java/region-text-remover/lib/`），用于「翻译并分屏」时把已翻译段落的
原文从页面内容流中真正删除（替代白色遮罩；表单内部文字保留由遮罩兜底）。
修改 Java 源后重新构建并更新溯源清单：

```bash
node scripts/build-region-text-remover.cjs   # 编译 → fat jar → 更新 PROVENANCE
npm run check:jar                            # 对账（同时校验 ODL jar 与本 jar）
```

要求 PATH 上有 JDK 17+。管线侧接入与回退语义见
`src/core/pdf/OriginalTextRemovalClient.ts` 头注释；
可行性验证数据见 `prototype/region-text-remover/README.md`。

### 扫描页识别侧车（addon/scan-sidecar/sidecar.py）

扫描件与乱码文本层页的识别在插件外的一个 Python 侧车里跑（版面 + 行级文字 +
公式 + 表格，全部 CPU 可跑的小模型），插件只认 JSON 契约
（`src/core/pdf/scan/sidecarProtocol.ts`），换引擎不用改插件。侧车脚本随插件
分发（XPI 里带 `addon/scan-sidecar/`），用户不需要自己找脚本；一键安装见下
一节。本地联调（高级用户自己搭环境时）：

```bash
pip install -r addon/scan-sidecar/requirements.txt
python addon/scan-sidecar/sidecar.py --pdf 样本.pdf --pages 1-5 --out workdir --dpi 200
# workdir/result.json 即插件读取的批次结果；stderr 每行一个 JSON 诊断
```

`--selftest` 只构建识别引擎并退出（首次运行会下载模型权重），不认页面。一键
安装用它把"翻译到一半才卡在模型下载"提前到安装阶段暴露。诊断与结果分流：
stderr 每行一个 JSON 诊断，stdout 只放结果与自检的 JSON 行。

**每页跑两遍 OCR，这是现成最大的速度杠杆。** `recognize_page` 先调
`ocr.predict()`（独立的 `PaddleOCR`，行框加文字，渲染器靠行高估字号，所以这一遍
不能省），再调 `structure.predict()`（`PP-StructureV3`，版面加结构内 OCR）。轻量档
下两遍用的是同一批 PP-OCRv6_small 模型，等于同一页的文字识别做了两次。实测同样
6 个中文扫描页：轻量档 207 秒（含进程启动与模型加载），而 Indra OCR 一遍
（检测 + 识别 + 阅读顺序）只要约 1.4 秒——差约 150 倍里，一部分来自模型本身，
一部分就来自这一遍重复。这是代码层面的事，与换模型无关，记下来备查。

然后在设置 → PDF 分屏翻译 →「识别侧车命令」填完整命令行（带空格的路径加引号），
对一篇纯扫描 PDF 执行「翻译全文」即可走通全链路。侧车的纯函数（页码解析、框
归一、覆盖率并集）已用 Python 直接冒烟验证；模型调用部分需在装好依赖的机器上
按上面的命令验证。管线语义：路由决策
（`scan/routePages.ts`，纯函数）、逐页分类（`scan/pageClassification.ts`）、
分批与断点账目（`scan/scanBatchPlan.ts`、`scan/ScanPipeline.ts`）、产出合并
（`scan/mergeScannedAssemblies.ts`）均有纯函数单测覆盖。表格结构还原在插件侧
完成：侧车给出的表格 HTML 由 `scan/htmlTable.ts`（纯函数，不依赖 DOM 的引号
感知扫描器）解析成行/单元格，含 colspan/rowspan 与网格列起点，单元格框按
表格区域均分近似（HTML 不带坐标）；解析失败整表退回只登记区域。文档级聚合
在 `scan/scanDocumentAggregate.ts`：识别页的正文进 `filteredText`、标题与
表格进 `filteredMarkdown`（表格渲染与数字路径共享 `core/pdf/tableMarkdown.ts`），
表格/公式/图区进 `allXxx`；数字页的聚合按页界原样保留、只替换被识别页的
位置，因此混合文档不丢标题层级。页界记账由 `OpenDataLoaderJsonAdapter` 产出
（纯文本与 Markdown 各一套，收集点不同必须分别记）。

#### 扫描件的真机联调

纯函数与编排已被单测覆盖，但**没有任何测试真的启动过 Python 侧车**——管道
调用、模型权重下载、`--selftest` 构造引擎这三件事只在真机上验过。联调顺序：

```bash
node scripts/qa/real-machine.mjs boot
# 解释器这关先确认：应返回 ready 与一个绝对路径
node scripts/qa/real-machine.mjs send pyStatus
node scripts/qa/real-machine.mjs send envStatus
# 一键安装（几百兆，弱网十几分钟）：装解释器依赖、下模型权重、跑 selftest、
# 写安装标记并把命令回填进 pdfParser.scan.sidecarPath
node scripts/qa/real-machine.mjs send sidecarInstall
node scripts/qa/real-machine.mjs send envStatus      # 应变为就绪且已回填命令
# 对扫描件夹具跑整条管线
node scripts/qa/real-machine.mjs send installPdf D:\github_code\z-transplit\scripts\qa\fixtures\scanned-sample.pdf
node scripts/qa/real-machine.mjs send pipelineStart
node scripts/qa/real-machine.mjs send translated
```

要盯的观测点：进度行的 `scan-progress-start` / `scan-progress-retry` /
`scan-progress-batch` / `scan-progress-summary`；数据目录
`ztransplit/scan-state/<附件 id>/` 下的逐页 JSON 与 `run-manifest.json`；失败时
侧车的临时目录会保留（`ScanSidecarClient.ts` 只在失败时不删），里面的
`result.json` 与 stderr 诊断是定位依据。

`scanned-degraded.pdf` 走的是同一条链（`needsOcr` 对 scanned 与 degraded 一视
同仁），区别只在分类那一行的计数：它用来验证「有文本层但是乱码」的页确实被
送去识别，而不是当成数字页直接机器翻译。

#### 扫描件链路的真机试装结果（2026-11-19）

第一次完整试装（Windows + Python 3.13 + Zotero 10.0.8 隔离 profile）连撞四个
问题，前三个已修，第四个仍未解。按撞到的顺序记，免得下次从头查：

1. **`requirements.txt` 装得出、跑不起。** 只写 `paddleocr` 时 pip 全部成功，
   但 `--selftest` 过不去。缺两项：`paddlex[ocr]`（paddleocr 只带 `ocr-core`
   子集，不含 PP-StructureV3 要的全量附加依赖，缺的是 einops、ftfy、
   premailer、sentencepiece、tiktoken）和 `paddlepaddle` 本身（paddlex 的 151
   个 extra 里没有一个声明推理引擎）。已补进 requirements.txt。

2. **状态查询读错偏好分支。** `Zotero.Prefs.get` 的第二个参数是分支，漏掉它读
   的是另一个分支、拿回来恒为 undefined。安装五步全部成功、偏好也确实写进去
   了，`envStatus` 却一直报「命令未回填」，`ready` 永远是 false。已改用
   `src/utils/prefs.ts` 的 `getPref`；测试桩也改成忠实于真机语义（不带分支
   参数就返回空），并补了「四步全齐时 ready 为真」的正面断言——此前只有断言
   false 的各种形状，这类缺陷照样全绿。

3. **侧车把 PIL 图像传给引擎，被静默忽略。** PaddleX 3.x 的 `predict` 只收
   `numpy.ndarray` 或文件路径；传 PIL 图像不抛异常，只打一条
   "Not supported input data type! ... So has been ignored" 然后跳过整页。
   结果是每页 lines/tables/figures 全空、coverage 0，而侧车报告
   "recognized N page(s)"。已转成 numpy 数组，并补了「这一页什么都没认到」
   的显式告警——加上它之后第 4 个问题才立刻可见。

4. **仍未解：oneDNN 的 PIR 属性转换在 Comet Lake CPU 上不实现。** 修完前三个
   之后引擎真的开始推理，随即在文字检测模型上报
   `NotImplementedError: (Unimplemented) ConvertPirAttribute2RuntimeAttribute
   not support [pir::ArrayAttribute<pir::DoubleAttribute>]`（
   `paddle/fluid/framework/new_executor/instruction/onednn/onednn_instruction.cc`）。
   试过且无效：`FLAGS_use_mkldnn=false`、`FLAGS_enable_pir_api=0`、
   升级 paddlepaddle（3.3.1 已是 PyPI 最新）。机器是 i7-10510U（有 AVX2、
   无 AVX-512）。PaddleX 的 runner 在 `run_mode` 不含 mkldnn 时本应调
   `disable_mkldnn`，说明融合发生在新执行器的 PIR 阶段，绕不开。
   **结论：识别链路在本机跑不通，卡在框架层，不是插件代码问题。** 换一台
   CPU（有 AVX-512）或等 paddle 修这个转换再验。
   （2026-11-23 更新：已定位到框架层缺陷并有兼容解法，见下一节；本条保留
   原记录，两个"试过且无效"的原因也在下一节里讲清楚了。）

前三个修复都有单测；第四个的复现步骤就是上面那条最小命令，见
`addon/scan-sidecar/requirements.txt` 顶部注释里的版本记录。

#### oneDNN 缺陷的定位与兼容模式（2026-11-23）

第四个问题这次查到底了，而且比预想的深：关掉 mkldnn 只是第一层，下面还
压着三个从来没跑过的代码路径。侧车只把异常消息留在 diagnostics 里、堆栈
丢掉，手动复跑（同参数直接调 `sidecar.py`）才拿到完整堆栈，指向 PaddleX
的 `paddle_static` runner：

```
text_detection/predictor.py: process → runner(x=x)
paddle_static/runner.py: __call__ → self.predictor.run()
NotImplementedError: (Unimplemented) ConvertPirAttribute2RuntimeAttribute
  not support [pir::ArrayAttribute<pir::DoubleAttribute>]
```

即 oneDNN 融合指令把 PIR 属性转成运行时属性时撞到未实现的类型。翻
PaddleX 源码（`paddlex/inference/models/runners/paddle_static/runner.py`
的 CPU 分支）找到两个开关，在本机逐一实测：

| 手段 | 结果 |
|---|---|
| 缺省（mkldnn + 新 IR） | 失败（上面这个错） |
| `engine_config={"enable_new_ir": False}` | **同样失败**——runner 无条件调 `enable_new_executor()`，新执行器仍把程序转成 PIR |
| `enable_mkldnn=False`（run_mode 落到 paddle） | 识别管线**通过**（同页 28 行文字）；结构管线在全尺寸图上**段错误**，见下 |

关新 IR 无效，解释了 2026-11-19 那轮 `FLAGS_enable_pir_api=0` 为何没用：
runner 显式 `config.enable_new_ir(默认 True)` 会覆盖全局环境变量，而执行器
照旧转 PIR。`enable_mkldnn=False` 是两条管线共有的公共参数
（`paddleocr/_common_args.py` 认它，CPU 上把 `run_mode` 置成 `paddle`）。

**第二层：兼容模式下结构管线跑大图会段错误。** 硬崩，接不住也兜不了。
faulthandler 的栈显示崩在 `structure.predict()` 里文字检测模型的
`predictor.run()`——不是模型加载（"Creating model" 只是崩溃前最后的输出，
为此绕了一圈才确认）。本机实测：200 DPI 的 A4 页（1653x2339）四次全崩；
半分辨率 826x1169、0.6 档 991x1403、0.75 档 1239x1754 均正常。识别管线
（产出文字行的那条）不受尺寸影响，全尺寸正常。所以兼容模式下只缩放结构
阶段的输入：长边收到 1600 以内（`COMPAT_STRUCTURE_MAX_SIDE`，低于已知能跑
的最高档、离崩溃档有馀量），版面块坐标乘系数映回全尺寸，与文字行框同空间，
"行归块"与覆盖率计算都不用改。单线程也崩，所以不是线程超订的问题。

**第三层：结果提取整条路都是按错的 schema 写的。** mkldnn 缺陷修好之前，
predict 先抛异常，提取代码从来没在真机上跑过。兼容模式一通，连曝三处：

1. `_result_payload` 优先取结果对象的 `.json` 属性，而 PaddleX 3.x 的
   `.json` 多包一层（`{"res": {...}}`）——字段全在读不到的那一层。结果
   对象本身就是字典（OCRResult、结构结果都是），字段在顶层。
2. 版面块在 3.x 是 `LayoutBlock` 对象，字段是属性 `label`/`bbox`/`content`；
   代码找的是字典键 `block_label`/`block_bbox`/`block_content`（2.x 形状）。
3. `rec_boxes` 是 numpy 数组（四边形点列），`_as_bbox` 只认 list/tuple——
   28 个文字行全部因取不到框被丢弃，输出只剩版面块的内容。

外加第四个：PIL 经 `np.asarray` 得到的数组可能只读，而
`ascontiguousarray` 对已连续的数组原样返回；结构管线某些分支要就地写输入图
（给区域涂白），只读数组会让它在 predict 里报 "assignment destination is
read-only"——只有带这类区域的页面会走到那条分支（用 formula-dense 渲染页
才发现）。

修复分四层：

1. **自检真跑推理。** 原来的 `--selftest` 只建引擎——缺陷在 predict 时才炸
   （实测：两条管线都构造成功，第一次 predict 就抛
   NotImplementedError），所以"引擎建起来了"证明不了计算路径可用。现在自检用
   一张合成小图（PIL 画三行字）穿过 ocr 与 structure 两条 `predict`，撞上签名
   就换兼容模式重建再探，输出里报实际生效的模式
   （`{"selftest": "ok", ..., "inference": "no-mkldnn"}`）。
2. **安装记录模式，运行时直接可用。** sidecarEnv 把自检报出的模式写进
   `env.json`；侧车进程启动时读同目录的这个文件，按可用模式建引擎。兼容
   模式首次会多下一套模型文件（mkldnn 与普通 inference 格式各一套），这笔
   下载发生在安装阶段，由自检阶段的进度文案覆盖。
3. **运行时兜底用自重启，不用进程内重建。** 进程内重建其实能活（实测：
   两条管线都跑过失败的 predict 之后再建，单独失败、双双失败四种组合都正
   常——一度误判成"重建必崩"，白绕一圈）——但一个侧车进程就是一个批次，
   标记缺失或过期时每批都要重新发现一次：首页先失败一轮，几百兆模型白加载
   一遍。所以兜底改成：把模式写回 env.json，以兼容模式重启本进程重跑整批
   （子进程方式，父进程守着出口码；`execv` 在 Windows 上换进程映像的语义
   与插件"按 PID 等待、按同一根管道收输出"的约定不好论证）。后续批次直接
   读标记走兼容模式，发现成本只付一次。设置面板的状态行在兼容模式下会说
   明"识别速度略慢"——降级要说出来。
4. **批次超时默认值 600 秒调到 1800 秒。** 实测本机兼容模式一个两页批次要
   682 秒：每批都是新进程，先建两套引擎（约三分钟），再逐页识别（每页约四
   分钟，没有 mkldnn 加速）。600 秒连两页都装不下，真机上就是这样超时被杀、
   最后报出"识别环境未就绪"的误导错误。偏好上限本就是 3600，默认给到半小时；
   超时的批仍按失败记账，不影响已完成的批次。

真机复验（QA 实例，2026-11-23）：一键安装完成、自检报
`inference: no-mkldnn`、`inferenceMode` 透出到状态查询；本地另验直连兼容
模式（28+5 行、公式块 LaTeX 正确取出）、无标记自重启路径（首页触发 → 重启 →
子进程跑完）、兼容模式结构阶段缩放后版面块正常。**但整条流水线在真机上仍然
产出 0 行**——原因不在这四层里，见下一节。

#### 真根因：插件把侧车的线段全丢了（2026-11-23 深夜）

上面四层修完之后，真机上跑扫描件：批次 `status=ok`、退出码 0、`result.json`
有效、`warnings` 为空，可持久化下来的每页都是 `lines=0`、`coverage=0.3003`
（覆盖率不为 0，因为版面区域照常算进去）。侧车明明在 stderr 打了
`{"level": "done", "message": "recognized 2 page(s)"}`。

用一层包装脚本把侧车的完整输出与环境变量落盘（临时目录，不进仓库）才看清：
侧车自己的 `result.json` 里第 1 页有 **28 条** lines、第 2 页 5 条，
`rec_texts` 正常、图像统计正常（min 17 / max 255 / mean 247.9）、推理模式
确实是 `no-mkldnn`。**侧车从头到尾都是对的。**

问题在插件侧：`sidecarProtocol.ts` 的 `toPixelBox` 只认
`{x0, y0, x1, y1}` 对象，而侧车的 `_as_bbox` 产出的是扁平数组
`[x0, y0, x1, y1]`。于是每条线都过不了"有框"这一关被静默丢弃——公式、表格、
图区共用一个归一化函数，一并全丢。覆盖率仍由版面区域算出，所以页面看起来
"认到了一些东西但没有文字"，没有任何 warning。

单测从来没抓住它：`sidecarProtocol.test.ts` 的夹具一律用对象形状，而真实
侧车从来只发数组形状。**契约两头各写一半，测试只覆盖了自己那一半**——这类
缺陷只有拿真实产出喂进来才会暴露（同一类错误 Python 侧也犯过一次：`_as_bbox`
不认 ndarray，28 行全丢，见上一节第 3 条）。

修法：`toPixelBox` 同时认数组与对象，并认四边形点列（PaddleX 的
`dt_polys` / `rec_boxes` 原生形状，与 Python 侧对齐）；回归测试改用侧车的
真实形状（数组、点列、数组与对象混用、长度不对的数组整条丢弃）。拿真机那份
`result.json` 走完整条转换链验证：第 1 页 28 行 → 15 个文本块 → 15 段，
第 2 页 5 行 → 3 段（此前是 0/0）。

真机复验（QA 实例，修复后重跑）：`envStatus` 就绪、自检报
`modelDir: <数据目录>/ztransplit/scan-sidecar/models`、模型确实从该目录加载
（侧车 stderr 里的模型路径就是新目录）；扫描件跑整条流水线，两个批次
（200 DPI 首批 + 300 DPI 可疑页重试）都 `status=ok`，断点落盘第 1 页
**28 行**、第 2 页 **5 行**（修复前两次运行都是 0 行），最终产出译文附件
`Translated (zh-CN) · qa-sample`，PDF 里的文字就是认出并译好的内容
（如「《阅读与大脑》」「我们得出结论，结构化阅读练习能够提高阅读理解得分……」）。
中间还排除过一次误判：一度以为重试批的 `runBatch` 不返回是插件卡住，实际是
QA 实例自身消失了（进程命令行里没有 `-profile`），重跑后重试批正常返回。

教训（已写进代码注释）：**跨进程契约的测试夹具必须来自真实产出**。手写夹具
会把自己猜的形状钉成契约，而猜错的那一半永远测不到。

### 模型权重的归属目录

PaddleX 默认把模型缓放在用户主目录 `~/.paddlex/official_models`（约 1.86 GB）：
插件既不拥有也清不掉——移除识别环境后它留在机器上，搬 Zotero 数据目录不带它，
同一台机器上别的 PaddleX 用户还共享这一份。侧车现在在 import paddlex 之前把
`PADDLE_PDX_CACHE_HOME` 指到脚本同级的 `models/`（即数据目录下
`ztransplit/scan-sidecar/models/`）：整个识别栈（脚本、环境标记、权重）跟着
数据目录走，"移除识别环境"一次清干净。`--selftest` 的输出里带 `modelDir`，
装完就能看到落在哪。

模型档位（2026-11-23 实测，体积取自模型托管站的真实下载大小）：

| 组件 | 缺省 | 体积 | 更小替代 | 结论 |
|---|---|---|---|---|
| 公式识别 | PP-FormulaNet_plus-L | 697 MB | plus-S 247 MB | **不可用**：6 条公式 A/B，S 档 LaTeX 损坏（`\int` 认成 `int`、`\log` 变 `\mathrm{l o g}`、下标丢失） |
| 版面检测 | PP-DocLayout_plus-L | 124 MB | PP-DocLayout-M 22 MB | 可行：文字行数一致（28/5），块粒度 15→10 |
| 结构内 OCR 检测 | PP-OCRv5_server_det | 84 MB | PP-OCRv5_mobile_det 4 MB | 可行：块内容仍正确 |
| 行级 OCR（产出正文） | PP-OCRv6_medium | 132 MB | PP-OCRv5_mobile 11 MB | 英文文档实测零损失（28 行同文）；mobile 的识别模型只有英文，中文/日文会坏 |
| 表格（结构 + 单元格） | SLANet_plus + RT-DETR-L×2 | 253 MB | 无更小档，只能整个关 | `use_table_recognition=False` 时该子管线不构建 |
| 区域检测 | PP-DocBlockLayout | 123 MB | 无更小档 | 锁死 |

结论：**没有"更强又更小"的档位**——小档一律更弱，公式档位的差距已到不可用。
默认保持准确档；真正的体积杠杆是公式（697 MB）与表格（253 MB）两个整功能
开关，以及行级 OCR 换 mobile（仅英文文档，省 121 MB）。精简栈实测快约 26%
（502 秒对 682 秒）。

> 这段的「默认保持准确档」当天就被推翻，次日改为缺省 light，公式功能更在
> 2026-11-25 因 500 MB 上限整个去掉。保留原文是为了记住推理链：先证明没有
> 「更强又更小」，才有理由做功能级开关，最后才落到体积硬约束。精确档本身已在同日
> 整个删除，改为远程档，见「精确档的处置」一节。

### 模型档位 light（2026-11-24 实现并实测，同日改为缺省档）

上面的结论落地成设置页的「模型档位」下拉：`accurate`（约 1.86 GB）
与 `light`（每个模型 100 MB 以内）。侧车 `--models` 接档位，插件从
`pdfParser.scan.models` 读出来透传；档位写进 `--selftest` 输出的 `modelTier`，
也写进每批 result.json 的 `diagnostics.modelTier`（批次成功后 result.json 会被
删掉，插件侧只有 diagnostics 这一条路留得下档位）。

> accurate 档当时约 1.86 GB、12 个模型、带公式识别。2026-11-25 加了 500 MB
> 上限后公式模型被去掉，变成 11 个模型、约 1150 MB，见后面
> 「两条硬约束落地」一节。本节其余结论（缺省 light、三处缺省一致、切换档位
> 不重装）不变。精确档已于同日整个删除，改为远程档，见「精确档的处置」一节。

**缺省是 light**（2026-11-24 定）。理由是安装成本：一键安装的自检只按当前档位
预热模型（`sidecarEnv.ts` 的 `scanModelTier()` 喂给 `--selftest`），选 light
时一次只下约 52 MB，选 accurate 则约 1.15 GB。两档都完整支持扫描件——版面检测与
行级文字一直在跑，差别在表格是「可聚合的行列结构」还是「按源 PDF 原图保留」，
以及版面块粒度（公式在两档都按原图保留）。缺省值在三处保持一致：
`addon/prefs.js` 的偏好声明、`ScanSidecarClient.ts` 的 `DEFAULT_MODEL_TIER`、
`sidecar.py` 的 `MODELS_DEFAULT`；插件每次调用都显式传 `--models`，侧车那个缺省
只对手动调侧车的人生效。测试对这三处都有断言（`sidecarEnv.test.ts` 查自检 argv
里的 `--models`，`ScanSidecarClient.test.ts` 查批次 argv 里的 `--models`）。

切换档位不重装：新档位的模型在下一次识别时按需下载，旧档位的权重仍留在磁盘
上，点「修复（重装）…」清掉重装（`discardSidecarEnv` 删整个侧车目录，
`models/` 就在其中）。

`light` 只下载三个模型，权重合计实测 51.8 MB。accurate 档的 12 个模型与对应关系
（体积同为 `models/` 实测；2026-11-25 起公式那一行已从档位中移除）：

| 组件 | accurate | light | light 磁盘实测 |
|---|---|---|---|
| 版面检测 | PP-DocLayout_plus-L 125 MB | PP-DocLayout-M | 22.7 MB |
| 结构内文字检测 | PP-OCRv5_server_det 85 MB | PP-OCRv6_small_det | 9.6 MB |
| 结构内文字识别 | PP-OCRv5_server_rec 82 MB | PP-OCRv6_small_rec | 20.5 MB |
| 表格结构 | SLANeXt_wired 349 MB + SLANet_plus 8 MB | 整条关掉 | — |
| 表格单元格检测 | RT-DETR-L_wired / wireless 各 124 MB | 整条关掉 | — |
| 公式 | PP-FormulaNet_plus-L 702 MB | 整条关掉 | — |
| 区域检测 | PP-DocBlockLayout 124 MB | 整条关掉 | — |
| 表格分类 | PP-LCNet_x1_0_table_cls 7 MB | 整条关掉 | — |
| 行级文字（产出正文） | PP-OCRv6_medium_det 60 MB + rec 74 MB | 换上表两个 small | 30.1 MB |

accurate 合计 1859 MB，light 合计 52.7 MB。

同一张扫描页实测：文字行数与文字内容和 accurate **完全一致**（28 行同文），
结构 + OCR 从 353 秒降到 51 秒（快约 7 倍）。代价是公式、表格、区域检测三个
子管线整个关掉（100 MB 以内无可用模型，见上表），版面块粒度 15 块变 10 块。

两个实现上的坑，都已在代码注释与测试里钉住：

1. **两条管线的构造参数不能合成一套**。`use_formula_recognition` /
   `use_table_recognition` / `use_region_detection` 与 `layout_detection_model_name`
   只有 `PPStructureV3` 认，行级 `PaddleOCR` 见到未知参数直接以
   "Unknown argument" 失败——合成一套同时喂两条管线，自检第一步就挂（真机实测）。
   因此 `sidecar.py` 提供 `_structure_model_kwargs` / `_ocr_model_kwargs` 两个函数。
2. **`PP-OCRv6` 的 small 档优于同尺寸的 v5 mobile 档**：识别模型按语言分型号，
   mobile 的识别模型只有英文，中文会坏；v6 small 的识别模型覆盖中文与拉丁语系。

#### 更小候选的排查（2026-11-24，全部 300 个官方模型逐个体积 + 多页 A/B）

把 `paddlex/inference/utils/official_models.py` 的 `ALL_MODELS`（300 个）逐个
HEAD 模型托管站拿到真实体积，再对两个"还能再小一档"的候选做多页 A/B。结论是
**都没有采用**，记录如下备查：

| 维度 | 轻量档现用 | 更小候选 | 多页 A/B 结论 |
|---|---|---|---|
| 版面检测 | PP-DocLayout-M 22.7 MB | PP-DocLayout-S 4.9 MB | 不可替：6 个扫描页里 5 页块数减半（2→1、5→2），且标签常认错——M 判 `paragraph_title` 的页 S 一律判 `doc_title`，第 16 页幻灯片 M 判 `image` 而 S 判 `doc_title`；只快 1.3 倍（77.7 秒对 59.7 秒） |
| 文字检测+识别 | PP-OCRv6_small 30.0 MB | PP-OCRv6_tiny 6.3 MB | 不可替：快 2.34 倍（113.7 秒对 48.6 秒），但错得厉害——第 31 页「在人工智能时代的科学研究」认成「C面」，第 41 页 "Generative Pretrained Transformer" 认成 "Generaiv reraina T nsfome"，第 7 页凭空多出「COEE」 |
| 公式 | 整条关掉 | 最小可用 PP-FormulaNet-S 223.6 MB；LaTeX_OCR_rec 98.9 MB 在真实公式图上崩 | 100 MB 以内无解（全套公式模型：LaTeX_OCR_rec 98.9、PP-FormulaNet-S 223.6、plus-S 247.6、plus-M 591.7、L 694.6、plus-L 697.6、UniMERNet 1564） |
| 表格单元格检测 | 整条关掉 | RT-DETR-L_wired / wireless 各 123.9 MB | 官方只有这一档，100 MB 以内无解 |
| 表格结构识别 | 整条关掉 | SLANet_plus 7.6 MB | 有小的，但缺单元格检测配不上，单开没用 |
| 区域检测 | 整条关掉 | PP-DocBlockLayout 123.9 MB | 官方只有这一档，且侧车不消费其输出 |

单页 A/B 曾让 tiny 看起来很理想（同页 8 行、文本只差一个右引号），换成 6 个
扫描页就翻了——**单页结论不能当结论**，这也是本节全部按多页记的原因。

#### 真机验证（2026-11-24，QA 实例 + 56 页扫描样本）

- `--selftest --models light` 退出码 0，输出 `modelTier: light`；
- 整条流水线（`pipelineStart`）跑通：侧车进程命令行为
  `sidecar.py --pdf … --pages 7,11,16,31,41,56 --dpi 200 --models light`，
  首批 `status=ok`，stderr 里出现 `PP-OCRv6_small_det`（即轻量档模型真的在加载）；
- 6 个扫描页共认出 54 行、2 个图区、0 公式、0 表格——与档位的取舍一致；
- 隔一轮重跑，逐页行数与覆盖率逐一相同（2/2/18/1/18/13 行，覆盖率
  0.03/0.072/0.794/0.071/0.402/0.33），结果可复现；
- 覆盖率偏低的页照旧触发 300 dpi 重试批（`batch-0000-retry.json`，`status=ok`）。
- **端到端产出译文**：整条流水线跑完，数据目录下生成
  `Translated_qa-sample.pdf`（56 页，全文 7423 个汉字，52 页中文超过 20 字）。
  6 个扫描页认出的文字全部以中文出现在译文里，例如第 16 页的
  「单页幻灯片中的深度学习 / 全连接前馈神经网络 / 多种卷积神经网络（CNN）/
  循环神经网络（RNN）」、第 11 页的「人工智能技术的发展与进化」。
  翻译缓存落 463 条，整篇运行成功后检查点按设计清空。
- accurate 档回归：同一份侧车跑 `--selftest --models accurate` 同样退出码 0，
  日志里 12 个 accurate 模型逐一构造（含表格子管线的 SLANeXt_wired / SLANet_plus /
  RT-DETR-L 两个与公式的 PP-FormulaNet_plus-L），随后照旧撞 oneDNN 缺陷并自动
  换兼容模式探通——参数拆成两套没有影响完整档。
- **缺省档位复验（同日，改为缺省后重跑）**：`sidecar.py --selftest` 不带
  `--models`，退出码 0，自检输出 `models light tier`，且只构造
  PP-DocLayout-M / PP-OCRv6_small_det / PP-OCRv6_small_rec 三个——也就是新装
  一台机器走完一键安装，落地的就是约 52 MB 的轻量档。同时 `--models accurate`
  复跑退出码 0，完整档没有被这次改动破坏。

> 这两条里的「12 个 accurate 模型」「53 MB 的轻量档」是 2026-11-24 的数。
> 2026-11-25 去掉公式模型后，accurate 是 11 个模型、约 1150 MB，轻量档权重
> 合计 51.8 MB。accurate 档已于同日整个删除，改为远程档，见「精确档的处置」一节。

上面这批真机记录同时是「轻量档支持扫描件」的证据：56 页扫描样本端到端跑通，
6 个扫描页 54 行文字全部以中文进译文。设置页的档位说明据此写明两档都完整支持
扫描件，差别在表格的处理方式与版面块粒度（公式在两档都按原图保留）。

这一轮还记下一个与档位无关的既有问题：批量翻译在这篇文档上全部失败——
stepfun 模型对批量请求回的 JSON 被截断（`parseJsonFromMarkdown` 报
`unterminated string`，断在 3.5 千到 1.1 万字符处），每个批次块走完 4 次重试
都不合规，最后靠逐段兜底把 463 段全部译出（整篇因此花了一小时）。
另有一处模型行为问题：默认提示词把 `{{text}}` 放在指令行之前，模型有时把
`Output ONLY the translated text — no explanations, no notes.` 这些指令行
也当正文译进了译文（第 16、41 页可见）。两者都不在本次改动范围内，记录备查。

#### 公式与表格：不需要模型，需要的是别再毁掉它们（2026-11-24）

用户反馈 1.86 GB 不可接受之后重查了一遍，结论分两层。

**第一层：更小的公式/表格模型基本不存在。** 把官方清单全部 300 个模型逐个体积
量过之后，公式侧全套七个（LaTeX_OCR_rec 98.9、PP-FormulaNet-S 223.6、
plus-S 247.6、plus-M 591.7、L 694.6、plus-L 697.6、UniMERNet 1564）里只有
LaTeX_OCR_rec 压进 100 MB，而它在真实公式图上直接崩；表格单元格检测官方只有
RT-DETR-L_wired / wireless 一档，各 123.9 MB。这一层没有余地——详见下面
「表格与公式的专用小模型实测（2026-11-24）」，表格侧换小模型要付合并单元格的
代价，公式侧没有任何一个能用。

**第二层，也是真正的出路：公式和表格本来就不需要模型。** 渲染是把译文叠在
源 PDF 上（白Mask 盖原文、写译文），所以公式区/表格区只要不被 Mask、不被译文
覆盖，扫描件上那张原图就自己留着——和图区走的是同一条路。实测确认：子管线全
关时版面模型照样给出公式区与表格区的坐标（同一页 6 个块，开与关只差内容的
有无），也就是说这 1.6 GB 买的只是「公式变成可搜索的 LaTeX、表格变成可聚合
的 HTML 结构」，不是「有没有公式和表格」。

但轻量档原来有两处缺陷，正好把这条出路堵死了：

1. 侧车把公式区的 OCR 乱码当 LaTeX 交出去（`'0e−x2dx =√π/2'`）。插件据此标
   `latexStatus: "native"`，于是跳过视觉模型、也不贴回原图，这段乱码被翻译后
   盖在公式上——原文反而没了。现在公式子管线关掉时交空 latex，插件对空 latex
   的公式区整条跳过（`ocrToAnalysis` 的 `if (!latex) continue`）。
2. 行级 OCR 会把公式符号、表格单元格也认成文字行。这些行不在任何文字块里，
   以孤立段进入翻译，同样被 Mask 盖掉。现在落在公式区/表格区里的行先剔掉，
   并在 `diagnostics.warnings` 里记一条「dropped N OCR line(s) inside
   formula/table regions (kept as source pixels)」。

**抑制范围只到公式区和表格区，不含图区。** 第一版连图区一起剔，真机上翻了车：
第 16 页是扫描幻灯片，整页被版面模型判成一个 `image` 区，18 行文字全在框内，
一起剔掉那页就一句译文都不剩了（该页行数 18 → 0）。图内文字被翻译是既有行为，
本次不动。

合成页实测（一页含标题、正文、两个公式、一个表格、一张图）：

| 档位 | 体积 | 进翻译的行 | formulas | tables | figures | 剔除的行 |
|---|---|---|---|---|---|---|
| accurate | 1.86 GB | 13 | 2（真 LaTeX） | 1（有 HTML） | 1 | 15 |
| light | 52.7 MB | 13 | 0 | 1（仅坐标） | 1 | 15 |

> 表中 accurate 档的 formulas 一列是 2026-11-24 的数，当时公式识别还开着。
> 2026-11-25 因 500 MB 上限去掉公式模型后，accurate 的 formulas 与 light 一样
> 是 0，体积降到约 1150 MB。两档进翻译的内容仍完全相同。accurate 档已于同日
> 整个删除，改为远程档，见「精确档的处置」一节。

两档进翻译的内容完全相同（两行正文加图内的 11 个短行——图区不在抑制范围内）；
差别在表格是「可聚合的行列结构」还是「仅坐标」，以及版面块粒度。轻量档用 3 个模型
拿到后者。真机复跑那 6 个扫描页，行数与改动前一致（54 行），因为这几页没有
公式区和表格区，抑制一次都没触发。

#### 表格与公式的专用小模型实测（2026-11-24）

这一节回答「有没有专门识别表格和公式的小模型」。结论是：表格侧有，公式侧没有。
两项都是独立流水线直接测的，不经过版面模型——先前的合成页整张被版面模型判成
`image` 区，压根进不了表格分支，那种测法什么都测不出来。

**表格结构：`SLANet_plus`（7.6 MB）对规整表格与 `SLANeXt_wired`（348.8 MB）
完全等价，快 7 倍；但合并单元格会错。**

`paddleocr` 暴露了 `TableStructureRecognition`，可以直接指定
`model_name` 跑结构识别。`PP-StructureV3` 的工厂同样接受
`wired_table_structure_recognition_model_name` 等逐子模块覆盖参数，所以这个替换
是配置层面的事，不用改调用方式。

| 用例 | SLANeXt_wired 348.8 MB | SLANet_plus 7.6 MB |
|---|---|---|
| 规整 4 行 3 列 | 4 行 12 格，全对 | 4 行 12 格，全对（一致） |
| 耗时 | 4.3 s | 0.6 s |
| 置信度 | 0.9999 | 0.9997 |
| 4 行 4 列，左两列跨 3 行 | 表头 4 格 + 后 3 行各 `colspan=2` 加 2 格，共 13 格，对 | 4 行全都套上 `colspan=2`，每行多出 1 个空格，共 16 格，错 |

也就是说 `SLANet_plus` 把表头行也当成合并行了，还会多切出空单元格。规整表格
（论文里绝大多数）换过去没有可见损失，带合并单元格的统计表会拿到错结构。

**表格分类 `PP-LCNet_x1_0_table_cls`（6.5 MB）** 本来就是小模型，作用是判断
有线表还是无线表， accurate 档一直在用，不构成体积问题。

**表格单元格检测：没有小模型，而且是硬下限。** 官方只有
`RT-DETR-L_wired_table_cell_det` 与 `RT-DETR-L_wireless_table_cell_det` 一档，
各 123.9 MB。`TableRecognitionPipeline` 的构造函数无条件创建这两个模型；
`use_e2e_wired_table_rec_model` / `use_e2e_wireless_table_rec_model` 只是在预测
时跳过它们，构造阶段照样加载。所以只要 `use_table_recognition=True`，
247.8 MB 的单元格检测模型就必须在，没有更小的档可换。

**公式：没有一个可用的小模型。** 只测了没测过的 `PP-FormulaNet-S`（223.6 MB）
——先前只有 `PP-FormulaNet_plus-S` 被判过不合格，没测过不带 plus 的这一档。
同一页 6 条公式，两个模型都定位出 5 个公式块，但输出质量差一个量级：

- `PP-FormulaNet_plus-L`（697.6 MB，现行）：输出带分词痕迹，
  `\int_{0}^{\infty}` 变成 `\mathsf{\backslash i n t}_{-}\{0\}^{\wedge}\{\mathsf{\backslash i n f t y}\}`。
  语义和结构是对的，后处理把 `\mathsf{\backslash X}` 折回 `\X` 就能还原。
- `PP-FormulaNet-S`（223.6 MB）：不是分词痕迹，是读错了符号。
  `\int` 认成 `V i`，`\infty` 认成 `i n i t y`，`\ell` 认成 `C e l l`，
  `\frac` 认成 `U f r a`。LaTeX 本身是错的，救不回来。

所以公式侧的下限就是 `PP-FormulaNet_plus-L` 的 697.6 MB。`PP-FormulaNet_plus-M`
（591.7 MB）只小 106 MB，离 100 MB 的目标差得远，没有测的价值。

**汇总：为什么没有「中间档」。** 按上面的实测排一下，accurate 档 1858.79 MB 的
可压缩量只有一处——把有线表格结构模型从 348.8 MB 换成 7.6 MB，省 341 MB，
落到约 1517 MB，代价是合并单元格的表拿错结构。省下 18% 却引入一类错误，不值得。
公式侧一分都省不了。所以只有两头：accurate 档 1858.79 MB 换可搜索的 LaTeX 和
HTML，或者 light 档 52.75 MB 换公式表格按原图保留。轻量档配上前两处缺陷修复，
后者是尺寸约束下的正解。

##### 精确档改为显式模型表（2026-11-25）

原先 accurate 档的 `_structure_model_kwargs` / `_ocr_model_kwargs` 都返回空字典，
也就是**完全沿用 PaddleX 与 PaddleOCR 的库缺省值**。这有两个问题：缺省值跟随上游
小版本变化，升级 paddlex 时精确档可能悄悄换模型；而设置页对用户的承诺是这一档
「用各子模型的最大档」，缺省值是不是最大档从来没有逐条核对过。

现在把 accurate 档的模型逐个写死在 `_ACCURATE_STRUCTURE_MODELS` 与
`_ACCURATE_MODEL_NAMES` 里，体积全部来自模型托管站的 Content-Length（逐个 HEAD
核对，不是引用）：

| 子域 | 显式选定的模型 | 体积 | 说明 |
|---|---|---|---|
| 版面 | PP-DocLayout_plus-L | 124.4 MB | PP-StructureV3 缺省，11 类标签 |
| 结构内文字检测 | PP-OCRv5_server_det | 84.2 MB | v5 顶配，检测里最大 |
| 结构内文字识别 | PP-OCRv5_server_rec | 80.9 MB | v5 顶配，识别里最大 |
| 行级文字检测 | **PP-OCRv6_medium_det** | 59.4 MB | 见下 |
| 行级文字识别 | **PP-OCRv6_medium_rec** | 73.3 MB | 见下 |
| 表格结构 | SLANeXt_wired | 348.8 MB | 最大；无线表用 SLANet_plus 7.6 |
| 表格单元格检测 | RT-DETR-L_wired / wireless | 各 123.9 MB | 官方只有这一档 |
| 表格分类 | PP-LCNet_x1_0_table_cls | 6.5 MB | 只有这一档 |
| 公式 | PP-FormulaNet_plus-L | 697.6 MB | 公式里最大且可用 |
| 区域检测 | PP-DocBlockLayout | 123.9 MB | 只有这一档 |

**「最准」不等于「最大」——行级文字就是例子。** 行级没有选体积更大的
PP-OCRv5_server（165.1 MB，v5 顶配），而是选 PP-OCRv6_medium（132.7 MB，v6
中档），依据是实测而非体积：BHL 历史书籍字符错误率上 PP-OCRv6_medium 为
**0.034**，低于 Indra 的 0.062、OCRia-nano-1 的 0.048、Marker 的 0.067、
Tesseract 的 0.064（OCRia-nano-1 技术报告，2026-11），是所有 CPU 可选里最低的
一个；v5_server 没有可比的公开数字。跨代际时「顶配旧代」可能输给「中配新代」，
所以这一条按测量选，不按体积选。

**查过但没有采用的两个版面候选。** PaddleX 3.7.2 的 layout_detection 模块里还有
PP-DocLayoutV2（203.9 MB）与 PP-DocLayoutV3（125.9 MB），比 plus-L 更新也更大。
不采用的原因不是体积，是**标签集未验证**：两者都不在 PP-StructureV3 的
SubModules 缺省里，V2 的配置写着 "only support predict"，而 PP-StructureV3 依赖
`layout_parsing/setting.py` 里硬编码的 `BLOCK_LABEL_MAP`（doc_title、
paragraph_title、image、table、chart、formula、algorithm、reference、header、
footer、seal、number、text 等，plus-L 是 11 类）。标签集不兼容时不会报错，只会
静默误标区域——而公式与表格能否按原图保留，全看标签对不对。原计划做同图 A/B
（2026-11-25，单页 150 dpi，精确档其余配置不变），但精确档构建成功后进程被杀、
无报错、模型始终没下载；机器可用内存只剩 4.6 GB（总 15.8 GB）而服务级模型要占
数 GB，判断是内存耗尽。**没验过的不进已发布档位**，等有内存的机器上补这个 A/B。

**这次「内存耗尽」的真实成因值得记下来。** 同日稍后查进程才发现：那几次被杀不是
单个自检吃不下，而是**两个精确档自检同时在跑**——一个是两档连跑的脚本（轻量档
01:34 就通过了，精确档 01:40 起再无输出，28 分钟一条模型都没建），一个是后来单独
起的精确档自检（01:55 起）。两个都要数 GB，15.8 GB 的机器必然有一个被系统杀掉，
而且死掉的往往是先申请到大块的那个。用 `tasklist` 看到两个 `python.exe` 命令行
完全相同才定位到。停掉僵住的那个之后，单独跑的那个一路建完 14 个模型。教训：
在同一台内存吃紧的机器上跑重型自检，先 `tasklist` 确认没有同名进程，否则会把
「内存不足」误判成「模型有问题」。

显式化之后 accurate 档的模型与原先的库缺省完全一致（已逐条对照
PP-StructureV3.yaml 与 PaddleOCR 的 `_pipelines/ocr.py` 选择逻辑），所以这是
行为保持的改动。两档自检都复跑通过（轻量档 01:34、精确档 02:23，均退出码 0、
无报错）：精确档那条一路建完 14 个模型，进程峰值约 5.6 GB，是这台 15.8 GB 机器
的上限附近——这也是它此前反复被杀的量化解释，两个并发就要 10 GB 以上。

##### 两条硬约束落地：单个模型不超过 500 MB（2026-11-25）

用户随后追加两条硬约束：**单个模型不超过 500 MB**，**不允许占用过高的内存与
中央处理器**。第一条直接命中现行精确档唯一的越界项——公式模型
PP-FormulaNet_plus-L 权重 693.9 MB。于是把 PaddleX 官方清单里 7 个公式模型逐个
用请求头量了 `inference.pdiparams`：

| 模型 | 权重 | 结论 |
|---|---|---|
| UniMERNet | 1559.3 MB | 超上限 |
| PP-FormulaNet_plus-L | 693.9 MB | 唯一可用的一个，超上限 |
| PP-FormulaNet-L | 690.9 MB | 超上限 |
| PP-FormulaNet_plus-M | 588.5 MB | 超上限 |
| PP-FormulaNet_plus-S | 244.9 MB | 在限额内，但输出的 LaTeX 是坏的 |
| PP-FormulaNet-S | 220.9 MB | 在限额内，但 `\int` 认成 `V i`、`\ell` 认成 `C e l l` |
| LaTeX_OCR_rec | 97.6 MB | 在限额内，但真实公式图上直接崩（paddle 三个版本同崩） |

**这里有一次自己的误判要记下来。** 我一度写「此前只量过 4 个，漏了
PP-FormulaNet_plus-M」——这是错的。本文 2026-11-24 那一节（上面的
「更小候选的排查」）早就列着全套七个，plus-M 记的是 591.7 MB。之所以产生
「漏测」的错觉，是因为这一轮我先用 `Formula`/`LaTeX` 关键词筛 `ALL_MODELS`，
只捞出 6 个，而 **UniMERNet 名字里这两个词都没有**，按关键词筛必然漏它。
教训：枚举一类模型不能靠名字猜关键词，要把该模块的清单全量打出来再筛。真正
这一轮新测到的只有 UniMERNet（1559.3 MB，同样超上限），结论不变。

顺带说明口径：上表是权重文件字节数，比 2026-11-24 记的总下载体积（plus-M
591.7、plus-L 697.6、S 223.6、plus-S 247.6、LaTeX_OCR_rec 98.9）略小，差额是
推理配置那几个小文件。两个口径下 500 MB 的判定结论相同。

**500 MB 以内 PaddleX 没有一个能用的公式模型**，这不是某一档特别省，而是整个
生态在这个体积内没有达标精度。圈外候选同样不达标：Texo 71 MB 是 AGPL 许可且
中文公式上退化成 `FFFF…`，mfr-1.5 114 MB 公平重测后以七胜四平零负输给 plus-L。

处置：精确档设 `use_formula_recognition=False`，公式与轻量档一样按源 PDF 原图
保留。**代价要说清楚——现在没有任何档位能产出公式源码**，这是体积上限的直接
后果，不是实现取舍。精确档剩下 11 个模型、权重合计约 1150 MB、单个最大
347.9 MB（SLANeXt_wired），体积约束满足；它相对轻量档仅剩的优势是表格转成可
聚合的行列结构，加上版面块更细、阅读顺序与字号估算更准。

顺带把轻量档注释里「100 MB 以内没有可用模型」这句改准：公式关掉的理由是
500 MB 以内无可用模型，表格关掉的理由才是 100 MB 以内无可用模型（单元格检测
RT-DETR-L 两个各 122.9 MB，官方只有这一档）。两条理由此前被混在一一句话里。

##### 内存实测：精确档任何配置都到不了 3 GB（2026-11-25）

第二条约束「不允许占用过高的内存与中央处理器」原先没有数字。实测之后发现它
比第一条更难满足——**精确档在任何配置下都到不了 3 GB，地板约 6.5 GB**。

测量方法：`scripts/qa/measure-tier.py` 用 `ctypes` 调 `psapi` 的
`GetProcessMemoryInfo`，读内核维护的 `PeakWorkingSetSize`。这一步踩过两次坑：
先是用 Git Bash 的 `$!` 拿子进程号，它不是原生 Windows 进程号，
`Get-Process -Id` 立刻返回空，量出来恒为 0；改用 Python 启动子进程、进程号由
Python 自己掌握才对。另一次是更早的手工轮询 `tasklist`，每隔几十秒采一次，
把峰值记成了 5.6 GB——稀疏采样必然漏掉瞬时峰，内核那个峰值字段漏不掉。

| 配置 | 内存峰值 | 自检耗时 |
|---|---|---|
| `light` | **1.02 GB** | 186 秒 |
| `accurate` 全开（公式已去） | 8.20 GB | 980 秒 |
| `accurate` 关表格 | 6.65 GB | 172 秒 |
| `accurate` 关表格 + 关区域检测 | 6.49 GB | 158 秒 |

关掉表格省 1.5 GB 和约 800 秒，但再关区域检测只省 0.16 GB——**内存不是子管线
吃掉的，是基础模型本身**。轻量档 51.8 MB 权重对应 1.02 GB 峰值，精确档约
420 MB 权重对应 6.5 GB 峰值：同样一千克权重，大模型每个字节的内存开销高得多
（约 15 倍对约 20 倍，量级差一个档次）。这是模型结构决定的，不是配置能调下来的。

**结论与待决。** 轻量档完全满足两条约束。精确档满足 500 MB 的体积约束，但满足
不了内存约束，而且没有配置能让它满足。它相对轻量档仅剩的优势（表格转可聚合
结构、版面块更细、阅读顺序更准）要用 6.5 GB 内存和约 5 倍耗时去换。精确档的
去留因此成了一个需要产品决策的问题，不是实现问题——本节只记录数据，不代做决定。

##### 精确档的处置：删掉，换成远程档（2026-11-25）

产品决策：**删掉精确档，改为远程档**。依据就是上一节那张表——精确档满足第一条
约束，满足不了第二条，且没有任何配置能让它满足，它剩下的优势不值 6.5 GB 内存。
删掉它同时解掉第二条约束里没测的那一半：中央处理器占用。轻量档自检里两个识别
引擎各占一个核，一页 200 dpi 要跑十几秒，多批并发时中央处理器同样吃紧；远程档
本地只有一个 Python 进程在发请求，不加载任何权重。

档位值定为 `api`，与 `light` 一起构成 `MODEL_TIERS`（`MODELS_API` /
`MODELS_LIGHT`）。侧车新增 `--api-provider`（`paddleocr` 或 `mineru`）与
`--api-token`；插件侧是 `pdfParser.scan.apiProvider` 与 `apiToken` 两个偏好，
`ScanSidecarClient.ts` 的 `SCAN_API_PROVIDERS` 与 `normalizeApiProvider` 负责
归一化，`sidecarEnv.ts` 在一键安装的自检里一并透传。缺省档位仍是 `light`，
三处缺省一致的断言原样保留。

**为什么 `recognize_page` 一行都不用改。** 远程返回的字段与本地 `predict` 的
`res` 是同一套：官方接口文档说明 `prunedResult` 就是 `res` 去掉 `input_path`
与 `page_index`。而 PaddleX 3.x 的结果对象本身就是字典，所以垫片只要给出带对
键的字典即可——`_ApiResult(dict)` 冒充结果对象，`_ApiStructureEngine` 读
`parsing_res_list`/`res_list`，`_ApiOcrEngine` 读 `overall_ocr_res` 里的
`rec_texts`/`rec_boxes`/`rec_scores`。识别、归组、契约三件事在两种档位上是同一
段代码，远程档因此不需要另写一条测试路径；`ApiEngines` 与本地 `Engines` 同构，
`build_engines` 按档位二选一。

**一页只发一次请求。** `recognize_page` 会分别向 structure 与 ocr 各要一次
`predict`，远程后端把这两次合并成一次接口调用：输入图片与上一次完全相同就复用
上一次结果（`np.array_equal` 逐像素比）。配额因此减半而不是翻倍。垫片只按页
缓存，因为侧车一次只处理一页，跨页复用没有意义。

**逐页发图，不发 PDF。** 官方文档端对超过 10 页的 PDF 默认只处理前 10 页，托管
服务上改不了这个服务端配置——一本 300 页的扫描书发上去只会收回 10 页的识别结果，
而且是静默的。逐页发还顺带尊重用户在插件里选的页码范围。这是选图片路径的唯一
理由，与识别精度无关。

**远程档的公式识别是开着的**（`formula_recognition=True`），与轻量档相反。轻量档
关掉公式不是想省，是 500 MB 以内没有可用模型（见上一节）；远程档跑在服务端的
PP-StructureV3 上，公式真的转成 LaTeX。这是目前唯一能产出公式源码的配置。

**MinerU 声明了但没接通。** 它的轻量代理端不要令牌，本该是最省事的一路，但它只
返回 Markdown、按地址限流、文档上限 50 页——这些都不是否决理由，真正的理由是
**它不返回逐区域坐标**，而识别结果的所有下游消费者（遮罩、译文贴回、判断整页
漏检的覆盖率）都建在坐标上。精准端返回结构化 JSON，但逐项 bbox 能不能拿到还没
实测确认，所以这一路显式抛错，不静默交出没有坐标的页面。要接通得先拿一份真实
返回确认字段——这不是猜得出的。

**还没验证的部分，记在这里。** 整条远程路径只跑过单测与语法检查，
`_PaddleOCRApi._parse_page` 的字段映射没有对真实令牌验过：`parse_document` 的
返回结构、`pruned_result` 在 paddleocr 3.7.0 里的确切名字、超页与配额的报错形态，
都要拿到令牌后跑一次 `--selftest --models api` 才能确认。自检为此做了一次真实
请求而不是只建引擎，令牌无效与配额用尽要在安装时暴露，不要等第一页。两档的自检
JSON 靠 `modelTier` 区分（`api` 对 `light`）；`inference` 字段在远程档是 `api`，
在本地档是计算模式名（`default` 或 `no-mkldnn`），不是「本地」字样。

##### 「小模型」的判定口径：按单个模型，不按整套（2026-11-24 订正）

以上几节是按「整套栈的磁盘合计」叙述的，这个口径用错了。用户给的口径是
**单个模型 100 MB 以内算小模型**，一套可以由多个小模型组成——轻量档本身就是
三个各不足 100 MB 的模型。按这个口径重排一遍，能开的和不能开的理由都变了：

| 用途 | 100 MB 以内的可选模型 | 能不能开 |
|---|---|---|
| 版面检测 | PP-DocLayout-M 22.7 MB；DocLayout-YOLO 71.8 MB | 能，现行就是 |
| 行级文字 | PP-OCRv6_small_det 9.6 + rec 20.5；RapidOCR 的 ONNX 版约 20–25 MB；Indra OCR 基础包 72.6 MB（最大单文件 `lm_cjk.npz` 18.08 MB，17 个文件全部在 100 MB 以内） | 能，现行就是 |
| 表格结构 | SLANet_plus 7.6 MB（规整表格实测与 349 MB 的 SLANeXt_wired 等价） | 能 |
| 表格分类 | PP-LCNet_x1_0_table_cls 6.5 MB | 能 |
| 表格单元格检测 | **无**——官方只有 RT-DETR-L_wired / wireless 一档，各 123.9 MB，超线 | **不能** |
| 公式 | LaTeX_OCR_rec 98.9 MB（压线，真实公式图上直接崩）；Indra math 四件套合计 19.0 MB（最大 `math_enc.onnx` 9.43 MB，但六条公式全部过不了 0.9 置信度门） | **不能** |

所以按正确口径，结论要改说的是：**轻量档本身就是合规的小模型组合；公式与表格
开不了，卡点是两个具体的超线模型，不是「没有小模型」。** 表格卡在两个
123.9 MB 的单元格检测器上（`TableRecognitionPipeline` 构造函数无条件创建它们，
`use_e2e_*` 只在预测时跳过，构造阶段照样加载）；公式卡在唯一压线的
LaTeX_OCR_rec 会崩，其余候选要么超线要么读错。

按这个口径还多出一条以前被总体积掩盖的事实：**Indra OCR 是一套合规的小模型
栈**（17 个文件最大 18.08 MB），不是「72.6 MB 的大件」。它缺的从来不是尺寸，
是不产版面块。

#### PaddleX 之外再查一轮（2026-11-24，圈子外的小模型与新模型）

上一轮把 PaddleX 官方 300 个模型穷尽了，但没出这个圈子。这一轮查圈子外：
换推理框架的等价物、以及 2026 年新出的为 CPU 设计的小解析流水线。结论是
**没有更好又更小的可选项**，逐个记录如下。

| 候选 | 实测体积 | 结论 |
|---|---|---|
| RapidOCR（ONNX） | 整套轮子 29.5 MB（含代码），模型约 20–25 MB | 就是轻量档同批 PP-OCRv6_small 的 ONNX + int8 版。只做文字检测识别，没有版面、公式、表格。体积略降、CPU 快 4–5 倍，但插件本来就在跑 paddlepaddle，换框架的依赖优势用不上。不改变档位格局。 |
| DocLayout-YOLO | ONNX 71.8 MB（HTTP 头实测） | 类别里带 `isolate_formula`，但比现行版面模型 PP-DocLayout-M 的 22.7 MB 大三倍，方向就错了。淘汰。 |
| Indra OCR 1.1.2 | 基础 72.6 MB，含 math 91.5 MB（文件清单实测） | 最快，但不产版面块；math 模型实测不可用。详见下。 |
| OCRia-nano-1 | 模型 30 MB（整套含 ONNX Runtime 59.9 MB） | 8.1M 参数，单核 426 毫一页，CPU 解析器里表格最强（ParseBench-2 表格 59.5，Indra 47.6）。但论文明说扫描页上的公式一个都恢复不出来，图表也不做；且它是 LiteParse 的 ONNX 后端，不是能独立调用的程序。 |
| GLM-OCR / OvisOCR2 / TeleOCR / PaddleOCR-VL | 0.8B–1.2B 参数，落盘约 1.6–2.4 GB | 这一类确实性能更好（OmniDocBench 94–97%），一个模型替掉现在十二个。但体积不比 1.86 GB 小，CPU 推理明显更慢。不满足「更小」。 |

**Indra OCR 是唯一实测跑完的圈子外候选**（`pip install indra-ocr`，独立虚拟环境，
PyPI 1.1.2，代码 Apache-2.0、权重 modified OpenRAIL-M）。同一份中文扫描样本
`qa-sample.pdf` 的同样 6 页、同样 200 dpi：

| | 轻量档 | Indra OCR |
|---|---|---|
| 6 页耗时 | 207 秒（含进程启动与模型加载） | 约 1.4 秒（0.1–0.5 秒/页） |
| 行数 | 54 | 50 |
| 真实内容行 | 50 | 50 |
| 磁盘 | 52.7 MB | 72.6 MB |
| 阅读顺序 / 段落分组 | 有（版面模型） | 有（markdown 块） |
| 版面块类别（标题/图/表/公式区） | 有 | **无** |
| 方向 / 倾斜纠正 | 无 | 有 |

差约 150 倍的速度不是测量误差，但它赢的那部分工作恰好是插件不消费的：轻量档
把时间花在版面模型上，而插件保留公式表格原图全靠版面模型给出的区域坐标。
Indra 只交出行、阅读顺序和 markdown 块，没有 typed 区域。行数 50 对 54 也不是
丢内容——轻量档多出的 4 行逐个核对过，全是页码和乱码（第 7 页 `1`、第 11 页
`福`、第 56 页 `暐` 与 `∆`），第 56 页的 11 行真实内容两边逐字相同。也就是说
Indra 的查全率持平、查准率更好，还白送方向与倾斜纠正。

**Indra 的 math 模型（+19 MB）实测不可用**，这是它唯一可能翻盘的地方。`math=True`
与 `math=False` 在 6 个扫描页上输出逐字相同——因为 `pipeline.py` 的闸门是
「判为公式 + 读出文本含 `$` + 置信度 ≥ `MATH_MIN_CONF`(0.9)」，而六条公式的
`math.read` 置信度分别是 0.603 / 0.458 / 0.760 / 0.661 / 0.405 / 0.782，全部
过不了 0.9。绕过闸门直接看输出，是 `\mathrm{}` 包一半就截断的残片：
`$\mathsf { E = m c }$`、`$\mathrm { ~ M r a$`、`$\mathrm { \ \ \ \ $`。
对照现行 PP-FormulaNet_plus-L 在同六条公式上的输出——语义与结构都对，只是带
`\mathsf{\backslash i n t}` 这种分词痕迹，后处理能还原。

**公式侧至此是第五个死路。** LaTeX_OCR_rec（98 MB，崩）、PP-FormulaNet_plus-S
（247 MB，LaTeX 坏）、PP-FormulaNet-S（224 MB，读错符号）、Indra math（19 MB，
过不了置信度门）、OCRia-nano-1（不尝试扫描页公式）。697.6 MB 的
PP-FormulaNet_plus-L 仍是唯一能用的。

##### LaTeX_OCR_rec 的崩溃定性（2026-11-24，猴补丁追到图内）

它是官方清单里唯一压进 100 MB 的公式模型，所以值得把「崩」这件事查实——万一是
用法错误，98.9 MB 就能换来可搜索的公式。结论是**框架缺陷，不是用法错误**：

- 尺寸无关。六种输入全崩，从 `a+b`（120×55）和单个符号 `x^2`（139×62）到
  1284×66 的长积分。不是「图太大」或「图太小」。
- 崩在图内部。猴补丁 `PaddleStaticRunner.__call__` 打印真实喂入形状：三个
  runner 调用依次是 `(1,3,224,224)`、`(1,3,H,W)`、`(1,1,H,W)`，崩在最后一个
  （`LatexImageFormat` 的输出）。报错是图内两个张量广播不上：
  实际特征图 `[1,512,2,82]` 对图内预期的 `[1,512,3,83]`，两个空间维各差 1。
- 不是配置漂移。`inference.yml` 的 `PreProcess` 与 `processors.py` 的
  `MinMaxResize` 参数完全对得上（`max_dimensions: [672,192]`、
  `min_dimensions: [32,32]`）。同一份 yml 里另有一处同名块用的是旧参数名
  （`size: 511` 等），但 `PreProcess` 段读的是新的那处，没有走错。

差一错误典型出自位置编码或注意力 mask 按固定形状预计算，而实际序列长度对不上。
改不了 PaddleX，所以这条路的结论是：**除非换 paddlepaddle 版本（插件钉在
3.3.1，且改版本牵连整条识别链），否则这个模型用不了。**

**换版本实测（2026-11-24，隔离虚拟环境，两个极端 + 一个中间档）。** 侧车的依赖
区间本来就写着 `paddlepaddle>=3.0,<4`，换版本不用改代码，改的是实际装到哪一版；
侧车也只 `import paddleocr`，不直接 import paddlex，耦合面小。逐档测下来，
**三个版本全都跑不通，只是坏在不同阶段**：

| 栈 | 失败阶段 | 报错 |
|---|---|---|
| paddle 3.3.1 + paddlex 3.7.2 + paddleocr 3.7.0（现行） | 预测时 | `InvalidArgumentError: Broadcast dimension mismatch`，`[1,512,2,82]` 对 `[1,512,3,83]` |
| paddle 3.0.0 + paddlex 3.2.1 + paddleocr 3.2.0（最老 3.x） | **构建流水线时** | `PreconditionNotMetError: Tensor holds no memory`（`create_static_infer` 探输入形状那步） |
| paddle 3.2.2 + paddlex 3.6.1 + paddleocr 3.6.0（中间档） | 见下 |

最老那档连模型都加载不起来，说明不是「新版本引入的回归」——**模型在
paddle 3.x 的静态图格式里本身就是坏的**，版本只决定它在哪一步暴露。所以降版本
救不回来，这条路关掉。

另外记一个排查时差点踩的坑：`inference.yml` 里 `PreProcess` 段之外还有一处同名
`MinMaxResize` 块，用的是旧参数名（`size: 511`、`scriptsize: 536`、`footnotesize:
660`、`normalsize: 869`、`scshape: 1167`），而 `PreProcess` 读的是新的那处
（`max_dimensions: [672,192]`、`min_dimensions: [32,32]`）。两者对得上，没有走错
——但 grep 到旧那处很容易误判成「配置与代码漂移」。

**PaddleX 官方公式模型的完整清单（2026-11-24 枚举）。**
`paddlex/inference/utils/official_models.py` 里名字匹配 formula / latex / math /
tex / unimer 的共 11 处，去掉 4 个误报（`NotExistError`、两个文字方向分类
`PP-LCNet_*_textline_ori`、`__context__`）后，公式模型正好 7 个：

| 模型 | 体积 | 100 MB 以内 | 实测 |
|---|---|---|---|
| LaTeX_OCR_rec | 98.9 MB | **是** | 三个 paddle 版本全崩 |
| PP-FormulaNet-S | 223.6 MB | 否 | 读错符号 |
| PP-FormulaNet_plus-S | 247.6 MB | 否 | LaTeX 坏 |
| PP-FormulaNet_plus-M | 591.7 MB | 否 | 未测（超线，无意义） |
| PP-FormulaNet-L | 694.6 MB | 否 | 未测（超线，无意义） |
| PP-FormulaNet_plus-L | 697.6 MB | 否 | 唯一能用 |
| UniMERNet | 1564 MB | 否 | 未测（超线，无意义） |

也就是说，按「单个模型 100 MB 以内」这个口径，**PaddleX 官方只提供一个公式模型
候选，而它坏在上述三个 paddle 版本上**。公式这一环在 Paddle 内部已经没有余地，
剩下只有圈子外一条路。

##### 圈子外的公式模型：Pix2Text mfr-1.5 实测不敌现行方案（2026-11-24，含一次自我更正）

圈子外逐个核过体积、许可证、参数量与证据强度，合格的很少：LatexSnap 不是模型
（商业网页服务，无权重无许可证）；Surya 的 texify 322.9 MB 且 Hugging Face 标
cc-by-nc-sa-4.0（禁商用）而 GitHub 标 GPL-3.0，两处不一致；Docling 的
CodeFormulaV2 601.76 MB、nougat-small 944.12 MB、GOT-OCR2.0 1069.18 MB、
MixTeX 300 MB（小模型里唯一宣称中英混合的，但超预算三倍）全部超线；PDFluent 的
35 MB 版模型卡自认「大多数公式无法被精确复现」；RapidLatexOCR 170.6 MB 是
MIT 但 2023 年导出、2024 年 11 月后停更、无任何基准数字。

**唯一同时满足「单文件 100 MB 以内 + 许可证干净 + 有实测数据 + 可独立调用」的是
Pix2Text mfr-1.5**（`breezedeus/pix2text-mfr-1.5`，MIT）：编码器 83.46 MB +
解码器 30.54 MB = 114.0 MB，29.75 M 参数（实测解析计算图：编码器 21.812 M +
解码器 7.933 M），ONNX 格式，作者的设计约束就是普通 CPU 机器，用 485 张真实
用户上传并人工标注的公式图做过字符错误率与渲染一致性评测。它比现行的
PP-FormulaNet_plus-L 小 6.1 倍、解码快约 10 倍（5 条公式 6.9 秒对 67.4 秒），
许可证也干净。

**但认真量准确性，它输。** 11 条同图对比（5 条干净切图 + 6 条中文与噪声压力
用例），plus-L **七胜四平零负**：

| 用例 | mfr-1.5 | PP-FormulaNet_plus-L |
|---|---|---|
| `\int_{0}^{\infty}e^{-x^{2}}dx=\sqrt{\pi}/2` | 基本对 | 语义全对 |
| `\ell(	heta)=\Sigma_{i}d_{i}\log a_{i}` | 前半对后半退化 | 语义全对 |
| `E=mc^{2}` | 基本对 | 基本对 |
| `rac{\partial L}{\partial w}=…` | 大部分对 | 语义全对 |
| `P(A\|B)=rac{P(B\|A)P(A)}{P(B)}` | 基本对 | 语义全对 |
| `设 x∈ℝ，则 f(x)=x²+1` | 数学全对、中文乱码 | 数学全对且更干净 |
| `∑ᵢ₌₁ⁿ aᵢ ≥ 0（对所有 i 成立）` | 数学基本对 | 数学全对，中文还留残片 |
| `若 α>0，则 ∫₀^α g(t)dt=1` | 数学全对 | 数学全对 |
| `E=mc²`（干净） | 基本对 | 基本对 |
| `∫₀^∞ e^{-x²}dx=√π/2`（带噪） | 退化 | 退化（错得类似） |
| `P(A\|B)=…`（带噪） | 基本对 | 基本对 |

中文不是区分点：公式里的汉字两个模型都认不出，mfr-1.5 变成符号垃圾
（`设`→`i`、`若`→`
ot\equiv`），plus-L 有时丢有时留残片。中文论文的公式
绝大多数是纯拉丁符号，这条两边一样。

**一次必须记下来的自我更正。** 第一轮对比我曾得出「mfr-1.5 七胜四平零负」的
相反结论，那是我的测试台毁掉了 plus-L 的输入。`formula_recognition.yaml` 的
默认值是 `use_doc_orientation_classify: True`、`use_doc_unwarping: True`，而我
构造 `FormulaRecognitionPipeline` 时只传了 `use_layout_detection=False`，没关这
两个。于是每张公式切图都先过了 PP-LCNet 方向分类和 UVDoc 扭曲矫正——小公式图
被这套预处理拧坏，plus-L 输出的全是 `ngle D O D=ngle D O D=…` 这类幻觉。
PPStructureV3 调公式子流水线时是显式关掉这两个的（`layout_parsing/pipeline_v2.py`
第 1086–1092 行：`use_layout_detection=False` + `layout_det_res=版面结果`），
照它那样关掉再测，结论立刻反转。

##### 500 MB 口径下的组合可行性，与 Texo（2026-11-25）

把口径从「单个模型 100 MB」放宽到「单个模型 500 MB」之后，局面立刻变清楚：
**准确档 12 个模型里 11 个本来就在 500 MB 以内**，唯一超线的是
PP-FormulaNet_plus-L 的 697.6 MB。所以「按子领域取 500 MB 以内最优来组合」
不是重新设计，而是**一次单模型替换**。

替换候选是 **Texo**（`alephpi/FormulaNet`，ONNX 导出）：编码器 51.66 MB +
解码器 19.40 MB = 71.06 MB，20M 参数，基座是 PP-FormulaNet-S 微调，许可证
**AGPL-3.0**。它比 mfr-1.5 更值得测，因为公开数字是小模型里最强的
（UniMERNet-Test BLEU 0.9014，高于 57M 的 PP-FormulaNet-S 的 0.8694，逼近
107M 的 UniMERNet-T 的 0.909）。

**预处理是它成立的关键，也是上一个候选失败的原因。** 照
`src/texo/data/processor/image_processor.py` 的 `EvalMERImageProcessor` 实现：
去白边 → 短边缩到 384 **保长宽比** → **黑边对称填充** → ToGray →
Normalize(mean=0.7931, std=0.1738)。mfr-1.5 是直接压扁到 384×384、
mean/std 用 0.5。同一个体积量级，一个打平一个输，差别就在这。

ONNX 接入的一个坑：`decoder_model_merged.onnx` 同时收
`encoder_hidden_states`（2048 维）和 `past_key_values.*.encoder.key/value`
（16×24=384 维）两个输入，而仓库的 `model.safetensors` 里没有 2048→384 的桥
（交叉注意力投影是 384×384）——两者不是同一个检查点。实测**编码器 KV 传零值即可**，
投影在图内部，KV 输入是多余的。另外 ONNX 编码器出 2048 维而 safetensors 的解码器
按 384 维交叉注意力设计，所以不能混用两套文件。

同图 11 条对比（5 条干净单公式 + 6 条中文与噪声压力）：

| 用例 | Texo 71 MB | PP-FormulaNet_plus-L 697.6 MB |
|---|---|---|
| 干净 5 条 | 5 条全对 | 5 条全对 |
| 中文 `f(x)=x²+1` | 数学对，外壳脏 | 数学对，更干净 |
| 中文 `∑aᵢ≥0` | 数学对，**退化成 `FFFF…` 无限重复，34.4 秒** | 数学对，正常 |
| 中文 `∫₀^αg(t)dt=1` | 数学对，套 `oxed{rac{lpha}{1}…}` 噪声 | 数学对，干净 |
| 干净 `E=mc²` | 对 | 对 |
| **带噪积分** | **结构全对** | `\min`/`\inf`/`\log` 全错 |
| 带噪概率 | 对 | 基本对 |

合计 **6 平、plus-L 3 胜（全是中文用例，胜在干净与稳定）、Texo 1 胜（带噪积分）**。
干净公式上准确率打平；中文上 plus-L 更稳；Texo 有一个真实的退化风险——遇到汉字
会陷入重复解码，单条耗时从约 1 秒涨到 34 秒。

**组合的账。** 用 Texo 替掉 plus-L：准确档模型从 1858.79 MB 降到约 1232 MB
（省 34%）。但要注意三点：

1. **许可证是真正的门槛，不是体积也不是准确性。** AGPL-3.0 对要分发成 XPI 的
   插件有强传染性和网络使用条款，接入前必须过法务。mfr-1.5 是 MIT 但准确性输，
   Texo 准确性打平但是 AGPL——「小而准」和「许可证干净」在小模型里目前是二选一。
2. **不去掉 paddle。** 这只替换一个模型，onnxruntime（约 15 MB）是额外新增的
   依赖，paddle 的 860 MB 框架还在。要真去掉 paddle，得同时替掉版面、行级文字
   和表格——而表格的 SLANeXt 与 RT-DETR-L 没有任何 ONNX 版本，这条路是断的。
3. 侧车要多维护一套推理路径（ONNX 贪心解码 + 预处理），并且要防住中文退化
   （例如检测到重复 token 就截断）。

未验：11 条合成公式，样本小；作者的真实标注集评测没复现；ONNX 与 safetensors
版本不一致导致无法用 torch 路径交叉验证数值。

##### 四个子领域的 500 MB 口径普查（2026-11-25）

「按子领域取 500 MB 以内最优来组合」要逐域问「有没有更准的」。逐域查下来的结论
是：**版面和行级文字上 Paddle 已经是最准的，表格有更小的候选，公式只有 Texo。**

| 子领域 | 现行（体积） | 500 MB 以内其他候选 | 判定 |
|---|---|---|---|
| 版面 | PP-DocLayout_plus-L 125 MB，**mAP 90.4% @IoU 0.5**（arXiv 2503.17213，RT-DETR-L 底座） | DocLayout-YOLO 71.8 MB，**mAP 78.8%**（D4LA）；chunkr-layout-1 80.9%（自测集） | Paddle 高 11.6 个百分点。更准的（ParseBench-2 版面维度 Datalab 82.4 / Mistral 85.9 / Reducto 86.0）都是 VLM 或云规模 |
| 行级文字 | PP-OCRv6_medium 134 MB，BHL **字符错误率 0.034** | Indra 72.6 MB（0.062）；OCRia-nano-1 30 MB（0.048）；Marker 0.067；Tesseract 0.064 | Paddle 最低。且 OCRia 那篇自己的换入实验里，PP-OCRv6 small（7.7M）得 59.9 反而高于他们专为小而设计的 3.9M 的 59.2 |
| 表格 | SLANeXt_wired 349 + SLANet_plus 7.6 + RT-DETR-L ×2 248 + 分类 6.5 = **611 MB** | **POTATR v1.1 110.4 MB（MIT，29M 参数）**，论文称页级表格提取准确率最高；**TableFormerV2 200.0 MB（Apache-2.0，约 52M 参数）**，表格裁剪缩放到 448×448 进、结构加单元格框出 | 候选小 3–5.5 倍且许可证干净。但两者都是 PyTorch；中文表格未验；POTATR 是页级（连检测带结构），TableFormerV2 更接近 SLANeXt_wired 的角色 |
| 公式 | PP-FormulaNet_plus-L 697.6 MB | Texo 71 MB（AGPL-3.0） | 见上一节：干净公式打平，中文略逊，体积小 9.8 倍、快约 20 倍 |

**所以「完全去掉 paddle」不成立，而且不只是「没有替代品」——是 Paddle 在版面和
行级文字上就是 500 MB 以内最准的那个。** 可替换的只有公式与表格两个域，而表格的
两个候选都要额外引入 PyTorch（约 800 MB 框架）或自行导 ONNX。真按全组合做一遍，
模型从 1859 MB 降到约 597 MB（省 68%），但运行时变成 paddle 860 + onnxruntime 15
+ torch 800 ≈ 1675 MB，总盘占用只从 2719 MB 降到 2272 MB（省 16%），却要维护三套
推理路径。框架开销吃掉了模型节省的大头。

**这条坑的通用形式：拿一个子模型单独测，必须核对流水线默认值。** 一个模型的
「单独表现」和它在流水线里的表现可以差一个量级，差别全在默认开的预处理上。
判断有没有被测歪的办法是找一条已知能跑通的路径（这里是 PPStructureV3 内联），
拿它的输出当基准——基准对不上，先怀疑自己的测试台，不要先怀疑模型。

未验的部分：测试集是 matplotlib 合成的 11 条公式，样本小；作者那 485 张真实
标注图的评测没复现；CPU 延迟只测了单条。但方向已经清楚：**在这个体积量级上，
mfr-1.5 换不来准确性，公式仍用 PP-FormulaNet_plus-L。**

**结论：档位格局不动。** 轻量档仍是尺寸约束下的正解。Indra 的速度值得记着——
如果将来愿意重新设计插件对识别结果的消费方式（不再依赖版面块），它是数量级
级别的提升，但那是架构改动，不是换模型。

### 识别断点与自动续跑（scanRunState）

每批识别成功的页会逐页落盘到 Zotero 数据目录的
`ztransplit/scan-state/<附件 id>/page-XXXX.json`，清单 `run-manifest.json`
记录源文件指纹（修改时间 + 字节数）与已完成页码。重跑同一文件的识别时，
指纹对得上的页直接沿用（不再送侧车、不参与重试），进度行报"沿用 N 页"；
指纹对不上（源文件换版）先清空旧状态——旧坐标配新页面比不识别更糟。
清单在而页文件丢失的页按未完成处理，不冒充已认。整篇运行成功产出后清理状态；
页码范围运行保留，供下一个范围接着用。状态读写集中在
`src/core/pdf/scan/scanRunState.ts`（纯函数序列化/校验 + 宿主 IOUtils），
适配器在 `opendataloaderSplitAdapter.ts` 接线。

### 识别运行时的 Python 自动分发（pythonRuntime）

侧车跑在插件外的 Python 里。解释器按「受管运行时 → 系统 Python」的顺序解析
（`resolvePython`）：机器上已有合格的 Python 就直接用，一个字节都不下载；两者
都没有才由插件按平台分发受管运行时，落地在数据目录 `ztransplit/python-runtime/`
（内部即上游发行版的 `python/` 布局，可执行文件路径以清单为准）。

系统候选的采用条件（三关，任一不过就换下一个候选，全不过则装受管运行时）：

1. 起得来，版本不低于 3.9（引擎与依赖的支持面）；
2. pip 可导入——依赖要装进这个环境，没有 pip 的解释器对一键安装没用；
3. 64 位——paddlepaddle 没有 32 位 Windows 轮子，装到一半才失败最难查。

三关合成一条 `python -c` 命令（版本 / 指针宽度 / pip 可导入，输出三行）。分成
三次调用时状态查询实测要两秒（Windows 每次冷进程启动几百毫秒），合成后 286 毫秒。

两条真机教训（都已钉进测试）：

1. **Gecko 的 Subprocess 不做 PATH 查找**。按名字启动
   （`Subprocess.call({ command: "python" })`）会以
   "File at path \"python\" does not exist, or is not executable" 失败，哪怕
   PATH 里就有那个文件（真机实测：Zotero 10.0.8 / Windows，PATH 含
   `C:\Python313`）。因此候选必须先用 `pathSearch` 解析成绝对路径——否则
   "用机器上已有的 Python"这条路永远不会触发，只会静默退回下载受管运行时。
   顺带把 javaLocator 的 PATH 搜索也收敛到同一份实现。
2. **不要给系统解析加会话级缓存**。第一版做了缓存，立刻被测试打脸：缓存会让
   "使用期间装上的 Python"看不见，也会让"卸掉的 Python"继续显示就绪。现在每次
   现探。

候选只收 `python3` / `python`（顺序即优先级）：Windows 的 `py` 启动器要带附加
参数，会让侧车命令形状变复杂，而真装了 Python 的机器上 `python.exe` 基本都在
PATH 上。

受管运行时的链路与 jar、JRE 同一形状：

1. 随包清单 `src/core/pdf/lib/PYTHON-RUNTIME.json` 声明"哪个平台取哪个构件、
   校验和清单在哪"（`src/core/pdf/scan/pythonRuntimeManifest.ts` 解析，六平台
   必须齐，缺一个该平台用户装不上）；
2. 安装时现取上游随发行版发布的 SHA256SUMS（信任锚），取出本平台构件的
   指纹——清单不存单构件指纹：一个发行版六个平台，逐个人工登记只会让人懒得
   更新，而"漏登记一个平台"比"不登记"更危险；
3. 字节必须过 SHA-256 才解包；镜像只送字节，对不上就换源（来源表由清单的
   `mirrors` + 规范源组成，探测竞速后整包下载，见
   `src/core/pdf/artifactAcquire.ts`——jar 与运行时共用的取件器，按目标 key
   去重）；
4. 解到暂存区、跑一次 `python -V` 探活、通过才原子换位：解压中断或架构不符
   都不占据正式位置；探活失败的状态行显示"未安装"而不是拿跑不起来的运行时
   当可用。

对账：`npm run check:python-runtime`（结构：平台齐全、文件名含发行标签、
可执行路径符合 install_only 布局、镜像唯一且 https、更新说明随数据带）；
`--online` 追加联网核对（每个构件名都在上游 SHA256SUMS 里、镜像可达）——在线
模式依赖外网，默认不进 CI。升级发行版的步骤写在清单的 `howToUpdate` 里。

已实测（2026-11-18）：发行版 `20261110`，CPython 3.12.16 的
install_only_stripped 构件六个平台齐备；`mirrors.cernet.edu.cn` 收录该发行版
且 SHA256SUMS 与 GitHub 逐字节一致（清华/阿里/腾讯/中科大/南大均未收录）；
win-x64 与 mac-arm64 两个构件已完整下载并核对指纹（355ee61b…、2f11b8aa…）。

入口：设置 → PDF 分屏翻译 →「识别运行时」的「检查状态 / 安装 / 修复…」
（`Zotero.ZTransplit.python`，进度窗显示在主窗口）。状态行区分来源：用的是
受管运行时还是机器上已有的 Python（`PythonRuntimeStatus.source`）。「安装 /
修复」始终装受管运行时——它是显式动作，用户要的就是插件自己那一份。本模块
只管解释器；侧车脚本落地与依赖安装由下一节的一键安装接着办完。

### 识别环境一键安装（sidecarEnv）

用户此前的路径是「自己装 Python → 自己 pip install → 自己抄一条命令进设置」，
三步任何一步卡住，扫描识别就用不上。`src/core/pdf/scan/sidecarEnv.ts` 把三步
合成一次点击，五步顺序即依赖关系：

1. 把随包的 `scan-sidecar/sidecar.py` 与 `requirements.txt` 落到数据目录
   `ztransplit/scan-sidecar/`——打包安装时脚本在 XPI 里，不能直接当命令执行。
   这一步每次都做（几 KB、不联网）：插件升级带来新版侧车时，已就绪的短路
   不能沿用盘上的旧脚本；
2. 解释器：按上一节的顺序解析——机器上已有合格的 Python 就直接用（依赖装入
   那个环境，UI 文案如实说明），已装好的受管运行时同样直接用；两者都没有才
   下载受管运行时。用系统 Python 时没有"安装运行时"这一阶段，进度直接进依赖；
3. `pip install -r requirements.txt`：并发探测 PyPI 简单索引取最快的一个，用
   pip 的 `--index-url` 传入（进程运行器不传环境变量，也不需要）。索引地址表
   与 jar 取件共用（`OdlJarDownloader.pypiIndexUrls`）——官方源的文件主机
   （files.pythonhosted.org）与索引主机（pypi.org）不是同一个域名，拿文件
   主机当索引会永远探测失败，只连通官方源的网络就装不上；
4. `sidecar.py --selftest`：构建识别引擎并预热模型权重——模型下载发生在安装
   阶段，而不是用户翻译到一半；
5. 把「"<python>" "<sidecar.py>"」写进 `pdfParser.scan.sidecarPath`，用户不
   需要手填任何命令。

依赖与脚本都已就绪、只差命令时（第 2–4 步的结果都在，只是偏好被清掉），整段
跳过，直接补写命令——那可能是几分钟到十几分钟，不该重跑。

安装标记 `env.json` 记下解释器、解释器来源（`pythonSource`：受管运行时还是
机器上已有的 Python）、脚本、索引源与引擎版本（`engineVersion`，自检时从引擎
读到，不是解释器版本），状态查询据此分四层报"未装解释器 / 缺依赖 / 命令没填好
/ 已就绪"，就绪时报出用的是哪一个解释器。

失败语义：任一步失败都抛带本地化文案的错误（pip 与自检的错误带上输出末尾
400 字——版本冲突、镜像缺件、架构不符都写在那里），且不写安装标记、不回填
命令，半成品环境不会被当成装好了。取消与超时单独归类：取消抛
`ZTransplitCancelledError`（名字识别，见 `core/pdf/CancelledError.ts`），
超时用单独文案说明等了多久——两者都不该显示成"安装失败"。已就绪时零网络
直接返回（脚本刷新除外）。

入口：设置 → PDF 分屏翻译 →「识别环境」的「一键安装 / 修复…」
（`Zotero.ZTransplit.sidecarEnv`，进度窗显示在主窗口；修复先删旧环境再装）。
「修复」删掉 `ztransplit/scan-sidecar/` 并清掉命令偏好，避免它指向失效路径。
这一行没有「检查状态」按钮（运行时、Java、解析组件三行都有），状态在面板
每次显示时刷新，否则已装好的用户每次打开设置看到的都是空白。
体积与耗时如实告知用户：首次安装下载几百兆（paddlepaddle 一个包就有 100–
186 MB，模型权重另算），弱网下可能持续十几分钟，UI 文案必须说清楚。

测试：`tests/unit/core/pdf/scan/sidecarEnv.test.ts`（假宿主全链路：五步产物、
pip 与自检的 argv、命令回填、已就绪零网络、脚本刷新、只差命令时跳过重装、
命令写入失败、四类失败不写标记、取消与超时分类、状态四层、清理与重装）。

### 进程运行器的 JVM 参数（runProcess）

`runProcess` 在 Windows 上会给参数最前注入 JVM 的 UTF-8 编码属性
（`-Dfile.encoding=UTF-8` 等，CP936 主机下中文路径与消息才能 round-trip）。
这些参数只对 Java 有意义：Python 见到 `-D` 会以 "Unknown option: -D" 退出
（退出码 2），因此注入改为按可执行文件名判断（java / javaw 才注入），Java
调用方显式传 `{ jvmEncodingArgs: true }`，侧车与受管 Python 显式传 `false`。
此前是无条件注入——扫描识别的每次 Python 调用都会失败，而测试全部 mock 掉
`runProcess`，覆盖不到。

## 质量门控

| 命令 | 覆盖 |
| --- | --- |
| `npx tsc --noEmit` | 主包（Zotero sandbox）类型 |
| `npx tsc -p tsconfig.node.json --noEmit` | Node 侧（测试、配置文件、脚本）类型 |
| `npx vitest run` | `tests/unit` + `tests/node`，纯 Node / jsdom |
| `npm run build` | 类型检查 + 打包出 XPI |
| `npm run check:structure` | S1–S9 包结构：manifest、图标、prefs 语法、偏好键双向一致、FTL 覆盖、chrome:// URL、SVG 角色、XPI 产物、无 leadero 可执行引用 |
| `npm run test:qa` | QA 资产自测：Zotero/fetch mock 自举 + structure-check 正控（无正控的校验器不能证明自己能抓问题） |
| `npm run check:jar` | 随包 jar 与 `PROVENANCE.json` 的 sha256 / 字节数对账 |
| `npm run check:python-runtime` | 随包 `PYTHON-RUNTIME.json` 的结构对账（`--online` 追加联网核对构件与镜像） |
| `npm run test:benchmark` | 版面保留翻译的评测基准：度量库自检 + 真机挑附件与真机门禁自检 + 与基线逐指标判回归。**只覆盖无头路径**，真机门禁要单独跑（见"真机门禁"一节） |

门禁之外有一条验收原则：**用户可见的失败必须如实报错，不做静默兜底**。兜底会把
可诊断的故障变成「看起来成功」的错误结果。这条原则来自 2026-11-11 对 Google 引擎
静默回退 Bing 网页端点的处置（CHANGELOG 1.21.0）：回退让用户在引擎实际不可用时
仍拿到结果，问题反而更难定位。同方向的先例还有批次失败必须带出每段的具体原因、
限流要给出可读的等待提示（1.16.0）、有道未公开错误码要在设置页给换引擎指引
（1.21.1）。

## 测试分层

| 层 | 位置 | 说明 |
| --- | --- | --- |
| 单元 | `tests/unit/` | 引擎分发、缓存、面板 DOM 行为、设置 pane 显隐与校验、朗读控制、JRE 托管安装中断安全（假宿主驱动真实 `JavaRuntimeManager`，含国内镜像取件/换源/兜底分支）、java 跨平台定位（内存虚拟文件系统驱动真实 `javaLocator`）、外部进程 runner 双分支（假 Subprocess/nsIProcess 驱动真实 `runProcess`）、Unicode 探针 fail-closed 判定逻辑（假进程库存/命令执行器驱动 `windows-unicode-probe-gates.mjs`） |
| 单元（真实网络，默认跳过） | `tests/unit/core/pdf/jreMirrorE2E.test.ts` | `ZT_E2E_NETWORK=1` 启用：真实 fetch/文件系统/子进程桩掉宿主边界，跑完整「官方校验和 → 国内镜像取件 → tar 解压 → java 探测」链路，数据目录用中文路径（覆盖 Windows 代码页问题） |
| Node 集成 | `tests/node/` | ODL JSON 适配、版式渲染往返、分屏同步、真实 fixture |
| 真机 | `scripts/qa/real-machine.mjs` | 在真实 Zotero（隔离 profile + 数据目录）里装载构建产物，驱动真实 DOM / 菜单 / 网络 / Java 流水线 |
| 真机（进程 runner） | `scripts/qa/windows-unicode-probe.mjs` | 隔离诊断插件把生产 `runProcess`/`execJar`/`parsePdfToJson` 打包进真实 Zotero（GUI/headless），验证 Windows Unicode 参数、双流捕获、超时/取消进程树终止与失败诊断 |

### Windows Unicode 进程 runner 回归

`scripts/qa/windows-unicode-probe.mjs` 是可复用启动器：它把
`scripts/qa/windows-unicode-probe-entry.ts`（import 生产 `runProcess` 等导出，
不复制 runner）用 esbuild 打成探针 bundle，装进隔离 profile/data 的诊断插件，
在真实 Zotero 中自动执行场景并写 `<out>/runs/<mode>-<ts>/results.json`。
fixture 源码与编译产物、PDF 副本、profile、日志一律落在输出根
（默认 `D:\Develop\Misc Workspace\archive\z-transplit-issue-1-regression\`）。

清理与汇总的判定逻辑集中在 `scripts/qa/windows-unicode-probe-gates.mjs`
（无副作用、可注入假进程库存/时钟），失败一律 fail-closed：清理前必须按
当前 executable + 命令行中 `-profile` 参数的完整值（非子串）核对进程身份，
规范化后精确比较（观测失败不杀、历史 root PID 单独不足以开杀）；结果集必须
完整覆盖权威场景列表、匹配本 run/mode，且 deadline、probe-fatal、启动失败、
观测失败都会使顶层非零退出。PID 查询仅「成功且结构合法的空结果」可判消失，
单次查询带终止边界（超时杀掉并回收自有查询进程）。`MOZ_HEADLESS` 按模式显式
设置/清除，过滤后的启动参数与相关环境键记录在 run-manifest。判定逻辑的永久
自测在 `tests/unit/qa/windows-unicode-probe-gates.test.ts`，只用假进程库存，
不触碰真实进程。

```bash
node scripts/qa/windows-unicode-probe.mjs --mode gui        # 有界面 GUI（验收项）
node scripts/qa/windows-unicode-probe.mjs --mode headless   # headless 补充回归
node scripts/qa/windows-unicode-probe.mjs --mode both       # 顺序执行两种模式
# 可选：--zotero / --java / --jar / --remover-jar / --out / --javac
```

### 真机测试（实机）

`scripts/qa/real-machine.mjs` 用一个独立 bootstrap 插件（`scripts/qa/driver2/probe.js`,
注入到构建产物的副本里，不改发布物）在真实 Zotero 中执行探测，通过
`D:\zt-qa\command.json` / `result.json` 交换命令与结果：

```bash
QA_EXTRA_PREFS=/path/to/extra-prefs.json \
     node scripts/qa/real-machine.mjs boot        # 启动真实 Zotero 并等待探针就绪
node scripts/qa/real-machine.mjs send <action> [arg]     # 调用一个探针 handler
node scripts/qa/real-machine.mjs log                     # 查看 Zotero 调试输出
node scripts/qa/real-machine.mjs shoot                   # 结束
```

`boot` 建议带上 `QA_EXTRA_PREFS`，指向一份仓库外的引擎配置 JSON（接口地址、密钥、
模型、目标语言）。启动器会整份重写 profile 的 `prefs.js`，不设这个变量就会把引擎
配置冲掉；随后偏好迁移按界面语言重设默认引擎，所有翻译请求在发出前就中止。表现是
交并比 0.000、满页未翻译，看日志容易误判成产品故障。

可用 action：`ping`、`snapshot`、`introspect`、`reader`、`selectText`、`paneFlow`、
`bilingual`、`readAloud`、`menus`、`itemtree`、`tools`（工具菜单「生词本」入口检查）、
`prefs`、`pipelineViaMenu`、`splitPanes`、
`attachments`、`verifyPdf`、`installPdf`、`setPref`、`capabilities`、`locales`、
`allPanes`、`sectionState`、`listCommands`、`odlStatus`（解析组件状态检查，直调
`Zotero.ZTransplit.odlJar.getStatus`）、`odlInstall`（解析组件下载/修复入口）、
`odlHashProbe`（宿主 WebCrypto 大文件哈希探测）、`odlZipApi`（nsIZipReader
真实接口面与 findEntries/extract 行为探查）、`pyStatus` / `envStatus`（识别
解释器与识别环境状态，直调 `Zotero.ZTransplit.python.getStatus` 与
`sidecarEnv.getStatus`——这两个查询会真的起进程探活，是"系统 Python 在 Zotero
自己的进程环境里找不找得到"唯一能在真机确认的地方）。

多会话隔离：通道根目录默认 `D:\zt-qa`，可用环境变量 `QA_ROOT` 覆盖（启动器与
探针副本同步改写，`shoot` 只结束当前根目录下的实例）。私有根目录名避开 `zt-qa`
子串，即可与上游 leadero 共用同一套默认路径而互不干扰。

探针补充命令：`scripts/qa/driver2/probe-extra.js` 存在时，启动器会在 `probe.js`
之后、`startProbe()` 之前用同一个作用域加载它，直接往既有 `PROBE_CMDS` 上挂命令。
单独一个文件是为了不改动 `probe.js` 本体——它可能带着其他轮次未提交的改动。
现有补充命令针对 Zotero 10 SDT 阅读模式的 iframe 文档（`probe.js` 的 `selectText`
选的是 pdf.js 文本层，SDT 模式下该层被隐藏，选不中）。

阅读器类型门控的补充命令：

- `kindGate {kind}`（`pdf`｜`snapshot`｜`epub`）：从 `<QA_ROOT>\fixtures\`
  导入并打开对应类型的附件，回报「翻译」区块的渲染与隐藏态、双语控制条、
  工具栏双语按钮、阅读器右键子菜单在真实宿主里的呈现，以及宿主自己算出的
  划词浮层参数。快照类型还会驱动一次真实选区（模拟 `_gotPointerUp` 后派发
  `selectionchange`），验证选区文本端到端送达面板。fixture 缺省在
  `<QA_ROOT>\fixtures\qa-reader-kind.<ext>`；EPUB 夹具由
  `python -I scripts/qa/make_epub_fixture.py scripts/qa/fixtures/qa-reader-kind.epub`
  生成（最小合法 EPUB 3，仓库内已提交）。
- `shotWindow {path}`：进程内 `drawWindow` 截取主窗口存 PNG。启动器侧的
  `PrintWindow` 对部分 Gecko 合成层不可靠——实测阅读器画面能抓到、右侧上下文
  面板抓不到；`drawWindow` 画的是屏幕真实合成的结果。

两个真机教训（都已钉进单元测试）：阅读器标签页的条目面板渲染的是附件的父
条目，区块门控必须先解析当前标签页的阅读器实例；快照阅读器没有
`_selectionRanges`，选区文本只由划词弹窗事件承载。

排版/引擎相关的真机发现都建议带上 `docs/screenshots/` 截图归档（本轮阅读器
类型门控的四张在 `docs/screenshots/reader-kind/`）。

#### 版式与扫描件夹具

原有两篇夹具都是「HTML 经无头 Edge 打印成 PDF」的产物，但转换命令没有入库，
加夹具只能靠猜。`scripts/qa/make_pdf_fixtures.py` 把这一步固化，一次生成五篇：

| 夹具 | 版式 | 专门暴露什么 |
|---|---|---|
| `formula-dense.pdf` | 双栏 | 编号独立公式、行内公式、公式引用句；含希腊字母与不等号的统计段（喂 `isFormulaParagraph` 误报）；`a² + b² = c²` 这类不含符号类字符的算术式（喂漏报） |
| `three-column.pdf` | 三栏带栏线 + 跨栏标题 + 通栏图 | 栏检测缺失、栏间文字串位 |
| `landscape-slides.pdf` | `@page { size: A4 landscape }`，大字号标题 | 非纵向页面、通栏、大字号 |
| `scanned-sample.pdf` | 纯位图，无文本层 | `textLength` 判不到字符 → scanned 分支 |
| `scanned-degraded.pdf` | 同源位图 + 损坏的 ToUnicode 文本层 | `saneRatio` 低于 0.9 → degraded 分支 |

```
python scripts/qa/make_pdf_fixtures.py
```

两个实现要点，都是实测踩出来的：

- 脚本不用 `python -I`。它要 import 用户 site-packages 里的 pymupdf，隔离模式
  看不见；它读的外部文件只有仓库自己的 `reading-brain.pdf`，HTML 全是文件内
  常量，没有需要 `-I` 防的不可信输入。
- 扫描件的乱码文本层不能直接插乱码字符。分类器认定的乱码是三样——C0/C1 控制符、
  私用区码位、替换符；实测 C0 控制符能被 pymupdf 原样往返但 PDFBox 会整个丢掉，
  替换符与私用区码位则被 pymupdf 在插入时换成间隔号（不在乱码类里）。可行的
  做法是先按原位插一遍正常文字（白色，看不见），再给字体的 ToUnicode 表挂一张
  把部分码位指向私用区的 CMap——字形由字体编码决定，画面仍是干净扫描图，提取
  则拿到私用区乱码，这正是真实世界里映射损坏那种 PDF 的成因。

在真机上跑某一篇：

```
node scripts/qa/real-machine.mjs send installPdf D:\github_code\z-transplit\scripts\qa\fixtures\<夹具>.pdf
node scripts/qa/real-machine.mjs send pipelineStart
node scripts/qa/real-machine.mjs send translated      # 轮询到译文附件出现
node scripts/qa/real-machine.mjs send openShot '{"id":<译文附件 id>,"path":"D:\\zt-qa\\<名>.png"}'
```

这五篇的字号与元素类型分布已统计（用于定「图内文字」的识别规则，见
`src/core/pdf/translation/figureTextFilter.ts` 的既有讨论）：图内标注的字号在
6.0 到 6.8 磅之间，各篇正文的主导字号在 8.5 到 11 磅之间，而最小的正文类元素
（图题、参考文献）不低于主导字号的 84%。

#### 评测基准（scripts/qa/benchmark/）

在此之前，版面质量只有一种验证方式：截图，人眼对照。截图给不出可复现的答案，
八个版式修复批次每一批都要回答「修好了还是修坏了」，没有基准就只能每批重新
看一遍图。这个目录把这件事变成数字。

三个文件，经文件交换数据，互不 import：

| 文件 | 职责 |
|---|---|
| `metrics.py` | 只放「怎么算数」。A/B/C 三组指标全是纯函数，带 `--selftest` |
| `run.py` | 只放「怎么跑」。调解析器、跑无头渲染、出报告、判门禁 |
| `render-entry.ts` | 无头渲染驱动，esbuild 打包后由 Node 执行。是基准与产品代码之间唯一的接触点 |

`run.py` 的 assemble 模式走的是 `adaptOpenDataLoaderJson` →
`odlAnalysisToAssembly`，render 模式走 `renderOverlayTranslated`——同一条装配与
渲染代码，只是不走适配器。因此基准量的是产品自己的排版逻辑，不是复刻品。

```
python scripts/qa/benchmark/metrics.py --selftest      # 37 条合成扰动断言
python scripts/qa/benchmark/run.py --regen-keys         # 从夹具 HTML 重生成答案键
python scripts/qa/benchmark/run.py                      # 跑全部数字版夹具
python scripts/qa/benchmark/run.py formula-dense        # 只跑一篇
python scripts/qa/benchmark/run.py --write-baseline     # 产基线（第一跑只做这个）
python scripts/qa/benchmark/run.py --gate               # 与基线比，判回归
python scripts/qa/benchmark/run.py --ocr                # 扫描件层
python scripts/qa/benchmark/run.py --real-machine formula-dense   # 真机抽查
python scripts/qa/benchmark/run.py --real-machine --reuse-translated formula-dense
```

真机抽查有两档。默认档会重新点火流水线，全新 profile 的第一次要反复重试
「PDFViewerApplication not ready in reader iframe」，实测十分钟以上，慢在与版面
无关的一次性初始化上。`--reuse-translated` 不重点火，直接度量库里已有的译文附件
（打印文件的修改时间，避免拿一份旧文件得出一个看起来新鲜的结论）——只要比对数字，
这一档就够了。

答案键（`answer-keys/*.json`）只存语义真值：元素类型、顺序、文本、是否公式段、
标题层级、表格行列、栏数、横版标记。坐标一概不记——HTML 没有页的概念，坐标由
度量端按文本相似度与解析器产出配对，避免手抄坐标出错。公式的边界样本是内容推导
出来的：通篇符号密度跨过阈值 2 的非公式段记 `false-positive-bait`，含上标/属于/
子集/空集/真减号这些不在符号类里的字符的记 `false-negative-bait`。

三组指标：

- **A 组 解析层**：原文 PDF 经解析器得 JSON，与答案键比。公式判域的精确率与
  召回率（含逐案表）、段落匹配 F1（按类型分组）、栏串位率、标题层级一致率、
  表格结构误差、阅读顺序 Kendall tau、图区检出。
- **B 组 端到端层**：无头渲染产出译文 PDF 后度量。边界框交并比（BabelDOC 论文
  的 BIoU，另拆出覆盖率与框内滞留率）、每页未翻译块数、越界计数、字号保持率、
  遮罩侵入（压到别段或图区表格区）、框外像素差异、原文残留率、渲染器统计。
- **C 组 扫描件层**：侧车产出对 `reading-brain.pdf` 的已知原文。字符错误率、
  词错误率、段落召回、坐标交并比、阅读顺序。本机推理跑不通（见
  「扫描件链路的真机试装结果」），这一组现在必然报 `unavailable`，不许假装通过。

坐标系全文只有一套：PDF 用户空间，原点在页面左下角，y 向上。解析器的
`bounding box` 直接可用；pymupdf 的 span bbox 与 drawings rect 是左上原点 y 向下，
必须先翻。忘这一步会让所有交并比整体镜像，而数字看起来仍然「合理」——所以翻转
函数只有一个入口 `flip_y`，并且自检里有一条专门断言它。

三条设计约束，都是踩过才写下来的：

- **门禁判相对回归，不判绝对阈值。** 当前代码是带着八个批次要修的缺陷的，用
  当前状态定绝对阈值，等于把要修的缺陷一起冻进门禁。第一跑 `--write-baseline`，
  人工核对后提交 `baseline.json`；之后任何指标朝坏方向越过容差即失败（交并比类
  0.02，比率类 0.01，计数类 0）。绝对底线只有两条：框外像素差异不大于 0.002
  （沿用原型那个跑过 14 个文档的探针的阈值）、交并比大于 0。
- **指标抓不住扰动比没有指标更糟。** 自检用合成小样本断言每个指标都能抓住已知
  扰动：译文搬到框外，交并比必须塌成 0；白遮罩盖住邻栏，侵入必须报；盖掉框外
  内容，像素差异必须大于 0。这条纪律真抓到过两个 bug——生成器的终止分支写成
  `return` 而非 `yield`，门禁因此一个指标都比不了、永远说绿。
- **真值下标与解析器块下标是两个编号空间。** 答案键 30 个元素、解析器 62 个块
  （表格单元格与图内标注都算块），直接拿两边的 order 集合求交，只在两边条数
  恰好相等时碰巧正确。公式三项曾因此在 `formula-dense`（26 对 26）上数字全对、
  在 `attention-reading`（30 对 62）上恒为 0。现在三项都经配对换算，自检里有一条
  专门构造错开下标的用例钉住它。

第一跑的数字（2026-11-20，合成译文长度比 0.55）：

| 夹具 | 公式精确率 | 公式召回率 | 段落 F1 | 栏串位率 | 交并比 | 框内滞留 | 框外像素差异 |
|---|---|---|---|---|---|---|---|
| reading-brain | — | — | 1.000 | 0.000 | 0.813 | 0.970 | 0.00000 |
| attention-reading | 1.000 | 1.000 | 0.652 | 0.032 | 0.752 | 0.938 | 0.00000 |
| formula-dense | 0.571 | 1.000 | 1.000 | 0.038 | 0.785 | 0.974 | 0.00000 |
| three-column | — | — | 0.894 | 0.115 | 0.729 | 0.924 | 0.00000 |
| landscape-slides | — | — | 0.813 | 0.000 | 0.705 | 0.899 | 0.00000 |

第三批批次 1（公式链路粒度）修完之后的数字，同一天、同一套夹具：

| 夹具 | 公式精确率 | 公式召回率 | 段落 F1 | 交并比 | 公式子区间标记 | 截图回贴 | 渲染含公式段 |
|---|---|---|---|---|---|---|---|
| reading-brain | — | — | 1.000 | 0.813 | 0 | 0 | 0 |
| attention-reading | 1.000 | 1.000 | 0.652 | 0.753 | 2 | 1 | 1 |
| formula-dense | **1.000** | 1.000 | 1.000 | 0.782 | **25** | **4** | **11** |
| three-column | — | — | 0.894 | 0.729 | 0 | 0 | 0 |
| landscape-slides | — | — | 0.813 | 0.705 | 0 | 0 | 0 |

四项变化的含义：

- **精确率 0.571 → 1.000**。三个统计正文段（答案键 order 14、18、22）不再被
  整段判成公式区。判据从"只数公式字符匹配次数"改成"公式字符够多 **且**
  长度不小于 4 的拉丁实词不超过一个 **且** 汉字不超过 8 个"。
- **公式子区间标记 0 → 25**。这是新增的观察项，数的是装配层写进送翻译文本的
  `$...$`对数。此前恒为 0，因为链路只做整段替换，行内公式从来没有机器可判的
  边界。`a² + b² = c²` 这类上标算式从漏报变成被圈住。
- **截图回贴 7 → 4**。截图从默认行为降级为兜底：只有拿不到 LaTeX 的区域才贴。
  三个误报段不再被原文截图盖死，这正是精确率修复的直接收益。
- **渲染含公式段 0 → 11**。新增的 `stats.formulasRendered`，数的是译文 PDF 里
  真的画出了公式的段落数。合成译文现在会原样带回 `$...$` 子串，模拟一个遵守
  公式保护契约的引擎；此前它生成纯中文，这项恒为 0，保护层的往返没有任何
  端到端度量。

仍然没解决的两件事，留给后面的批次：`three-column` 的栏串位率 0.115 与偏低的
交并比是解析器把中段多栏并成了一个横跨两栏的大块（第三批批次 2 的目标）；
五篇的原文残留率全是 1.000——叠加模式的遮罩只遮画面，文本层里原文一个字符都没
少，读者复制全文会复制到原文（第三批批次 7 的目标）。批次 1 顺带补上了删除端
与渲染端的几何对齐（裁剪后外扩 1 磅、越界框过 MediaBox），但那要等删除器真的
跑起来才看得出来。

### 第三批批次 2（栏检测与全宽段落）

先说结论：`three-column` 的交并比从 0.729 升到 0.759，`attention-reading` 从
0.753 升到 0.773，两篇的遮罩侵入段落从看不见的 0（度量有缺陷）变成 12 与 8，
再降到 0。`stats.overflowed` 五篇全为 0，没有上涨。

批次 2 与前两批最大的不同：**修正缺陷会让现有指标先变差，所以度量侧必须先改**。

根因不是"缺少栏检测算法"，是解析器把多栏流式排版并成了一个块。用 PyMuPDF 量出
真实几何：`three-column` 那个宽 334.83 磅的块，边界框是第一栏底部两行
（x 42.75–201.66、y 511.58–532.24）与第二栏顶部六行（x 218.67–377.58、
y 665.33–733.99）的并集。同一缺陷在 `attention-reading` 第 2 页也存在：一个宽
504.73 磅、高 251.26 的块，几何上完整包住同页另外 10 个块。所以修法必须通用。

**度量侧两处修正。** `_mask_ownership` 的判据原本是
`mask.intersect(box) - owner.intersect(box) > 1.0`。当跨栏大框是主人且完整包含
邻段时，两个交集相等，差值恒为 0——真实的侵入被减掉了，`three-column` 的这项
指标因此永远是 0，而那正是缺陷最严重的一篇。改成不减法：段落框理论上互不重叠，
遮罩压到别人就该报。`column_bleed` 的栏宽原本按"页宽除以答案键栏数"算，三栏得
198.32 磅，比真实栏宽 158.906 磅高估四分之一，导致坐标轴标签那行差 2 磅落选；
改成从同页段落框投影实测栏宽（取众数，并用"至少两个块或总数的四成"挡住横版
幻灯片那种众数落在 8 磅刻度标签上的情形）。同时新增 `mergedBlockRatio`：边界框
完整包含至少三个同页其它段落的块占比，它直接度量"合并块吞掉邻段"这个实际问题。

**装配侧新增 `src/core/pdf/translation/columnLayout.ts`。** 栏检测按覆盖计数做，
不按布尔投影：通栏元素（图注、通栏标题、坐标轴标签）横跨整页，会把栏间空白缝
起来，三栏夹具上用布尔投影整页横向无一空隙，一条栏界都找不到；而栏间空白只被
这几个通栏元素经过，覆盖数远低于栏内区域（三栏实测栏内 8 到 11、空白 2）。跨栏
识别用两个判据取或：完整包含至少三个同页其它块（直接证据，通栏标题虽宽但不包住
别人），或跨越至少两个栏带且块高超过字号 18 倍（兜底邻居也被吞掉的情形）。

**片段几何调了两级，都是实测逼出来的。** 第一级：y 范围取栏带内兄弟块未占用的
最大空隙，恢复出的片段比真实内容高 6.77 与 7.09 磅，正好盖住邻段第一行——那两层
是邻段边界与真实内容之间的栏内留白，实测为字号的 0.797 与 0.834 倍。于是在顶到
邻段边界的那些端上按 0.8 倍字号收缩，合并块边界框自身的两端不收缩（那两端与
真实内容的起点终点分毫不差）。收缩后遮罩侵入从 4 处降到 0。第二级：片段横向边
界原本取栏界，而栏界是栏间空白的中点，落在空白里——`attention-reading` 第 2 页
栏界 297.5，真实栏缘却是 284.62 与 310.13，按栏界切会让片段向右伸进第二栏十二磅
多。改成用栏带内兄弟块的 x 极值夹，三栏那两段的横向边界从此与 PyMuPDF 量出的
真实矩形片完全一致。

**`mergedBlockRatio` 没有归零，这是度量口径不是修复失败。** 它量的是解析器产出
（`flatten_odl(odl_doc)`），而修复在装配层——解析器照样吐出那个合并块，装配层
把它切开。它的作用是发现缺陷的探测器：参数或引擎版本变化导致合并块增多时它会
报警，但它不随修复变化。`crossColumnRatio` 从 0.115 涨到 0.154 同理，纯粹是栏宽
口径从"页宽除以栏数"改成实测之后，阈值从 277.8 降到 222.47，坐标轴标签那行这才
被计入——度量变准了，不是产品变差。**因此基线重新生成过一次**，`baseline.json`
写于 2026-11-21 00:55，五篇的遮罩侵入段落与 `stats.overflowed` 都是 0。

批 2 新增 `tests/node/column-layout.spec.ts` 共 35 条，测试数据是五篇夹具的真实
块框（基准数据在仓库外，所以抄进来而不去读）：栏界在三栏得两个、双栏得一个、
单栏与横版两页都得零个；跨栏识别在两个已知实例上命中、在两页其余 52 个块上全不
命中；片段几何对着 PyMuPDF 量出的真值逐项比对，并逐对检查片段不压到同栏任何
兄弟块。

### 第三批批次 3（图内文字）

这一批没有改产品代码，改的是"这件事能不能看见"。

先说清一个此前没人发现的事实：`figureTextFilter` 这个模块想实现图片区域文字整体
排除——不翻译、不画遮罩、不删原文、不叠印译文。它有 8 条单测、有页级包装护栏、
注释把设计意图写得很清楚。**但它在真实数据上从未生效过一次。** 它依赖删除器的
`--inspect` 模式报告"含文字表单对象"的边界框，而对五篇夹具实跑
`java -jar ztransplit-region-text-remover.jar --inspect three-column.pdf`，输出是
`inspect forms=0`——一篇都没有。三栏的图是 PDFBox 画的纯矢量图，文字在页面层而不
在表单对象里，`--inspect` 的结构假设不成立。同时无头基准根本没有调用这个过滤
（`render-entry.ts` 的 `assemble()` 只走 `adaptOpenDataLoaderJson` →
`odlAnalysisToAssembly`），所以两条路径在图内文字上"一致地"都不排除。

后果已用渲染证实。三栏的坐标轴变成中文：纵轴刻度是 `置信`、`测量`、`后续`，横轴
`Wk 1 Wk 3 Wk 5 Wk 6` 变成一行中文，图例变成 `结果支持注意力` 与
`资源重组的解释`，而数据线与图框还是原样。真机上原文会被删除器删掉，所以只剩中文
刻度。

**新增 `parse.figureText` 度量**，三个数字层层递进：

| 夹具 | 真值 | 检出 | 当正文处理的段落 |
|---|---|---|---|
| three-column | 9 | 9 | 5 |
| landscape-slides | 12 | 12 | 6 |
| attention-reading | 15 | 15 | 7 |
| reading-brain / formula-dense | 0 | 0 | 0 |
| 合计 | 36 | 36 | 18 |

`truth` 来自夹具 HTML 的 SVG `<text>` 节点——图内文字在夹具里全部写成 SVG 文字
节点，`FixtureHtmlParser` 新数的，与解析器无关。`detected` 是判据从源 PDF 检出的
跨度数，用来验证判据本身：**36 对 36，零误报零漏报**。`paragraphs` 才是产品行为：
18 个装配段落被当正文翻译、画遮罩、删原文、叠印译文，与 ODL 块一一对应（三栏正是
`30`、`15`、`0`、`Wk 1 Wk 3 Wk 5 Wk 6`、`Shallow sensor Deep sensor` 这五段）。

判据是两条同时满足：字号小于该页文字跨度字号中位数的 0.8 倍，且跨度中心落在矢量
路径簇内。两个设计点都是实测逼出来的：

- **中位数不用众数**。横版幻灯片那页的字号众数是 6.75，那正是图内文字的字号——
  按众数取阈值会得 5.40，一篇图内文字都检不出。中位数 10.24 正常。自检里有一条
  断言专门照那页的真实分布合成数据钉住这个反例。
- **矢量簇条件挡住表格误伤**。attention-reading 页 1 的表格文字字号 8.20，与中位
  数 8.80 的比值 0.93，过不了字号这一关；簇条件再兜一层。簇由路径包围盒按页高
  3% 间隙贪心合并，阈值故意取粗——三栏的装饰栏线与图只隔 6.8 磅，任何精细阈值都会
  把它们并成一簇，而并成一簇不可怕，簇内正文靠字号条件挡掉。

**度量过程中的一处自我纠正**：段落配对最初用"段落中心落在任一检出跨度内"，结果
三栏只数出 3 段。原因是 `Wk 1 Wk 3 Wk 5 Wk 6` 是 4 个跨度并成一段，段落中心落在
`Wk 3` 与 `Wk 5` 之间的空档里，按中心判把这段整个漏掉——而它恰恰是最显眼的一处
图内文字。改成按"段落框与检出跨度框有交集"判定，五篇各自数出 5、6、7 段，与 ODL
块一一对应。

**顺带修掉一个会静默吞数据的坑**：`--regen-keys` 是全量覆盖，而 `columnLeftEdges`
是批 2 手工补进去的实测真值、`summary()` 产不出它——跑一次 regen 就会把它清掉。
`regen_keys` 现在会在写文件前把"旧文件有、新产出没有"的保留字段合并回去，并打印
合并了什么。

**判据的适用边界要说清楚**：五篇上零误报零漏报，不代表普遍成立。脚注、上标、
参考文献小字号在别的文档上可能落进"字号小于中位数 0.8 倍"里，矢量簇条件能挡掉
一部分（这类文字通常不在图形区域里），但不能全挡。所以这一项是观测值，产品侧真要
改行为时需要在更多真实文档上验证。

产品侧第一版可以只用字号判据：ODL 已经给了每段的 `fontSize`，不需要新的图区输入；
矢量簇条件要等产品侧能拿到绘图路径（pdf.js 的 operator list）再补。翻不翻图内文字
仍然是待定的产品决策，这一批只是把规模摆到了桌面上。

### 第三批批次 4（遮罩与颜色）

又是同一类问题：接口留好了、注释写清了、渲染端等着了，实现不存在。

`translationIR.ts` 的 `Paragraph.backgroundColor` 有一条写得很完整的注释——页面背景
填充色，"When known, the white cover-up mask uses this instead of opaque white so
colored callouts / code blocks / striped table rows aren't punched through"。
渲染端两处遮罩绘制（`LayoutPreservingRenderer.ts:310` 的叠加路径与 `:499` 的正常
路径）从加上这个字段那天起就在读它，读不到才退回白色。**但没有任何代码给它赋值**，
所以遮罩永远是纯白。

已量出打穿规模（遮罩 = 段落框外扩 1 磅，与源 PDF 的非白填充矩形求交）：

| 夹具 | 打穿遮罩数 | 打穿面积 | 涉及颜色 |
|---|---|---|---|
| landscape-slides | 5 | 12030 平方磅 | 通栏浅蓝横幅 `(0.933, 0.949, 0.973)` |
| attention-reading | 17 | 6952 平方磅 | 表格表头浅灰斑马纹 `(0.937, 0.937, 0.937)`、表格线深灰 |
| 另三篇 | 0 | 0 | — |
| 合计 | 22 | 18982 平方磅 | |

横版那一篇最显眼：一块通栏浅蓝背景条被 5 个遮罩打成白色。这正是注释里点名的
"striped table rows aren't punched through"。

**产品侧新增 `src/core/pdf/translation/backgroundFill.ts`。** 项目没有 pdfjs-dist
依赖（产品用的是 Zotero 阅读器内部的 pdf.js，无头环境拿不到），但 pdf-lib 能读内容
流：`page.node.Contents()` 拿到流（可能是单个，也可能是流数组套间接引用，都要处理），
用 `DecompressionStream("deflate-raw")` 剥掉 zlib 的 2 字节头与 4 字节校验和后解开，
再跑一个图形状态机——`q`/`Q` 保存恢复 CTM 与填充色，`cm` 左乘 CTM，`rg`/`g`/`k`
设色，`re` 与"四角构成轴对齐矩形"的 `m`/`l` 路径出矩形，`f` 时按 CTM 变换记录。
坐标对齐已验：横版横幅变换后是 x 45–796.5、y 396.21–479.46，与 PyMuPDF 的
`flip_y` 差不到 0.05 磅。

**度量侧新增 `layout.mask.punch`**，判据是「遮罩压在某个非白填充区域上，且两者颜色
不同」。遮罩用了正确的背景色时颜色一致，不算打穿。修复后五篇全部归零，交并比一篇
未降，`stats.overflowed` 仍为 0。

实现过程中被实测逼出五处修正，每一处都是"看起来对、跑出来错"：

- **`cm` 的顺序反了**。PDF 规范是 `CTM_new = M × CTM_old`，我写成了 `CTM × M`。
  两层 cm（外层缩放加 y 翻转、内层缩放加平移）反序后平移从 (45, 790.92) 变成
  (187.5, 2024.88)，矩形整体跑出页面。
- **路径结束操作符漏了三类**。只清 `f` 不够——`S`（描边）、`W`/`W*`（裁剪）同样
  结束当前路径。漏掉它们会让上一个 `re` 残留在待填充队列里，被后面某次毫不相干
  的 `f` 按当时的填充色再收一遍：三栏那个图背景框因此被收成一白一橙两个坐标完全
  相同的矩形（`re` 之后跟的是 `S` 而不是 `f`）。
- **细长条必须挡掉**。栏间分隔线宽 0.75 磅、表格边框线宽 0.7 到 0.8 磅，颜色都是
  深灰。拿它们当背景色会把遮罩染成灰，译文直接不可读。五篇上真正需要保留的背景最窄
  也有 30 磅（表格表头斑马纹的单元格），与 0.75 之间隔着四十倍，取 2 磅一刀切开。
- **`node:zlib` 进不了插件构建**。esbuild 直接报 "Could not resolve"。改用
  `DecompressionStream`——Zotero 7 所用的 Firefox 与 Node 18+ 都有，两边共用一份
  实现，与 `zlib.inflateSync` 的结果逐字节比对过。
- **Contents 可能是流数组套间接引用**。pdf-lib 自己保存出来的 PDF 就是这个形态，
  不解析引用会一页都采不到。

**判据的适用边界**：只收矩形填充（`re`，或四角构成轴对齐矩形的 `m`/`l` 路径），折线
填充一律不收——三栏那条橙色折线是 192 段的路径填充，包围盒横跨大半个图区，收了会把
遮罩染成橙色。位图背景、XObject 内的填充、`gs`/ExtGState 里的颜色、着色片一概不
支持；遇到就跳过，**跳过意味着该页拿不到背景色，遮罩退回白色，即维持现状**。所以
最坏情况是不比现在差，不会把遮罩染成错颜色。这是一个增强，不是保证。

遮罩仍比背景区域大 1 磅，外扩的那一圈会落在背景之外露出一线异色。这是既有行为，
本批未动。

**基准不覆盖什么，说清楚免得误信。** 无头路径不走
`src/core/pdf/translation/opendataloaderSplitAdapter.ts`，因此不覆盖：译文附件创建、
进度汇总、白页兜底合并模式，**以及扫描页与劣质文本层页的 OCR 路由**（这条第三批
批次 6 补上，见该节的度量）。页面范围选择原本也在这份清单里，已由
`--real-machine-pages` 补上（见下面"页码范围真机抽查"）；OCR 路由也由
`--real-machine-scan` 补上了路由那一段（识别本身本机跑不了，见该节）。公式截图的
取图路径也不等价——无头用 pymupdf 渲染同一块区域，真机是借阅读器的活 pdf.js 实例；
截图内容等价，取图路径不等价。这几块只能靠 `--real-machine` 抽查确认，那也是它存在
的唯一目的：不是每批都跑，是回答「无头路径可不可信」。


**原文删除曾是这里唯一"真机测得、无头从来没测过"的一环，第三批批次 7 补上了旁路
测量**：无头路径现在用装配层产出的同一份区域文件跑一遍删除器，再量删完的 PDF 还剩
多少原文（`removal.requested` 与 `removal.residueRatio`）。它不改变译文 PDF 的产出
路径，是一次独立测量，所以上面的版面指标一项都没动。仍然只有真机覆盖的是：删除结果
真的被用于渲染（无头渲染的一律是未删的源）、删除失败时管线的回落编排、以及
`--inspect` 那条图片区域排除路径。

区域文件的**参数**现在两侧也对齐了：旋转与页面尺寸都从源 PDF 读，再照产品
`buildRemovalRects(assemblies, translatedSets, pageSizes, pageRotations)` 的次序传。
此前无头驱动页面尺寸传 `undefined`（等于不裁剪），于是它量到的区域比产品实际删的
宽——产品那侧用装配层估的页面尺寸，横版文档上会估窄（见下面"真机抽查五篇全覆盖"
里那个 24 个字母的残片）。绕过了调用点，就绕过了缺陷。

不过对齐参数不等于两条路径等价。**字号就是反例**：无头五篇的
`layout.fontSize.below06Ratio` 全是 0.000，真机最高 0.321——合成译文长度受控，
渲染端那两条杠杆根本不会启动。所以真机另有一份基线，见"真机门禁"一节。

第一次真机抽查（2026-11-20，`formula-dense`）给出的答案是无头路径在版面指标上
可信，在原文删除上完全没覆盖：

| 指标 | 真机 | 无头 |
|---|---|---|
| 交并比 | 0.723 | 0.785 |
| 框内滞留 | 0.974 | 0.974 |
| 每页未翻译块 | 0 | 0 |
| 遮罩侵入段落 | 0 | 0 |
| 框外像素差异 | 0.00000 | 0.00000 |
| **原文残留率** | **0.000** | **1.000** |

交并比差 0.06 是译文长度不同造成的，不是缺陷：真机走模拟引擎，无头走长度受控的
合成译文，两者填满框的程度本就不同。四项版面指标完全一致，说明无头路径复现的装
配与渲染和真机是同一条。

原文残留率那一行的 1.000 对 0.000 是真发现：真机跑通了
`ztransplit-region-text-remover.jar`，原文被真的从内容流里删掉了（所以译文 PDF
里一个白遮罩都没有，`maskOriginalText` 传的是 false）；无头路径不跑删除器，原文
整个留在文本层。这正是上面列的不覆盖项，现在有了数字——第三批批次 7 要做的
「删除器回传跳过流数、为 0 强制回落遮罩」，在无头路径上根本测不到，只能靠真机。

### 第三批批次 5（字号行高与静默截断）

这一批修的不是画错，是**不吭声**。

`LayoutPreservingRenderer.renderParagraph` 有两条杠杆避免纵向溢出：先把字号从 `p.size`
每步降 0.5 直到下限 `max(4, p.size × 0.4)`，再把行高从 1.4 每步降 0.05 直到 1。两条用尽
仍放不下就硬截断，并记一次 `stats.overflowed`。但它**只判纵向**——折行宽度是
`maxWidth = Math.max(10, p.x1 - p.x0)`，那个 10 磅地板对窄段落是致命的：

| 段宽 | 折行宽度 | 画出来右溢 |
|---|---|---|
| 3 磅（三栏纵轴刻度 `0`） | 10 磅 | 3.00 磅 |
| 6 磅（刻度 `15`/`30`、attention 的 `10`/`20`） | 10 磅 | 3.00 磅 |

于是出现了这样一幅不对等的图景：度量侧的 `layout.overflow.right` 在五篇上一共数到
**10 处**（attention-reading 3、three-column 3、landscape-slides 4），它进门禁、有人管；
而产品侧的 `stats.overflowed` **五篇全是 0**——渲染端对自己造成的横向溢出一无所知。
读者看得见译文画出框外，产品统计却说一切正常。本批就是要把这个口子堵上：**不是靠改
绘制把溢出消灭，而是靠让渲染端把它报出来。**

**产品侧新增 `stats.overflowedRight`。** 在绘制循环里逐行量一次整行宽度
（`font.widthOfTextAtSize`），超出段落右界超过 1 磅就记一次。阈值取 1 磅是为了与度量侧
`layout.overflow` 的 `right > 1.0` 对上口径，否则两边的数对不上、这个新字段就没有校验
意义。已有的纵向计数不动，两个数分开记——合并成一个数就分不出是哪边出问题。

**度量侧新增 `layout.overflow.silentRight`**：度量数到的右溢出处数，减去产品自己报的
`overflowedRight`，下限取 0。这个数不为 0 就说明渲染端有它自己不知道的溢出。它是
S2 是否生效的直接检验，也是将来回归的哨兵。门禁 `WATCHED` 收下它，报告总览表多一列；
原来的"渲染溢出"列改成"渲染溢出 纵/横"，两个数并列显示。

**门禁与人工核对的三项，全部符合预期：**

| 夹具 | 度量右溢 | 产品报出 | 静默右溢 | 纵向溢出 |
|---|---|---|---|---|
| attention-reading | 3 | 3 | 0 | 0 |
| three-column | 3 | 3 | 0 | 0 |
| landscape-slides | 4 | 4 | 0 | 0 |
| reading-brain / formula-dense | 0 | 0 | 0 | 0 |

产品报出的 3/3/4 与度量侧逐篇吻合，`silentRight` 全 0。**这是产品开始说实话，不是产品
变差**——同一个缺陷，此前是"发生了但没人知道"，现在是"发生了并且报出来了"。五篇的
`biou`、`boxRecall`、`boxPrecision`、`fontSize` 四项与改前基线一字不差。

**去掉 10 磅地板这条路，实测走不通，数字在这里备查。** 方案里本来有一项是"折行宽度
改成按段落真实宽度"，实测的结论是**回退**：

| 夹具 | 交并比 | 框内召回 | 字号低于 0.6 的比例 | 最差一成字号 | 右溢 |
|---|---|---|---|---|---|
| attention-reading | 0.7726 → 0.7758 | 0.8167 → 0.7959 | 0 → 0 | 0.75 → 0.7271 | 3 → 0 |
| three-column | 0.7591 → 0.7636 | 0.8137 → 0.7844 | 0 → 0 | 0.7058 → 0.7058 | 3 → 0 |
| landscape-slides | 0.7048 → 0.7286 | 0.7720 → 0.7562 | 0 → **0.208** | 0.7037 → **0.5556** | 4 → 0 |
| reading-brain / formula-dense | 不变 | 不变 | 0 → 0 | 不变 | 0 → 0 |

表面看交并比升了（三篇各涨 0.003 到 0.024），那是假象：交并比量的是"框被填满的程度"，
窄段落本来填不满，字号砍小、行数变多之后反而更"满"。真正的代价在另外三列——有横向
溢出的三篇，框内召回全线下降（译文被截断，装进去的内容少了）；横版那一篇的字号低于
原文 0.6 倍的比例从 0 涨到 0.208、最差一成的字号从原文的 0.70 掉到 0.56。右溢确实归零
了，但那是靠把字缩到塞进 3 磅实现的，等于不可读。

所以地板保留，代码注释里写清了这次实测的代价。`tests/node/render-overflow.spec.ts` 有
一条断言专门锁住它：窄段落的折行宽度确实被地板抬高（表现为有右溢可报）。**产品侧
"改绘制"这条路对窄段是死的，兜底只能靠"说出来"。**

**新增两个测试文件。** `text-wrapper-overflow.spec.ts`（10 条）钉住极窄宽度下
`wrapTextMixed` 不死循环、不丢字符——这是地板改动的唯一可能破坏面，也是"若将来改主意
去掉地板"的安全网。`render-overflow.spec.ts`（6 条）端到端断言窄段 `overflowedRight`
报得出数、正常宽度段不误报（`=== 0`，否则这个指标会变成噪声）、横向与纵向分开计数。
`metrics.py --selftest` 从 54 条增至 57 条，新增三条照住 `silentRight` 的三种情形：
没报、报够、报得更多（不为负）。

**这个字段自身的局限，与批 4 一样要说清楚。** `silentRight` 是减法，产品报得比度量多
（过度报告）时它也是 0。所以它为 0 只说明"产品没有少报"，不说明"产品没有多报"；多报
要靠 `stats.overflowedRight` 与 `layout.overflow.right` 的绝对值对比人工看。另外它量的是
**行数**不是段落数，度量侧 `layout.overflow.right` 量的也是 span 数，两者的单位经过
实测是吻合的，但这个吻合本身没有被测试保护，改动任一侧的计数口径都可能让它悄悄失效。

### 第三批批次 6（页眉页脚与扫描页角色）

这一批的两半结论相反：**页眉页脚本来就是对的，扫描页角色根本没人看。** 所以改动
也分两半——一半补测试把对的钉住，一半补度量把没人看的那半变可见。

#### 页眉页脚：对的，但防线是哑的

OpenDataLoader 有个 `--include-header-footer` 开关，默认关闭，产品的
`OpenDataLoaderPdfClient` 不传它。用 pymupdf 造一份三页带书眉与页码的 PDF，两种
参数各跑一遍，差别是实测出来的：

```
不传（产品的配置）→ JSON 里没有 header/footer 元素，解析器自己就滤掉了
传了              → 出现 header / footer 元素，内部包着 heading 子节点
```

两条路各跑一遍装配，产出的段落集**逐字节相同**（各 6 段，页码都不在里）。所以
"页码不会被翻译"这件事今天是成立的。问题在它靠什么成立：

- 产品的安全性完全建立在 ODL 的默认值上，**没有任何断言守着它**。上游哪天翻了
  默认，页码就会混进译文，而以"译文里多了个 Page 3 of 3"的形式出现——没有门禁
  看得见。
- 适配器里那条 `isHeaderFooter` 分支是第二道防线，**零测试覆盖**。它只在传了开关
  时才执行，而产品不传，于是它在产品的实际调用下一次都没跑过。

新增 `tests/node/odl-header-footer.spec.ts`（9 条）把这两件事钉住：两种配置下正文
逐字节相同、页眉页脚只进 `repeatedElements` 不进 `textBlocks`/`filteredText`/
`filteredMarkdown`、装配出的段落里没有页码。

**顺带修掉一个假的字段。** `RepeatedElement.occurrences` 的注释说它数"多少页含同样
文字"，适配器却硬编码 `1`——字段与承诺不符，与批 4 的 `backgroundColor` 是同一类
问题：接口留好了、注释写清了，赋值那一行从来不肯做那件事。改成在全部页处理完之后
按 (region, text) 分组统计后写回。分组键**不取坐标**：同一个书眉在各页的边界框常有
零点几磅出入（基线与页边距的舍入），按坐标分组会把本该算重复的两条拆开，计数恒为
1——那正是这个字段此前的样子。测试里书眉跨页同文（计数得 3）、页码每页不同（计数
得 1）。

这个字段**至今没有消费方**，`repeatedElements` 本身在适配器之外没有任何读取处。所以
它是观测值不是行为：页眉页脚被正确排除这件事不依赖它。`PdfIR.ts` 的注释现在把这
一点写明了，免得下一个人以为改了它能改变什么。

#### 扫描页角色：产品对，无头路径照单全收

`pageClassification`（有效字符少于 24 记 scanned，可读字符比例低于 0.9 记 degraded）
与 `routePages` 是纯函数且都有单测，产品在 `opendataloaderSplitAdapter` 里按同一判据
把这两类页路由给识别侧车。**无头基准路径不跑那段编排**，于是它直接把 ODL 的产出
装配下去。对两篇扫描夹具实测：

| 夹具 | 页面角色 | 可读字符比例 | 装配出段落 | 产品的做法 |
|---|---|---|---|---|
| scanned-sample | 2 页 scanned | —（无文本层） | **0 段** | 抛 `scan-error-sidecar-unconfigured` |
| scanned-degraded | 2 页 degraded | 0.702 / 0.731 | **18 段纯乱码** | 路由给 OCR 侧车 |

`scanned-degraded` 的文本层是私用区码位（U+E05F 一类，ToUnicode 映射损坏的典型
特征），无头路径把这 18 段当正文装配，会原样送给翻译引擎。这正是
`pageClassification` 文件头注释点名的"最隐蔽的遗漏来源"——而它在无头路径上连度量
都没有，因为两篇扫描夹具在 `FIXTURES` 里却没有答案键（无 HTML 源），
`run.py scanned-sample` 直接失败，从来没被跑起来过。

**新增 `parse.pageRoles` 度量。** 判据不重写：无头驱动调产品自己的 `classifyPages`，
把逐页角色写进 `assembly.json` 的 `pageRoles`，度量侧只读数。同一个判断只写在产品
里一处——写在两处，其中一处迟早过期，而过期的那处会静默给出错答案，这一批要量的
恰恰是"哪一页本该走 OCR"。

三项数字：`digital` / `scanned` / `degraded` 各类页数，加 `nonDigitalParagraphs`
（非数字页上装配出的段落数）。最后一项是核心：**大于 0 就是无头路径把本该走 OCR 的
页走了 ODL 装配**。五篇数字夹具实测全为 0（它们确实全是数字页，交并比等指标不受
影响）；用两篇扫描夹具的装配直接喂这个函数，分别得 0 与 18。

报告总览表加一列"非数字页段"，`WATCHED` 收下
`("parse.pageRoles.nonDigitalParagraphs", "count", "lower")`。自检从 57 条增至 62
条，新增五条合成数据钉住三种角色与"缺字段时报缺不报 0"。

**这一项量的是无头路径的可信度，不是产品缺陷。** 产品在扫描页上的行为是对的，错的是
无头路径照单全收且不说话。所以它进门禁的方向是"低了才好"：涨起来说明无头路径开始
接不该它接的页。反过来说，**它恒为 0 也不说明扫描件被测到了**——两篇扫描夹具跑不进
默认集合，这一列在默认集合里永远是 0。覆盖扫描件要靠 `--ocr`，而本机 PaddleOCR
推理跑不通（oneDNN PIR 缺陷），那一项目前必然报缺数据。这是护栏，不是覆盖率。

文档里"无头路径不覆盖什么"的清单补上了扫描页 OCR 路由这一条。此前那份清单列了页面
范围选择、译文附件创建、进度汇总、白页兜底合并模式，独独漏了它——而它是其中唯一
会让无头路径**产出错内容**（翻译乱码）而非 merely 少做一件事的一项。

### 第三批批次 7（原文删除器边界）

批次 4 修的是"遮罩恒白"，这一批修的是它的姊妹问题：**删除器报告成功，而它什么都没删。**

删除器把统计打在 stderr 上——`[ztransplit-remover] done pagesTouched=2 opsRemoved=1997
opsKept=0 opsRewritten=0 streamsSkippedInlineImage=0`——而 `removeOriginalText` 只返回
PDF 字节，**把那行整个丢掉了**（只有失败路径才把 stderr 拼进错误消息）。于是调用方无法
区分两种都以退出码 0 收场的情形，而这两种情形的读者后果完全相反。实测三种：

| 情形 | 退出码 | stats | 删完的原文残留 |
|---|---|---|---|
| 正常区域（reading-brain，18 个框） | 0 | pagesTouched=2 opsRemoved=1997 | **0.000** |
| 区域文件为空 | 0 | pagesTouched=0 opsRemoved=0 | **1.000** |
| 文字全在表单（Form XObject）里 | 0 | pagesTouched=0 opsRemoved=0 | **1.000** |

第三行是删除器写进 Java 注释的设计边界：只处理页面内容流（第 0 层），表单与透明组内部
的文字一律保留。用手写的一份 PDF 实证——页面内容流只有一个 `q /Fm0 Do Q`，真正的 `Tj`
在表单流里——删除器报 `pagesTouched=0 opsRemoved=0`，退出码仍是 0，产出的仍是合法 PDF，
而删完的文本层与原文**逐字节相同**。

此前的管线拿到退出码 0 就信，随即把 `maskOriginalText` 关掉。于是那种文档上读者看到的
是：**原文完整保留、译文叠在原文字上、没有任何遮罩盖住原文。** 删除器的边界是写进注释
的，但管线无从知道它被触发了。

**产品侧两处改动。** `removeOriginalText` 的返回从字节改成 `{ bytes, stats }`，统计从
stderr 解析；新增 `isRemovalEffective(stats)`，判据只有一个——`opsRemoved > 0`。主管线
拿到结果后多问一句"真删掉东西了吗"，没有就当作这次删除没发生，回落遮罩路径。遮罩会盖住
残留的原文，那正是这条边界该有的行为。同时补一条进度文案
（`odl-progress-remove-original-ineffective`），让用户知道为什么改用了遮罩。

为什么判据取 `opsRemoved` 而不是"删完的 PDF 还有多少原文"：后者要再解析一遍 PDF，而前者
是删除器自己刚数过的，零成本且直接对应"它碰过多少个文字绘制算子"。

**度量侧补上唯一一项真机测得、无头从来没测过的东西。** 无头路径此前产出 `rects.txt` 就
丢在那里，从不调用删除器——整套基准里只有这一环是这样。第一次真机抽查（2026-11-20）
给出的原文残留率 0.000 对无头 1.000，量的其实是"遮罩盖住多少"，回答不了"删除器删掉
多少"。

现在无头路径用装配层产出的**同一份区域文件**跑一遍 jar，再量删完的 PDF 还剩多少源语言
字母，报 `removal.requested` 与 `removal.residueRatio` 两项。这是一次旁路测量：**不改变
译文 PDF 的产出路径**（渲染仍用未删的源），所以不影响任何既有版面指标。五篇实测：

| 夹具 | 区域数 | 删完残留 |
|---|---|---|
| reading-brain | 18 | 0.000 |
| attention-reading | 38 | **0.031** |
| formula-dense | 26 | 0.000 |
| three-column | 27 | 0.000 |
| landscape-slides | 19 | 0.000 |

**`attention-reading` 那 0.031 不是删除器的缺陷，是表格有意不译的结果，这里记下来。**
逐页核对，剩下的 24 个词全部来自页 1 那张表格：`Block / Activity / Minutes / Trained /
Control / Choral reading / 10 / Yes / Yes …`。原因是表格在装配层只有 `tables` 记录、
没有任何段落覆盖它（`odlAnalysisToAssembly` 从 `regions` 取段落，而适配器把表格只放进
`allTables`），于是表格**既不翻译、也不删原文、也没有遮罩**——译文 PDF 的表格区里躺着
的正是原始英文。删除器把它被要求删的都删掉了，`opsRemoved > 0` 成立，产品行为正确。

表格整表跳过是**用户已确认的偏好**（`odlAnalysisToAssembly` 的注释写明：遮罩会切断表格
线、合并单元格会错位、短数据值译了反而脱离上下文，而叠加模式下源表格本来就在文档里）。
所以这部分残留是预期结果，不是待修的问题。第三批批次 8 把它从"一个看不出含义的数"改成
"表内/表外两个数"，门禁改盯表外那一项。

自检从 62 条增至 66 条，四条合成数据照住：空区域文件时 `requested` 为 0 而残留仍报得出
（删除器对这种情形照样退出码 0）、jar 没跑成时报缺不报 0（0 会被读成"删得干净"而事实是
"没测"）、区域文件数得过（注释与空行不算）、区域文件读不了时报缺。

新增 `tests/node/removal-stats.spec.ts`（10 条）钉住 `parseRemovalStats` 与
`isRemovalEffective`。这两个函数从 host 耦合的 `OriginalTextRemovalClient` 里单独导出，
正因为被它们守护的决策（信任删除结果还是回落遮罩）值得离开 Zotero 全局单独验。

### 第三批批次 8（旋转与表格）

两半的结论也相反：**旋转是个真 bug，表格是个被误会的预期行为。**

#### 旋转：变换公式的 90° 与 270° 写反了，而拒绝渲染掩盖了它

`renderOverlayTranslated` 对 `/Rotate` 非 0 的页**整体抛错**。理由写在代码注释里：
"正确的变换需要一份真实的旋转 PDF 来验证，而我们没有。与其发出一个未经验证的变换
把文字送到页面外，不如明确报错。" 于是那份变换（`applyRotation` 与
`ImageCompositor.rotateBBox`，两份实现注释互相称"same transform"）从写下那天起就没
被真实数据验过——五篇夹具加两篇扫描夹具，一个旋转页都没有。

补上那份数据：把 reading-brain 用 pymupdf 设成 /Rotate 90、180、270 各存一份
（MediaBox 不变，只有 /Rotate 变），解析器各跑一遍，按文本把同一段在四种旋转下的边界
框配起来。未旋转那一份的边界框就是该段在 **MediaBox 原始空间**里的真实位置，另外三份
的变换结果必须与它重合。同时用 pdf-lib 探明一件关键事实：**`page.getWidth()` 在旋转页
上返回的仍是未旋转的 MediaBox 尺寸**（实测 rot90/180/270 全是 594.96 × 841.92）。

实测结论：

| 旋转 | 旧公式 | 结果 |
|---|---|---|
| 180° | `x' = pageW - x, y' = pageH - y` | **对** |
| 90° | `x' = y, y' = pageW - x` | **错**，边界框落到 y = −177.6，页面之外 |
| 270° | `x' = pageH - y, y' = x` | **错**，同上 |

90 与 270 两种情形互换了。所以当年选择拒绝不是在防一个假想的风险，而是在防一个**真实
存在的 bug**——而正确的修法是把变换修对，不是继续拒绝。修好的公式：

```
90°:  x' = pageW - y,  y' = x
180°: x' = pageW - x,  y' = pageH - y
270°: x' = y,          y' = pageH - x
```

两处实现同步修（`applyRotation` 与 `rotateBBox`），否则公式截图会贴到与文字不同的
地方。

**文字方向不需要特殊处理**：在原始空间里横着画的文字，会被阅读器连同其它内容一起旋转，
所以译文与它盖住的原文以同一个角度呈现。这一点是修完之后才想清的，此前以为是额外的
工作量。

**度量侧还有一个潜伏的同源 bug。** pymupdf 的 `get_text` 与 `get_drawings` 报的是
**去旋转后**的坐标（套用了 `page.derotation_matrix`），而 `page.rect` 是显示空间——两者
高度不同。原先 `flip_y(bbox, page.rect.height)` 用显示高度去翻一个原始空间的框，旋转页
上每个版面指标都会塌成 0。实测确实如此：第一个版本量出来交并比 0.0、17 段全未分配。
新增 `display_box(page, bbox)`：先用**原始** MediaBox 高度翻转，再施加旋转的逆变换。
rot0 时两步合起来与旧的 `flip_y` 逐字节等价，所以未旋转页上的数字一个都不会变。

修完之后做对照实验才确认旋转路径真的对了：**同一句短译文**分别用在未旋转篇与 rot90 上，
三项指标几乎一致（0.456/0.466/0.960 对 0.443/0.451/0.962）。中途一度以为召回从 0.83
掉到 0.45 是旋转的错，对照实验证明那只是那句测试译文太短——与旋转无关。

**删除区域也要变换。** `buildRemovalRects` 此前不知道旋转这回事：段落框是显示空间，
删除器解析内容流、画在原始空间，旋转页上会把区域送到别处（或者哪儿都没送到）。新增
`collectPageRotations`，与背景填充共用同一次 pdf-lib 载入（装配层本来就在为遮罩配色
加载同一份字节），`buildRemovalRects` 多收一个 `rotations` 参数。无头驱动照做，否则
它量到的区域与产品实际删的不是同一份。

新增三个测试文件：`rotation-transform.spec.ts`（7 条，公式本身，硬编码从真实旋转 PDF
量出的坐标）、`rotation-render.spec.ts`（4 条，端到端：拒绝已解除、段落一个不少、框落
在 MediaBox 内）、自检 68 → 71 条（`display_box` 在 rot0 上等价、在 rot90 上与真实坐标
吻合，加表格残留拆分的三条）。旋转夹具与解析器预产出随仓库提交
（`scripts/qa/fixtures/reading-brain-rot*.pdf` 与 `odl-rotation/`）。

**旋转夹具没有进基准门禁，这是有意的。** 基准的栏指标（`column_bleed` 的实测栏宽）假定
未旋转页面：旋转页上段落框变成竖条，"栏宽"会退化成行高量级，`crossColumnRatio` 随之
变成一个大而无意义的数。与其让报告里出现一个误导的数字，不如不进门禁、在文档里写明
原因。要覆盖它得先把栏度量改成旋转感知的，那是另一件事。

#### 表格：不是缺陷，是用户已确认的偏好，但度量把它说得像缺陷

`odlAnalysisToAssembly` 对表格**整表跳过**，注释写明原因：遮罩会切断表格线、合并单元格
会错位、短数据值译了反而脱离上下文，而且叠加模式下源 PDF 的表格本来就在文档里，不遮
不译等于完整保留。注释最后一句是 "This matches the user's confirmed preference"。

所以批 7 里那个"attention-reading 删完还剩 0.031 原文"的发现，**不是删除器的缺陷**：
逐页核对后剩下的 24 个词全部来自页 1 那张表格（`Block / Activity / Minutes / Trained /
Control / Choral reading / 10 / Yes / Yes …`），而表格既不译、也不删、也不遮罩——这是
预期结果。批 7 的文档当时把它记成"批 8 的题目"，这里更正：它不是待修的问题，是待说清
的行为。

真正该做的是让度量把这个区分自己说出来。`removal_effect` 原先只报一个 `residueRatio`，
把两种完全不同的情形混在一个数里：

| 数值 | 含义 |
|---|---|
| 接近 1 | 删除器对该篇一个字符都没删掉（批 7 修的那种，真问题） |
| 零头 | 剩下的全是表格原文（预期） |

现在拆成 `tableRatio`（落在表格区内）与 `nonTableRatio`（区外），报告列显示
"表内/表外"。attention-reading 实测 **0.031/0.000**——表外一个字母都没剩下，数字自己
会说话，不必每次人工核对。门禁随之改盯 `nonTableRatio`：它才是"该删没删"的量。自检补
三条合成数据照住拆分（区内、区外、没有装配信息时全算区外——宁可多报"该删没删"，不可
把真的没删掉的那部分归给"有意保留"）。

#### 顺带修掉门禁的一个假通过

批 8 中途改坏度量库，五篇夹具全部抛 `NameError`。此时 `ok_results` 为空，回归列表自然
也是空的，门禁于是打印"**门禁通过**"——整套基准最难发现的一种坏法：绿得刺眼，而它其实
什么都没量。现在一篇都没跑成时直接判失败并列出每篇的错误；部分失败则照常比，但把缺的
几篇点出来。

### 第四批测试补齐

前八批修的都是缺陷，这一批补的是覆盖。做法是先把缺口摸出来：`src/` 下 118 个
`.ts` 文件，90 个被测试直接引用，28 个零引用。按"值得补的程度"排下来，动手的
是前几名。

补完之后 vitest 从 1505 条增至 1632 条（新增 5 个文件 127 条），
`tests/node` 从 24 个文件 289 条增至 29 个 416 条。缺口仍在的主要是 host 耦合的
编排层（`opendataloaderSplitAdapter` 1186 行只被 `vi.mock` 碰到、
`splitViewFactory.openSplitView` 名字在测试里零出现），那需要 fake 一整套引擎回调
与 pdf-lib，是另一件事。

#### 补测的五个文件

**`tests/node/font-style-parser.spec.ts`（17 条）** —— 全仓最大的"纯函数却零测试"
模块，286 行，文件头自己写着 "safe to unit-test in Node without Zotero/PDF deps"。
它在产品里决定渲染端选哪个字体变体、用什么填充色。三处实现细节被单独钉住：不加
`/i` 的原因（`/i` 会让字符类也大小写不敏感，边界判定整体失效）、短后缀 token 要
左边界而长后缀不要、颜色三种量纲混用（判据是"大于 1 就除以 255"）。

**`tests/node/table-and-merge.spec.ts`（15 条）** —— 表格转 Markdown、SHA-256、
逐页 PDF 合并。`tableToMarkdown` 此前只有一条注释提到它；`sha256Hex` 是 JRE 与 jar
两个校验方共用的唯一实现；`mergePageBytes` 是白底模式产出整篇译文的那一步。

**`tests/node/utils-bundle.spec.ts`（24 条）** —— `Semaphore`、`isIMEComposing`、
`abort` 的三级回退、`dom` 的 XHTML 助手、`ZTransplitCancelledError`。挑它们的理由
不是"没测"而是"在最不经意的处被依赖"：信号量放太宽会把机器压垮；IME 谓词决定合成期
按 Enter 是确认候选还是提交；取消错误的识别契约是按 `name` 而不是按消息文本。

**`tests/node/probes-and-clamps.spec.ts`（25 条）** —— 能力探测、路径拼接、视觉
可用性、坐标夹取，外加批 8 新加的 `collectPageRotations`。

**`tests/node/split-sync-predicates.spec.ts`（16 条）** —— `splitViewSync.ts` 有
410 行 13 个导出，`fractionMoved` 与 `hFractionMoved` 这两个名字在整个 tests/ 里
一次都没出现过。它们决定"这一次滚动算不算用户操作"，判轻了会把缩放重排的瞬时跳动
当成用户滚动形成乒乓，判重了分屏粘手。

#### 补测抓出来的三个真问题

**一、`pdfMerge` 的注释说了句假话。** 原话是 "Empty input → an empty (zero-page)
PDF, so callers don't need a special case"。实测两半都不成立：

```
PDFDocument.create()            报 0 页
create() → save() → load()      变成 1 页
```

是 pdf-lib 的往返行为。所以"空进空出"是个假承诺，而调用方
（`opendataloaderSplitAdapter`）其实**有**一道 `pageBytes.length === 0` 的显式
特判。注释已改成真实行为，并说明那道特判不能凭这句话删掉。

**二、`joinWorkPath` 的 `??` 不捕获抛出的异常。** 实现是
`PathUtils?.join?.(dir, name) ?? \`${dir}\\${name}\``。可选链加 `??` 覆盖的是
"PathUtils 不存在"与"join 不是函数"两种情形，不覆盖 join 抛异常——`??` 只接
`null`/`undefined`。测试原本断言的是"抛错时走反斜杠回退"，跑出来发现异常照旧传出。
判断这是有意的：宿主把 join 实现了却让它抛错是宿主的 bug，安静退回反斜杠会把问题
藏起来，产出一个混合分隔符的路径让 IOUtils 在后面拒收，报错点离病根隔了整层。
测试改成钉住真实行为并写下这个理由。

**三、阈值断言踩到浮点表示。** `fractionMoved` 的边界原本想用 `0.502 - 0.5` 当
"恰好等于阈值"，实测差值是 `0.0020000000000000018`，比阈值大一点点，断言随平台漂。
改成以 0 为基准的 `0.002`（减去 0 得到的还是同一个双精度数，与阈值严格相等），
并把这一点写进注释。

#### 副产物：一处文档与实现不符的更正

`collectPageRotations` 对零页文档返回 `[0]` 而不是 `[]`——同一个 pdf-lib 往返怪状。
与 `mergePageBytes` 那处相邻记录，下次升级 pdf-lib 时两处一起看见。

#### 外部基准接入实测（pdf-parse-bench）

自建基准量的是装配与渲染，解析器本身一直缺一把外部的尺子。`pdf-parse-bench`
（MIT，`pip install pdf-parse-bench`）是 2025-2026 年唯一新的独立解析器横评，
榜上有 22 个系统，但没有 OpenDataLoader——本项目整个版面链路建立在它上面，
它在公式与表格提取上的真实位置一直是个未知数。2026-11-20 实测接入，结论分两半。

**能跑通的部分（全部本地，无接口密钥）：**

```
pip install pdf-parse-bench
# 基准数据在 HuggingFace，直连不通时用镜像
#   https://hf-mirror.com/datasets/piushorn/pdf-parse-bench
# 目录结构：<数据集名>/{pdfs,ground_truth}/<编号>.{pdf,json}
# 公式集 100 篇，表格集 100 篇，实测下载 11.4 MB / 62 秒

# 1. 用本项目的 jar 解析（参数与产品一致）
java -jar src/core/pdf/lib/opendataloader-pdf-cli.jar \
  --format json --output-dir <odl-out> --reading-order xycut \
  --table-method default --image-output embedded --use-struct-tree <pdf>

# 2. ODL JSON 转成它要的 markdown（scripts/qa/benchmark/external/odl_to_markdown.py）
python scripts/qa/benchmark/external/odl_to_markdown.py <odl-out> - results/opendataloader

# 3. 不调用裁判的公式覆盖比对
python scripts/qa/benchmark/external/odl_formula_coverage.py \
  <数据集>/ground_truth results/opendataloader
```

实测：解析 100 篇 67 秒，转换 100 篇无一为空。

**跑不通的部分：正式分数必须走 OpenRouter。** `extract()` 与 `evaluate()` 两步
的客户端 `base_url` 都是硬编码的 `https://openrouter.ai/api/v1`，只从
`OPENROUTER_API_KEY` 取密钥，没有环境变量能改端点。所以「换成本地裁判模型做到
全离线」这条路不存在——能换的只有模型 ID，仍走 OpenRouter。设了密钥之后：

```python
from pathlib import Path
from pdf_parse_bench import Benchmark
bench = Benchmark(
    parser_output_dir=Path("results/opendataloader"),
    ground_truth_dir=Path("<数据集>/ground_truth"),
    llm_judge_models=["google/gemma-4-31b-it"],
)
bench.extract(); bench.evaluate(); bench.save_benchmark_summary()
```

榜单显示 100 页的裁判成本约 0.20 到 3.00 美元，取决于选哪个裁判。

**没有密钥时能得到的，是公式覆盖比对（2026-11-20，公式集 100 篇 / 2,070 条公式）：**

| 判据 | 结果 |
|---|---|
| 公式内容字符覆盖率（去 LaTeX 命令名后） | 0.998 |
| 字符找齐的公式（宽松，允许分散在多段） | 2,051/2,070 = 0.991 |
| 作为连续子串完整出现的公式（严格） | 1,525/2,070 = 0.737 |
| 解析输出平均段落数 | 29.7 |

这三个数字的层次正是批次 1 的输入：**内容不缺（99.8%），字符不缺（99.1%），
但 26.3% 的公式不是作为一个整体被提取出来的**。ODL 把 `(I − A)^n =` 这样的
公式拆成五六个段落，变量提成 Unicode 数学斜体（`𝐾` 是 U+1D43E 而不是 ASCII 的
K），上下标位置丢失。这与本项目自己的发现完全吻合——`odlToAssembly` 只能靠字符
密度启发式猜哪段是公式，之所以误报率 43%，根源不在"提不到内容"，在"提不到这是
一条公式"这个判断。

两个实现要点，都是实测踩出来的：

- **字符比对前必须做 NFKC 归一化。** LaTeX 生成的 PDF，其文本层用的是 Unicode
  的数学字母数字符号：斜体 K 是 U+1D43E、斜体 X 是 U+1D44B、斜体 f 是 U+1D453。
  不归一化就把公式里的变量整个算成缺失，第一版覆盖率凭空掉到 0.695（最低篇），
  把"解析输出把变量提成了数学斜体"误读成"内容丢失"。
- **覆盖比对的分数与榜上那个 0 到 10 的裁判分不可比。** 该基准自己的论文测出，
  文本级指标与人判的相关性只有 0.01 到 0.31（公式）、0.70（表格，TEDS/GriTS
  上限），LLM 裁判才有 0.74 到 0.82。所以上面三个数只能当"这个后端在公式上是
  否基本可用"的下界估计，不能换算成榜上分数。

**UniMER-Test 加 CDM 暂不接入。** 它评的是"把公式图片转成 LaTeX"，需要一个
公式识别模型；本项目的公式链路是 OpenDataLoader 加可选的视觉模型端点，当前没
有这样一个模型可评。等批次 1 把视觉模型提 LaTeX 那段接通，再用它单独量化那一环
（数据集 Apache-2.0、支持中文公式、可离线，是三个候选里唯一许可证干净的）。

### README 截图再生成

`scripts/qa/screenshots.mjs` 在真机装置上自动摆好六个界面状态并截图：英文版
（README.md 引用）落在 `docs/screenshots/`，中文版（README.zh-CN.md 引用）落在
`docs/screenshots/zh-CN/`。夹具论文在 `scripts/qa/fixtures/reading-brain.*`，
两页版式与正文在两次重拍之间保持稳定。截图里的翻译走真实引擎，因此需要一份
引擎配置 JSON（AI 引擎的接口地址 / 密钥 / 模型，外加窗格宽度的
`extensions.zotero.pane.persist`），路径用 `--prefs` 传入；该文件在版本库外，
密钥不入库。

```bash
node scripts/qa/screenshots.mjs --locale en-US --out docs/screenshots \
     --prefs D:\zt-qa\qa-shot-prefs.json
node scripts/qa/screenshots.mjs --locale zh-CN --out docs/screenshots/zh-CN \
     --prefs D:\zt-qa\qa-shot-prefs.json
```

### 真机抽查五篇全覆盖（2026-11-22）

前一轮真机抽查只跑了一篇（`formula-dense`，见第三批批次 4 末尾）。这一批清单项做完
之后，把五篇基准夹具各跑一遍，与同名无头结果并排。命令：

```bash
python scripts/qa/benchmark/run.py --real-machine reading-brain attention-reading \
     three-column landscape-slides formula-dense
```

结果（构建版本为删除区域修复后的那一版）：

| 夹具 | 真机交并比 | 无头交并比 | 真机未翻译 | 遮罩总数 | 遮罩侵入 | 框外像素差异 | 原文残留率 |
|---|---|---|---|---|---|---|---|
| reading-brain | 0.717 | 0.813 | 0 | 0 | 0 | 0.00000 | 0.000 |
| attention-reading | 0.721 | 0.773 | 1 | 2 | 0 | 0.00000 | 0.032 |
| formula-dense | 0.729 | 0.782 | 4 | 0 | 0 | 0.00000 | 0.023 |
| three-column | 0.710 | 0.759 | 1 | 1 | 0 | 0.00000 | 0.000 |
| landscape-slides | 0.711 | 0.705 | 0 | 1 | 0 | 0.00000 | 0.000 |

三条结论：

1. **遮罩从不侵入段落、从不画出纸面**，五篇两项全为 0。这是遮罩路径最要紧的两条
   边界，真机上确认成立。
2. **交并比真机一律低于无头**（0.710 至 0.729 对 0.705 至 0.813）。这不是缺陷：
   真机走模拟引擎的译文，无头走长度受控的合成译文，两者填满框的程度本就不同。
   唯一接近的一对是 landscape-slides（0.711 对 0.705）。
3. **原文删除在真机上真的生效**，而且真的会被用错参数（见下）。

残留率不为零的三篇，原因各不相同，必须分开说，否则一个数字会把三种情形混成
"好像都有问题"：

- **attention-reading 0.032（125 个字母）——有意不译的表格。** 逐页核对后全部
  来自页 1 那张表格。表格是产品**有意**不译、不删、不遮罩的（见第三批批次 7 的
  表内/表外拆分）。
- **formula-dense 0.023（74 个字母）——有意不译的公式。** 残留的是 `exp`、`sin`、
  `log`、`θ`、`αi` 这类公式碎片。公式段按图像渲染，原文字符留在内容流里是既有
  设计。
- **landscape-slides 0.023（24 个字母）——真缺陷，本轮修掉。** 见下。

formula-dense 那 4 个未翻译段也不是缺陷：装配视图里恰好有 4 个整段被 `$…$` 包住
的纯公式段（`(1)` 至 `(4)` 四条编号公式），它们按图像渲染、不产译文文本，度量于是
记成"无译文"。

#### 删除区域曾按估算的页面尺寸裁剪

landscape-slides 真机残留 24 个英文字母，逐条定位后是四个行尾残片：`training`
只剩 `aining`、`following` 只剩 `llow`、`This is a` 只剩 `is a`。四个残片全部从
x ≈ 738 开始，而同一条行文一直画到 x ≈ 767。

根因不在删除器。用同一份区域文件单独跑一遍 `ztransplit-region-text-remover.jar`，
残留为零——删除器办得到。差别在区域文件本身：

| 来源 | 页面宽高 | 该段删除区域右界 |
|---|---|---|
| 装配层的 `pageSizes` | 739.56 × 792 | 740.56 |
| 源 PDF 的真实 MediaBox | 841.92 × 594.96 | 768.14 |

装配层的 `pageSizes` 是**从内容范围估出来的**：OpenDataLoader 的 JSON 不带
MediaBox，适配器只能用内容的左右上下界反推，再往标准纸号上靠。它自己的注释写明
这只服务白页兜底渲染。可第三批批次 7 把删除区域也接上了这份尺寸——横版 A4 于是
被估窄了 100 磅，每段右边约 30 磅的原文永远进不了删除区域。

修法：新增 `collectPageSizes(pdfBytes)`（与既有的 `collectPageRotations` 同一契约，
读不出来返回空数组、调用方按"没有尺寸"跳过裁剪），从源 PDF 的 MediaBox 逐页读真实
宽高，只喂给 `buildRemovalRects`。取的是**未旋转**尺寸，与删除器的坐标系一致——
删除器解析内容流、画在原始空间，`buildRemovalRects` 也是先把显示空间的框用
`applyRotation` 变换回原始空间再裁剪，两边必须用同一套宽高。

**无头路径此前传的是 `undefined`（等于不裁剪），所以这个缺陷在无头侧从未暴露。**
这本身就是教训：无头驱动绕过了产品的裁剪调用，量到的区域文件比产品实际删的宽。
现在无头驱动也从源 PDF 读真实尺寸再传进去，两侧才真正同一条路。修复后真机残留
24 → 0，交并比 0.711 不变，五篇无头指标与门禁一项未动。

#### 真机抽查自身的两个测试台缺陷

都是这一轮真机审核中暴露并修掉的，与产品无关，但会让真机结论不可信：

1. **轮询译文附件时不看新旧。** 早先的判据是"库里有没有译文附件"，于是跑第二篇
   夹具时，上一篇的产出还躺在库里，轮询第一眼就看见它、立刻收工。three-column
   就这样报了一次"页数不一致：原文 1，译文 2"——报得对，但问题出在挑文件，不在
   流水线。现在点火前先给库里的附件拍一份快照（条目 id 加文件修改时间），之后
   只认快照里没有的条目，或者文件确实被改写过的条目。
2. **`real-machine.json` 每跑一篇整份重写。** 真机抽查一次只跑一篇，而它的价值
   在五篇并排看；整份重写等于把对比弄丢。现在按夹具名累积，同一夹具重跑覆盖旧行，
   并按清单顺序排列。

`run.py --selftest` 新增 14 条断言钉住这两处（用真实临时文件，不 mock 文件系统——
判据一半建立在 mtime 上，mock 掉 `stat` 就等于把要测的东西测没了）。它已挂进
`npm run test:benchmark`。

另外记一条操作约束：boot 时必须设 `QA_EXTRA_PREFS`。启动器会整份重写 profile 的
`prefs.js`，不设就会把引擎配置冲掉，随后偏好迁移按界面语言重设默认引擎，所有翻译
请求在发出前就中止——表现是交并比 0.000、满页未翻译，看日志会以为产品坏了。

真机路径有一项度量不携带信息：`layout.overflow.silentRight`。它等于
`overflow.right` 减去产品自己报的 `stats.overflowedRight`，而真机测量拿不到产品
的诊断（无头路径才传），所以在真机那一侧它恒等于 `right`，为 0 只说明"没有产品
诊断可减"，不说明"产品没有少报"。

#### 页码范围真机抽查，以及它揪出的一个真缺陷

「翻译指定页」这条入口此前在真机上从未跑过：它要先弹一个原生输入框问页码范围，
探针没有人回答，流水线就永远不启动。这一轮把它补齐了，做法不是把
`Services.prompt.prompt` 换成桩，而是让对话框真弹出来，再用一个轮询器填值并点
确定——菜单 handler、`parsePageRangeSpec`、`opts.pages` 一路都是产品自己的代码，
连提示框这一跳都是真的。

为什么不能打桩了事，这里有个具体的坑：桩装在探针作用域的 `Services` 上，插件
读到的却是另一份。探针由补丁后的 `bootstrap.js` 用 `loadSubScript(url, probe)`
载入，插件是 `loadSubScript(ztransplit.js, ctx)`，两者同在 bootstrap 的作用域链
上，理论上该看到同一个 `Services`；但 `Services.prompt` 不是 `nsIPromptService`
本身，而是 `Prompter.sys.mjs` 按作用域造出来的包装对象（真机栈里看得见：
`promptDialog → Prompter.sys.mjs prompt → openPromptSync → openPrompt`），换掉
探针那一份对插件那一份毫无影响。硬打桩不如让它真弹。

顺带修掉的产品缺陷：`promptDialog`（`src/utils/dialog.ts`）给
`nsIPromptService.prompt` 的复选框状态传了 `null`。那个参数是 `inout`，XPConnect
对 `inout` 参数只收对象（`{ value: … }`），传 `null` 直接抛
`NS_ERROR_XPC_NEED_OUT_OBJECT`，而 `promptDialog` 的 never-throws 契约把它吞成
`null` 返回——表现是菜单项点了没反应，日志里只有一行 `promptDialog failed`。
**也就是说这个功能在真机上一直是坏的**，而单元测试全绿：Node 里没有 XPConnect，
这条规矩无从表达。修法照这个宿主自己的四处调用（`aboutProfiles.js`、
`printPageSetup.js`、`advancedSearchPane.js`、devtools 的 `prompt.js`——全是
`(window, title, msg, valueObj, null, checkObj)`），补的测试用一个假 prompt 服务
把"inout 参数只收对象"这条规矩写成断言（`tests/node/dialog-prompt.spec.ts`，
8 条），回归才拦得住。

探针侧还要记一条：这个宿主的提示框是
`chrome://global/content/commonDialog.xhtml`，根元素是
`<window id="commonDialogWindow">`，里面套一个 `<dialog id="commonDialog">`，
输入框是 HTML `<input id="loginTextbox">`。`acceptDialog()` / `getButton()` 在
里面那个 `<dialog>` 上，不在 `documentElement` 上。自动应答只认
`dlgtype="accept"` 或 `dialog.getButton("accept")`，不做"点第一个按钮"的兜底——
按钮顺序不保证，点成取消会让整条路径静默失效（第一版就是这么错的：兜底点中了
取消，对话框关得干干净净，流水线一个字符都没动）。

四条结构断言（`run.py --real-machine-pages <夹具> --range 2`）：

| 断言 | reading-brain 实测 |
|---|---|
| 译文页数与原文一致 | 2 = 2 |
| 范围内页有中文译文 | 第 2 页 181 个汉字 |
| 范围外页没有中文 | 第 1 页 0 个汉字 |
| 范围外页原文仍在 | 第 1 页译文与原文逐字相同（拉丁字母 1444 = 1444） |

#### 删除无效回落遮罩也补上了真机覆盖

批次 7 修的是"删除器报告成功而什么都没删"，修法是管线多问一句 `isRemovalEffective`，
答不上就把这次删除当作没发生、回落遮罩。那条编排一直没有覆盖：没有一份"删除器必然
无效"的夹具就点不到它。`scripts/qa/make_form_text_fixture.py` 生成的就是这份夹具
——页面内容流只有一个 `/Fm0 Do`，全部文字在表单（Form XObject）里，而删除器按设计
只处理页面内容流，于是必然 `opsRemoved=0`。

真机跑 `--real-machine-mask form-text`，日志里能看到分支真的走了：

```
OriginalTextRemovalClient: cleaned PDF 1075 bytes, pagesTouched=0 opsRemoved=0 ...
opendataloaderSplitAdapter: original-text removal removed nothing (...) — falling back to masks
```

三条断言看的是产物本身：原文每一行都还在译文 PDF 的文本层里、每一页原文都被一个
白色填充路径盖住、译文里有中文。第一条与第二条合起来才是"回落遮罩"——原文还在，
但被盖住了；只查第二条，遮罩画在空白处也会通过。

产物也手工核过：译文 PDF 的内容流顺序是「原文（`/Fm0 Do`）→ 白色填充路径 →
四段中文」，白色路径正是 `m/l/h f` 画出来的矩形，覆盖表单里那三行英文的全部范围。

两条实现上的坑，都记在这里免得再踩：

- **遮罩的包围盒不能拿译文文档里的全部 span 算。** 译文自己也会画字，把它算进去，
  遮罩永远盖不住。要算的是原文在哪儿，所以包围盒取自**原文**文档。
- **纵向要收掉字体升降部的余量再比。** PyMuPDF 的 span bbox 含 ascent/descent，
  比产品的段落框高出一截（form-text 实测 span 顶比遮罩顶高 2.2 磅、底低 0.6 磅，
  字号 22 磅），直接比会把"盖住了"判成"没盖住"。取每个 span 的中间七成。

这三条断言连同两个负控（没有遮罩、遮罩画了而译文没画）都进了 `run.py --selftest`，
用 PyMuPDF 现场合成 PDF，不依赖真机。

#### 扫描页 OCR 路由也补上了，白页兜底诚实地留白

**扫描页路由**（`--real-machine-scan scanned-sample`）。无头路径绕过
`decideScanRouting`，所以"这篇是扫描件、该走识别"只能真机确认。路由规则本身是纯
函数、有单测；这里验的是编排：一份纯图片的 PDF（`scanned-sample.pdf`，两页、文本层
为空、每页一张图）送进真机，必须**不在解析阶段死掉**，而是走到识别阶段，并且把失败
说得可操作。

本机装不了识别环境（PaddleOCR 推理跑不通），所以终态必然是"识别环境未就绪"——这
正好是可断言的：产品此时该报"去设置里装识别环境"，而不是"解析没提取到文本"，后者
会把人指向一个已经尽力了的解析器。四条判据（前一条是前置闸口）：

| 判据 | 实测 |
|---|---|
| 流水线点着了（解析器被拉起） | 解析器已启动 |
| 解析阶段跑完了 | `JVM exited: code=0` |
| 失败报的是识别环境未就绪 | 命中 `scan-error-sidecar-unconfigured` |
| 一页都没认出来时没有产出译文附件 | 没有新附件 |

**测试台的一个坑，记下来免得重复踩**：同一实例上跑过一次**失败收场**的流水线之后，
`doCommand()` 就不再触发 handler——菜单项还在、条目也选中了、`popupshowing` 那行日志
照旧出现，就是命令后面没有任何动静，窗口枚举也只有两个。重启 QA 实例即恢复。所以
检查把"点着了"单列一条：点不着是测试台状态问题，结论不代表产品行为，混在一起就会
把一次重启能解决的事记成产品缺陷。

顺着它修掉了一个真的探针缺陷：三处关标签页都按 `id.startsWith("tab-")` 写，而
`Zotero_Tabs._tabs` 是**对象**数组（每项有 `id` 与 `type`），于是每次都在第一次迭代
抛 `TypeError` 被 `catch` 吞掉——一个标签页都没关，而 catch 里那行日志看着像无害的
噪声。代码注释写的是"否则菜单 handler 看不到 PDF"，那个意图从未实现过。已改成按
`tab.id` 取。

但修完标签页，退化照旧。用一条临时诊断命令（已撤掉，需要时从提交历史里取）逐项排
完之后，特征是这样的：

| 量 | 全新实例 | 退化实例 |
|---|---|---|
| 主线程响应（`ping` 往返） | 几百毫秒 | 几百毫秒（**没卡**） |
| 菜单项在文档里、未禁用未隐藏 | 是 | 是 |
| 等待之后仍是文档里活着的那个元素（未被重建替换） | 是 | 是 |
| 菜单项所在弹窗与 `#zotero-itemmenu` 的状态 | closed | closed |
| 新建元素上派发 `command` | 到 | 到 |
| **菜单项上派发自定义类型事件** | 到 | **到** |
| 菜单项上派发 `command`（`doCommand()` 与手动 `dispatchEvent` 都试了） | 到 | **不到** |
| 同一子菜单下另一个菜单项派发 `command` | 到 | **不到** |
| `hidePopup()` 加把选中项推回文献库视图 | — | 救不回来 |

结论：**元素、监听、文档位置全都活着，死的只是 XUL 菜单的 command 路由**——自定义
类型的事件在同一个元素上照旧到达监听，只有 `command` 不到；而且是整个子菜单下的项
都不到，不是某一个项。触发条件是一次**失败收场**的流水线，而失败收场时产品会弹一个
模态提示框报错。

日志里与这件事唯一对得上的是：失败收场时产品的错误提示框与 Zotero 自己的 GMP
（Widevine）插件安装提示框撞在一起——`alertDialog → openWindowPrompt → onUninstiling
→ clearDefaultPrefs` 抛 `addon.getResourceURI is not a function`。两个嵌套的窗口提示
框之后，XUL 的菜单命令状态没归位，这是目前最合理的解释，但没有直接证据。

处置办法就是重启实例（实测 3 秒左右就绪），成本低到不值得为它搭自愈机制——试过
`hidePopup()` 加重新聚焦，救不回来。

由此有两条使用约束：

1. **扫描检查必须单独跑，或者放在最后跑。** 它在这台机器上必然以失败收场（识别环境
   装不上），于是每一次都会把实例退化掉。排在它后面的检查会立刻报"流水线没有起步"。
2. **所有真机检查都在等译文附件之前先等"流水线起步了没有"**（`wait_for_pipeline_started`，
   看日志里解析器有没有被拉起）。没有这一道闸门，命令没触发时会一直等到超时——实测白等
   500 秒以上，而失败信息指向"没有产出"，看起来像产品没干活。有了它，同样的情形 196 秒
   就报出来，并且直接说明是实例状态问题、该怎么处置。


**白页兜底没有做真机覆盖，这是有意的。** 那条分支（`if (sourcePdfBytes) … else …`）
只在 `IOUtils.read(inputPath)` 失败或插件作用域里没有 `IOUtils` 时进入，健康宿主上
永远不走；要覆盖它就得先把宿主持续弄坏，而那正好是它要防的情况。它也不是一块没测
的代码：分支里用到的两块都有单测——`collectPageSizes`（真实 MediaBox、旋转页不交换
宽高）在 `tests/node/probes-and-clamps.spec.ts`，`mergePageBytes` 在
`tests/node/table-and-merge.spec.ts`。真正没覆盖的只有那二十行编排本身，而为它搭一套
能驱动整个适配器的 Node 环境要桩掉 ODL 解析、引擎就绪、偏好、本地化、字体与阅读器
探针——成本远高于它出错时的后果。记在这里，下一个动这条分支的人知道风险在哪儿。

### 真机门禁（`baseline-real-machine.json`）

五篇真机结果摆在一起之后，暴露出一件无头路径结构上看不见的事：**字号压缩**。

| 夹具 | 真机低于 0.6 倍比例 | 无头 |
|---|---|---|
| reading-brain | 0.182 | 0.000 |
| attention-reading | 0.084 | 0.000 |
| formula-dense | 0.059 | 0.000 |
| three-column | 0.051 | 0.000 |
| landscape-slides | **0.321** | 0.000 |

landscape-slides 有近三分之一的译文字号被压到原文六成以下。根因是译文长度：模拟
引擎给的译文比无头那条长度受控的合成译文长，渲染端那两条杠杆（字号降到
`max(4, 0.4×)`、行高降到 1.0）因此真的启动。

麻烦在于门禁在这里是**结构性失明**：`layout.fontSize.below06Ratio` 与 `p10` 都在
监视列表里，方向也对，但基线只从无头跑出来，而五篇无头全是 0.000——这项永远绿，
真机退化成什么样都抓不到。所以要给真机单开一份基线。

```bash
python scripts/qa/benchmark/run.py --write-real-machine-baseline \
     reading-brain attention-reading three-column landscape-slides formula-dense
python scripts/qa/benchmark/run.py --real-machine-gate \
     reading-brain attention-reading three-column landscape-slides formula-dense
```

两个设计决定，都是被坑出来的：

1. **它自己跑真机，不读 `out/real-machine.json` 里躺着的旧行。** 真机一次要几分
   钟且要一个跑着的 Zotero，那些旧行很可能比当前提交旧好几个版本；拿旧行比基线，
   报出来的回归分不清是"这次改坏了"还是"基线本来就旧"。所以它**不进**
   `npm run test:benchmark`——那条命令要能随手跑，真机门禁是你专门要跑时才跑。
2. **它覆盖的指标比无头少，而且必须说出来。** 真机行里只有 `layout` / `pixel` /
   `residue` 三块，`parse.*` 一项都没有（解析质量由无头路径量）。`compare` 对缺失
   的路径是静默跳过的，不点出来就会让人以为门禁全覆盖了。所以每次比对结束它会打印
   "本次实际比对 N 项指标"并逐条列出来，五篇实测是每篇 14 项。
3. **`layout.overflow.silentRight` 被有意排除在真机回归比较之外。** 它等于"度量数到
   的右溢"减去"产品自己报的右溢"，而真机测量拿不到产品的诊断，所以它在真机侧恒等于
   `overflow.right`。拿它比回归，等于把同一个数报两遍，而其中一个名字会让人误以为
   "产品开始静默溢出了"——那是无头路径上才有意义的判断。绝对底线不涉及它，所以只从
   回归比较里摘掉，无头门禁照旧用它。

每行真机结果都带 `provenance`（提交号加时间），基线文件也带。为的是一件很具体的
事：报一项回归时分得清是改坏了，还是基线采得早。

**绝对底线另补了一条字号**：`layout.fontSize.below06Ratio <= 0.5`。基线对照在这
儿不够用——基线只会把当前这个难看的值冻结成"正常"，而底线不会。一半以上的译文低
于原文六成，无论基线怎么说都是坏的。渲染端的字号下限是 `max(4, 0.4×)`，理论上这
个比例能到 1.0，取 0.5 留了余量；当前五篇最高 0.321，不会误报。

**自检从 14 条涨到 23 条**，新增 9 条全在真机门禁那一侧，并且是纯数据、不点火：
真机门禁跑一次要几分钟且要一个活着的 Zotero，进不了日常自检，可它坏了的表现是
永远绿——一个只会说绿的门禁比没有门禁更糟。所以把"它确实抓得到回归"钉在自检里，
包括一条正控：一模一样的两份数据比自己，不许报回归。少了这条，"抓得到回归"可能
只是它见什么都报。

真机基线本身也与 `compare` 直接对得上：拿 `baseline-real-machine.json` 里
landscape-slides 那一行做篡改实验，字号 0.321 改到 0.40 报回归、改到 0.55 报绝对
底线、遮罩侵入 0 改到 2 报回归、原样不动零报告。自检用的是合成数据，这一步证明
的是基线文件本身的结构与门禁兼容。

### 图内文字只翻放得下的（批 3 决策落地）

批 3 记在案的"图内文字翻不翻"，这一轮由用户拍定：**只翻放得下的**。坐标轴刻度与
图例等图内文字照旧与正文走同一条链路，但放不下中文译文的段保留原文。

两条判据，都是纯几何与纯文本，新模块 `src/core/pdf/translation/translationScope.ts`：

1. **框宽 ÷ 字号 < 1 的不翻。** 一个汉字宽约等于字号，框宽放不下一个汉字时中文
   译文必然溢出；压到渲染端的字号下限 `max(4, 0.4 × 字号)` 也放不下——实测 3 磅框
   配 6 磅字号，下限 4 磅下一个汉字仍要 4 磅，是框宽的 1.3 倍。
2. **纯数字串不翻。** 数字译成中文数字只会变宽（「20」→「二十」翻倍），保持阿拉
   伯数字宽度不变、放得下。这条不限于图内：数字在任何地方都不需要翻译。

只在目标语是中日韩时生效。窄框对中文日语是放不下，对拉丁语种的同样宽度放得下
「20」；未传目标语言时按中文算，因为这是插件的默认目标语。

**为什么不复用 `figureTextFilter`**：那个模块靠删除器的 `--inspect` 报出含文字表单
的边界框，而五篇基准夹具上它返回 0 个区域，排除从未生效（度量里一直记着这一条）。
这里的判据不依赖那条路径，自己就能认出不该译的段。

实现落在装配层：`AssemblyResult` 多一个 `keepOriginal?: boolean[]`，与
`paragraphs` / `texts` 同位，由 `pageAnalysisToAssembly` 算好挂上。下游三处都读这
一份，不各自重算，免得规则漂移：

- 主管线翻译步照它把送引擎的文本清空（`translateParagraphs` 对空串直通、不计失
  败），渲染端与删除区域照旧按空译文跳过——于是这些段不译、不遮罩、不删原文、不
  叠译文。纯公式段例外：它的 LaTeX 要经 `latexToPlain` 画出去，清空会让公式从译文
  里消失；
- 无头驱动照它把合成译文留空；
- 度量端的 `parse.figureText.paragraphs` 照它只数真会送翻译的段。

#### 指标变化

五篇里恰好 10 个段被圈中，全是坐标轴刻度，正文一段没误伤：

| 夹具 | 圈中段 | 内容 |
|---|---|---|
| attention-reading | 3 | `20` `10` `0`（6 / 6 / 3 磅宽） |
| three-column | 3 | `30` `15` `0`（6 / 6 / 3 磅宽） |
| landscape-slides | 4 | `30` `20` `10` `0`（7.5 / 7.5 / 7.5 / 3.8 磅宽） |
| reading-brain | 0 | 无图内文字 |
| formula-dense | 0 | 无图内文字 |

无头路径（→ 前为改动前）：

| 指标 | attention-reading | three-column | landscape-slides |
|---|---|---|---|
| 右溢 | 3 → **0** | 3 → **0** | 4 → **0** |
| 图内文字段 | 7 → 4 | 5 → 2 | 6 → 2 |
| 交并比 | 0.773 → 0.797 | 0.759 → 0.793 | 0.705 → 0.743 |
| 框内精确率 | 0.939 → 0.974 | 0.926 → 0.975 | 0.899 → 0.962 |
| 最差一成字号 | — | — | 0.704 → 0.767 |
| 未翻译块 | 0 → 3 | 0 → 3 | 0 → 4 |
| 渲染段数 | 38 → 35 | 27 → 24 | 19 → 15 |

真机路径：

| 指标 | attention-reading | three-column | landscape-slides |
|---|---|---|---|
| 右溢 | 2 → **0** | 2 → **0** | 5 → **0** |
| 最大右溢 | 6.00 → **0.00** | 6.00 → **0.00** | 7.50 → **0.00** |
| 字号低于 0.6 倍 | 0.084 → 0.086 | 0.051 → 0.052 | **0.321 → 0.050** |
| 交并比 | 0.721 → 0.738 | 0.710 → 0.735 | 0.711 → 0.766 |
| 未翻译块 | 1 → 3 | 1 → 3 | 0 → 4 |

右溢在两条路径上都归零。额外一笔：landscape-slides 的字号低于 0.6 倍比例从 0.321
掉到 0.050——上一轮真机审核发现的那个"近三分之一译文字号被压到原文六成以下"的
问题，根因就是这些窄段，随之一起解决了。另外两篇的该比例几乎没动（0.084→0.086、
0.051→0.052），说明那不是图内文字造成的。

图内文字段没有归零（4 / 2 / 2），与决策时的预判一致：够宽的图例照旧译。

#### 未翻译块为什么要拆开计数

`layout.utb` 从 0 涨到 3 / 3 / 4，`stats.paragraphsRendered` 相应下降——这两项是这
次决定的直接后果，门禁如实报了回归。但它们是**有意**的：那些段在输出 PDF 里确实
没有译文。

不拆开的话，一次有意改动就能把真正的缺陷信号埋掉。所以 `utbReasons` 多一类
`keptOriginal`，并新增监视项 `layout.utbReasons.noText`——它只数"该译没译"的那部分。
本次五篇的 `noText` 一项未动（全为 0），证明没有真缺陷藏在 utb 的上涨里。度量自检
补了两条钉住这个拆分。

## 调查记录与未决事项

这一节沉淀两类容易随会话流失的内容：结论容易被遗忘的调查记录，以及尚未收口的
未决事项。新会话动手前先看这一节，避免重走已走过的弯路。

### 分屏分隔条命中区：偏移判断已被实测推翻（2026-11-03）

处理 issue #4（分隔条向右拖动跳动）时，探针一度测出「分隔条的命中区比可视位置
右移约 2 像素」，并讨论过加宽分隔条或调整命中带。随后逐像素复测推翻了这个判断：
探针的 hitTest 当时只在分隔条附近取两个采样点（630 与 632），630 落在左侧窗格、
632 落在分隔条，「偏移约 2 像素」是采样不足造成的误判。实测命中区与可视位置完全
重合：分隔条的盒子从 630.2 开始，630 这个坐标确实属于左侧窗格，属正常布局结果，
不是缺陷。结论：5 像素宽度保持不变，不需要加宽，也没有单独的命中带；若报告人
反馈分隔条难抓，再重新考虑加宽。拖拽本体的根因（指针进入 PDF 窗格后 clientX
换成了阅读器内容文档的坐标系）与修复见 CHANGELOG 1.16.0。

### 逐词（卡拉OK式）朗读高亮：调研完成，未实施（2026-09-30）

句子级高亮已实现（PDF 原文与双语译文两个入口都有）。逐词高亮的调研结论：技术上
可行，唯一适配本项目「免费、离线、零配置」定位的路线是 Web Speech API 的
boundary 事件（语音合成逐词回调），必须按「引擎不上报词边界就退回句子高亮」设计
降级路径；Windows 自带语音通常上报词边界，个别语音不上报，此时表现与现状相同，
不算回归。在线语音返回词时间戳的路线（Azure 的 wordBoundary、edge-tts、
Zotero-TTS 插件的做法）不适用。参考实现：Firefox 阅读模式 Narrate（Range 矩形
叠加，不改文本节点）、Calibre（charLength 缺失时按 2 字符估词尾）、pdf.js 查找
高亮（拆开重包文本节点）。设计要点：控制器加 onboundary 回调并复用旧实例守卫；
译文面板先做（是插件自己的文档，成本低）；PDF 文本层第二步（需按页内偏移定位，
可考虑 Zotero 10 的 CSS Custom Highlight API）。未实施，未排期；不做时现状
（句子级）不受影响。注意 Zotero-TTS 为 AGPL-3.0，只能借鉴思路，不能搬代码。

### 同类插件公开议题盘点（2026-10-29 快照）

对 17 个同类仓库的公开议题逐条判定（已有 / 建议 / 暂缓 / 不做），完整清单与
判定理由见 [competitor-issues-2026-10-29.md](competitor-issues-2026-10-29.md)。
当时的 P1 建议五项全部在 1.14.0 落地（页码范围翻译、术语表、译文附件命名模板、
AI 与自定义引擎的自定义请求头、输出预算），术语表与请求头相关的问题在
1.19.0–1.21.0 继续细化；两项防御性小修（特殊文件名清洗、大写扩展名识别）同版
落地；三项测试看护（分屏共存、翻译回写、漏译对比）随批次建成。此后同类插件的
议题如有新呼声，对照该清单的判定标准增量更新，不要另起新的调研。

## 移植来源

代码自 leadero 的 PDF 翻译能力移植而来，保留了可读性注释里的溯源署名
（`// Ported from leadero/…`）。`npm run check:structure` 的 S9 只拦截
**可执行**耦合（import / require / chrome://），注释不计。

## License

Copyright (C) 2026 z-transplit contributors

AGPL-3.0 —— 见 [LICENSE](../LICENSE)。与 Zotero 本体相同的协议。
