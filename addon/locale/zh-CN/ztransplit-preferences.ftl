## Z-Transplit — 设置面板文案（编辑 → 设置 → Z-Transplit）。
##
## 消息 id 以 `preferences-ztransplit-` 开头，与 Zotero 原生设置面板的
## `preferences-*` 命名习惯保持一致，同时避免与 Zotero 自己的
## `preferences-*` 消息 id 撞名（插件的 FTL 会与 Zotero 的消息一起进入同一个
## Fluent 注册表，见 Zotero.Plugins#registerLocales）。
##
## id 不带 `ztransplit-` 前缀：构建时由 zotero-plugin-scaffold 的
## build.fluent（prefixFluentMessages，默认开启）统一加上，src/utils/locale.ts
## 也按同样规则读取。详见 en-US/ztransplit.ftl 顶部说明。
##
## 约定：
##   - `<description>` 与 `<html:h2>` 小节标题用普通消息值（Fluent 会写入文本
##     内容）；
##   - XUL `<label>` 只渲染 value 属性、不渲染文本内容，消息必须写 `.value`；
##     preferences.xhtml 里的静态 value 保留，作为 Fluent 失效时的兜底；
##   - `<checkbox>` / `<button>` / `<menuitem>` 必须写 `.label`（XUL 元素只认
##     label 属性，文本内容不会显示）；
##   - 每个可调设置都配一条 `-desc` 说明，讲清作用、留空后果与默认行为。
##
## 本目录的键集合必须与 en-US 完全一致——Zotero 按文件粒度选择插件 locale，
## 缺失的文件会回落到 en-US。

## 分区标题
preferences-ztransplit-general = 常规
preferences-ztransplit-engine = 翻译引擎
preferences-ztransplit-pdf = PDF 分屏翻译

## 面板简介（Zotero 会在标题下方自动渲染）
preferences-ztransplit-intro = 文本翻译引擎与 PDF 分屏翻译所需的运行环境都在这里配置。

## ── 常规 ───────────────────────────────────────────────────────────────────
preferences-ztransplit-translate-enabled =
    .label = 启用文本翻译
preferences-ztransplit-translate-enabled-desc =
    开启后，条目面板和阅读器中才会出现翻译入口。关闭时翻译按钮和自动翻译
    都会停用，但已经填写的引擎密钥等设置会保留，随时可以重新开启。

preferences-ztransplit-translate-auto =
    .label = 打开条目时自动翻译
preferences-ztransplit-translate-auto-desc =
    打开阅读器条目或选中文本时立即翻译，不需要再点「翻译」按钮。需要先开启
    上面的「启用文本翻译」。自动翻译会按下面的字符上限分段请求，打开长文档时
    会产生较多网络请求。

preferences-ztransplit-translate-max-chars =
    .value = 单次请求最大字符数
preferences-ztransplit-translate-max-chars-desc =
    每次提交给翻译引擎的字符上限，可填 100–50000，默认 10000。超出上限的文本
    会自动分段，所以调大只是减少分段次数、增大单次请求体积；调小更保守，但
    分段更多，更容易在分段处产生语义断裂。填错或留空时会继续使用上一次的
    合法值，不会改写设置。
preferences-ztransplit-translate-max-chars-range = 请输入 100 到 50000 之间的整数。

preferences-ztransplit-name-template =
    .value = 译文附件命名模板
preferences-ztransplit-name-template-desc =
    可留空。留空时译文附件标题为默认形状 Translated (语言) · 原文名。支持
    占位符：{"{"}lang{"}"} 目标语言、{"{"}title{"}"} 原文文件名、{"{"}date{"}"}
    今天的日期。修改模板后，旧模板生成的附件不再被识别为译文，再次翻译会
    生成新附件。

preferences-ztransplit-translate-batch-tokens =
    .value = 合并批量输入上限（token）
preferences-ztransplit-translate-batch-tokens-desc =
    全文翻译与双语对照会把多个段落合并成一次模型请求，这里限制合并后的输入
    规模（按估算 token 计），可填 1000–65536，默认 8192。下一段会超出预算时
    提前收批（该批少带一个段落），而不是超限发送。调大批次更少、上下文更足，
    但思考型模型的推理开销随批次增大，超配额返回空结果的风险也更高。
preferences-ztransplit-translate-batch-tokens-range = 请输入 1000 到 65536 之间的整数。

preferences-ztransplit-output-tokens =
    .value = 单次输出上限（token）
preferences-ztransplit-output-tokens-desc =
    单次模型请求最多生成的输出 token 数，可填 0–65536，0 表示自动。思考型
    模型的隐藏推理会消耗输出配额，自动上限可能中途耗尽并返回空结果；遇到
    空结果时把这里调大（例如 32768）。显式预算同时约束空结果后的一次加大
    重试，预算不会被重试悄悄突破。留空或 0 都表示自动。
preferences-ztransplit-output-tokens-range = 请输入 0 到 65536 之间的整数（0 表示自动）。
preferences-ztransplit-glossary =
    .value = 术语表
preferences-ztransplit-glossary-desc =
    只对 AI 引擎与自定义（OpenAI 兼容）引擎生效。每行一条「原文=译文」，
    例如：transformer=变换器。每次请求只注入待译文本中出现的术语：拉丁术语
    按大小写不敏感的整词匹配，中文术语按子串匹配，跨行短语不受换行影响；
    未出现的术语不占提示词，同一术语的其他形式（如英文复数）需另立条目。
    命中术语时模型必须使用给定的译法，未列出的词不受影响。最多 200 条；
    修改术语表后，相关翻译会重新请求（不再命中旧缓存）。
preferences-ztransplit-glossary-error-bad = 术语表格式不合法：每行应为「原文=译文」，且最多 200 条。

## ── 翻译引擎 ───────────────────────────────────────────────────────────────
preferences-ztransplit-engine-type =
    .value = 引擎
preferences-ztransplit-engine-type-desc =
    选择文本翻译使用的引擎。切换引擎不会清除其它引擎已经填写的密钥，随时可以
    切回；只有当前选中的引擎会被使用。

## ── 网络区域 ───────────────────────────────────────────────────────────────
preferences-ztransplit-region =
    .value = 网络区域
preferences-ztransplit-region-auto =
    .label = 自动（不声明）
preferences-ztransplit-region-global =
    .label = 全球
preferences-ztransplit-region-cn =
    .label = 中国大陆
preferences-ztransplit-region-desc =
    首次启动时按 Zotero 的界面语言定一个初始值：简体中文界面按中国大陆处理
    （Google 端点不可达，默认改用免密钥可达的 Bing 网页引擎），其余界面语言
    按全球处理（默认用 Google）。推定结果就写在这里，随时可以改。
    选定区域后，插件把该区域的推荐值写入两类设置：仍处于出厂默认值的，以及
    上一次由区域推荐写进去的（换区域时跟着换，选「全球」就拿回 Google）。你
    自己选过的引擎永远不被覆盖。
preferences-ztransplit-region-note-applied =
    已按所选网络区域应用推荐值：仍为出厂默认、或由上一个区域推荐写入的设置被
    改写，你自己选过的引擎未被覆盖。
preferences-ztransplit-region-note-nochange =
    未改动任何设置：相关设置已符合所选区域的推荐值，或已被你手动修改。

preferences-ztransplit-engine-google =
    .label = Google 翻译
preferences-ztransplit-engine-bing =
    .label = Bing 翻译
preferences-ztransplit-engine-bingweb =
    .label = Bing 网页翻译（免密钥）
preferences-ztransplit-engine-deepl =
    .label = DeepL
preferences-ztransplit-engine-youdao =
    .label = 有道翻译
preferences-ztransplit-engine-youdaoweb =
    .label = 有道翻译（免密钥）
preferences-ztransplit-engine-ai =
    .label = AI 翻译（OpenAI 兼容）
preferences-ztransplit-engine-custom =
    .label = 自定义接口（OpenAI 兼容）
preferences-ztransplit-engine-zotero-pdf-translate =
    .label = zotero-pdf-translate 插件
preferences-ztransplit-engine-zotero-pdf-translate-missing = zotero-pdf-translate 插件（未安装）

## 密钥输入框旁的「显示密钥」复选框（勾选后临时以明文显示，不写入任何设置）
preferences-ztransplit-show-key =
    .label = 显示密钥
    .tooltiptext = 勾选后临时以明文显示密钥，方便核对粘贴结果；只影响当前输入框，不会写入任何设置。

## Google
preferences-ztransplit-google-api-key =
    .value = Google API 密钥
preferences-ztransplit-google-api-key-desc =
    可以留空。留空时使用免密钥的免费端点；填写密钥后改走官方接口，配额和稳定性
    更好。端点不可达时翻译会直接失败并显示 Google 自己的错误，不会悄悄改走别的
    接口——需要免密钥又可达的引擎，请选「Bing 网页翻译（免密钥）」或「有道翻译
    （免密钥）」，也可以在「网络区域」里选中国大陆。

## Bing
preferences-ztransplit-bing-api-key =
    .value = Bing API 密钥
preferences-ztransplit-bing-api-key-desc =
    必填。Microsoft 翻译器 REST API 的密钥，可在 Azure 门户的「翻译器」资源中
    申请。未填写时 Bing 翻译会直接失败。
preferences-ztransplit-bing-region =
    .value = 区域
preferences-ztransplit-bing-region-desc =
    可留空。多区域资源（如 chinaeast2）要与申请时保持一致，全球资源填 global
    即可。填错会返回鉴权错误。

## Bing 网页翻译（免密钥）
preferences-ztransplit-engine-bingweb-desc =
    免密钥，无需任何配置。使用必应翻译网页版接口，是中国大陆网络下无需密钥
    即可直接使用的引擎；适合明知 Google 不可达、不想每次翻译先等待其超时的
    场景。内置令牌自动刷新，失败会自动重试一次。

## DeepL
preferences-ztransplit-deepl-api-key =
    .value = DeepL API 密钥
preferences-ztransplit-deepl-api-key-desc =
    必填。DeepL API 的认证密钥，未填写时 DeepL 翻译会直接失败。
preferences-ztransplit-deepl-use-free =
    .label = 使用 DeepL 免费接口
preferences-ztransplit-deepl-use-free-desc =
    免费密钥（密钥以 :fx 结尾）必须开启；Pro 密钥请关闭。选错会返回 401/403
    鉴权错误。

## 有道翻译（智云文本翻译）
preferences-ztransplit-youdao-app-key =
    .value = 有道应用 ID
preferences-ztransplit-youdao-app-key-desc =
    必填。在有道智云控制台创建应用后获得，与下面的应用密钥配对使用。
preferences-ztransplit-youdao-app-secret =
    .value = 有道应用密钥
preferences-ztransplit-youdao-app-secret-desc =
    必填。请求签名（signType=v3）同时需要应用 ID 与应用密钥，缺任何一项都不会
    发出请求，直接报配置错误。
preferences-ztransplit-youdao-vocab-id =
    .value = 术语库 ID
preferences-ztransplit-youdao-vocab-id-desc =
    可留空。填写控制台自建的术语库 ID 后，该术语库对每次请求生效；留空表示不
    使用。
preferences-ztransplit-youdao-domain =
    .value = 翻译领域
preferences-ztransplit-youdao-domain-desc =
    按文本所属领域选择，未开通领域化翻译的应用此设置不生效。领域会改变译文，
    因此切换领域后已翻译的内容会重新请求。
preferences-ztransplit-youdao-domain-general =
    .label = 通用
preferences-ztransplit-youdao-domain-computers =
    .label = 计算机
preferences-ztransplit-youdao-domain-medicine =
    .label = 医学
preferences-ztransplit-youdao-domain-finance =
    .label = 金融
preferences-ztransplit-youdao-domain-game =
    .label = 游戏

## 有道翻译（智云文本翻译）
preferences-ztransplit-engine-youdao-desc =
    官方开放接口（有道智云文本翻译），配额与稳定性都优于免密钥演示接口；
    平台向新账户赠送体验金，普通文档翻译通常足够使用一段时间。翻译长文档
    建议使用本引擎。

## 有道翻译（免密钥）
preferences-ztransplit-engine-youdaoweb-desc =
    免密钥，无需任何配置。使用有道翻译网页版背后的演示接口，是国内网络下
    无需密钥即可直接使用的引擎之一。注意：该接口并非官方开放接口，可能随时
    变更或停摆，且对连续请求限流——双语对照逐段请求，长文档很容易触发
    （错误码 411/471）。翻译长文档建议改用上面的「有道翻译」（官方接口，
    新账户有体验金）、zotero-pdf-translate 插件（内含多种免费服务），或
    AI 翻译（OpenAI 兼容，已有接口密钥即可）。

## AI 翻译（OpenAI 兼容 + 用户自建提示词模板）
## AI 服务商预设（选中即填入端点与推荐模型，只需粘密钥）
preferences-ztransplit-ai-provider =
    .value = 服务商
preferences-ztransplit-ai-provider-desc =
    选择服务商后，接口地址和模型名会自动填好，通常只需再粘贴 API 密钥。
    不知道填什么时，先在这里选一个服务商。「自定义」留给自建网关、vLLM 等
    高级用法；选「不预设」则保留当前已填内容、不做任何改动。
preferences-ztransplit-ai-provider-none =
    .label = 不预设（保留当前填写）
preferences-ztransplit-ai-provider-deepseek =
    .label = DeepSeek
preferences-ztransplit-ai-provider-qwen =
    .label = 通义千问（阿里云百炼）
preferences-ztransplit-ai-provider-glm =
    .label = 智谱 GLM
preferences-ztransplit-ai-provider-kimi =
    .label = Kimi（月之暗面）
preferences-ztransplit-ai-provider-stepfun =
    .label = StepFun（阶跃星辰）
preferences-ztransplit-ai-provider-openai =
    .label = OpenAI（国际网络）
preferences-ztransplit-ai-provider-ollama =
    .label = Ollama（本机，无需密钥）
preferences-ztransplit-ai-provider-lmstudio =
    .label = LM Studio（本机，无需密钥）
preferences-ztransplit-ai-provider-custom =
    .label = 自定义
preferences-ztransplit-ai-test-button =
    .label = 测试连接
    .tooltiptext = 用当前填写的地址、密钥和模型发送一个最小请求，验证配置是否正确。
preferences-ztransplit-ai-test-checking = 正在测试…
preferences-ztransplit-ai-test-nobundle =
    插件主模块尚未加载，无法测试。请重启 Zotero 后重试。

preferences-ztransplit-ai-api-url =
    .value = 接口地址
preferences-ztransplit-ai-api-url-desc =
    必填。OpenAI 兼容的 chat/completions 地址，例如
    https://api.example.com/v1/chat/completions，也可以是本地模型服务
    （如 http://127.0.0.1:11434/v1）。留空时翻译会失败。
preferences-ztransplit-ai-api-key =
    .value = API 密钥
preferences-ztransplit-ai-api-key-desc =
    可留空。云端服务通常必填；本地模型服务（Ollama、LM Studio 等）一般不
    需要密钥，留空时不会发送 Authorization 头。
preferences-ztransplit-ai-model =
    .value = 模型
preferences-ztransplit-ai-model-desc =
    可留空。要调用的模型名，例如 gpt-4o-mini、qwen-max、glm-4.7。留空时由
    服务端使用默认模型，翻译质量不受保证。
preferences-ztransplit-ai-prompt =
    .value = 翻译提示词模板
preferences-ztransplit-ai-prompt-desc =
    发送给模型的内容，留空表示使用内置默认模板。模板必须包含三个占位符：
    {"{{"}text{"}}"}（待翻译原文的位置）、{"{{"}sourceLang{"}}"}（源语言名称）、
    {"{{"}targetLang{"}}"}（目标语言名称）；语言名称由插件自动填成可读名称，
    例如「Simplified Chinese」。公式在翻译前会被替换成 {"{"}v0{"}"}、{"{"}v1{"}"}
    这样的标记，默认模板会要求模型原样保留。非法模板不会写入设置；若已存有
    非法模板，选择该引擎时会被就绪检查拦下并提示回到这里修改。
preferences-ztransplit-ai-prompt-restore =
    .label = 恢复默认模板

preferences-ztransplit-ai-headers =
    .value = 自定义请求头
preferences-ztransplit-ai-headers-desc =
    可留空。随每个请求额外发送的 HTTP 头，每行一条，格式为「名称: 值」，例如
    X-Tenant-Id: my-team。与内置头同名时以这里的值为准；非法行不会写入设置。
    修改后相关翻译会重新请求（不再命中旧缓存）。

## AI 提示词模板的非法原因（与引擎运行时报错同一套措辞，编辑时就地提示；
## 面板脚本只负责把本地化文案搬到错误节点，不写死任何字符串）
preferences-ztransplit-ai-prompt-error-too-long =
    模板过长：最多 4000 个字符。
preferences-ztransplit-ai-headers-error-bad-line =
    请求头格式不合法：每行应为「名称: 值」，名称只能含字母、数字与短横线等。
preferences-ztransplit-custom-headers-error-bad-line =
    请求头格式不合法：每行应为「名称: 值」，名称只能含字母、数字与短横线等。
preferences-ztransplit-ai-prompt-error-unknown-placeholder =
    模板包含未知占位符：只支持 {"{{"}text{"}}"}、{"{{"}sourceLang{"}}"}、{"{{"}targetLang{"}}"}（双花括号）。
preferences-ztransplit-ai-prompt-error-missing-text =
    模板缺少 {"{{"}text{"}}"}：它是待翻译原文所在的位置。
preferences-ztransplit-ai-prompt-error-duplicate-text =
    模板里 {"{{"}text{"}}"} 出现了多次：待翻译原文只能发送一次。
preferences-ztransplit-ai-prompt-error-missing-source-lang =
    模板缺少 {"{{"}sourceLang{"}}"}：它是源语言名称所在的位置。
preferences-ztransplit-ai-prompt-error-missing-target-lang =
    模板缺少 {"{{"}targetLang{"}}"}：它是目标语言名称所在的位置。
preferences-ztransplit-ai-prompt-error-unbalanced-braces =
    模板的花括号不成对：占位符写成双花括号（{"{{"}text{"}}"}），公式标记写成单花括号（{"{"}v0{"}"}）。

## 自定义（OpenAI 兼容）
preferences-ztransplit-custom-api-url =
    .value = 接口地址
preferences-ztransplit-custom-api-url-desc =
    必填。OpenAI 兼容的 chat/completions 地址，例如
    https://api.example.com/v1/chat/completions。留空时翻译会失败。
preferences-ztransplit-custom-api-key =
    .value = API 密钥
preferences-ztransplit-custom-api-key-desc =
    必填。该服务的密钥，通常作为 Authorization: Bearer <密钥> 发送。留空时
    翻译会失败。
preferences-ztransplit-custom-model =
    .value = 模型
preferences-ztransplit-custom-model-desc =
    可留空。要调用的模型名，例如 gpt-4o-mini。留空时由服务端使用默认模型，
    翻译质量不受保证。
preferences-ztransplit-custom-headers =
    .value = 自定义请求头
preferences-ztransplit-custom-headers-desc =
    可留空。随每个请求额外发送的 HTTP 头，每行一条，格式为「名称: 值」。与
    内置头同名时以这里的值为准；非法行不会写入设置。修改后相关翻译会重新
    请求（不再命中旧缓存）。

## zotero-pdf-translate
preferences-ztransplit-pdftranslate-installed =
    已检测到 zotero-pdf-translate 插件，文本翻译请求会转交给它处理。
preferences-ztransplit-pdftranslate-missing =
    未检测到 zotero-pdf-translate 插件。请在 Zotero 的「工具 → 插件」中
    安装并启用它，否则选择该引擎时翻译会失败。

## ── PDF 分屏翻译 ───────────────────────────────────────────────────────────
preferences-ztransplit-pdf-java-title =
    .value = Java 运行库
preferences-ztransplit-pdf-java-desc =
    保留排版的 PDF 翻译需要 Java 11 或更高版本来解析 PDF 内容。没有安装 Java
    时该功能不可用：在阅读器中右键点击 PDF，选择「翻译并分屏」时会自动检测，
    未检测到会弹窗引导下载安装便携版 Java（约 40MB，解压到数据目录，无需
    管理员权限），安装完成后再次点击该菜单即可。也可以用下面的「安装 /
    修复…」随时主动安装或重装。

preferences-ztransplit-pdf-java-check =
    .label = 检测状态
preferences-ztransplit-pdf-java-install =
    .label = 安装 / 修复…
preferences-ztransplit-pdf-java-installing =
    .label = 正在安装…
preferences-ztransplit-pdf-java-status-checking =
    正在检测 Java 运行库…
preferences-ztransplit-pdf-java-status-installing =
    正在下载并安装 Java 运行库，进度显示在 Zotero 主窗口。完成后此处会自动刷新状态。
preferences-ztransplit-pdf-java-status-ready-managed =
    Java 运行库可用：{ $version }（插件管理的便携版，位于数据目录）。
preferences-ztransplit-pdf-java-status-ready-system =
    Java 运行库可用：{ $version }（系统安装）。
preferences-ztransplit-pdf-java-status-too-old =
    检测到 Java { $version }，但解析需要 Java 11 或更高版本。请点「安装 / 修复…」自动安装较新版本。
preferences-ztransplit-pdf-java-status-missing =
    未检测到可用的 Java 运行库。点「安装 / 修复…」自动下载便携版（约 40MB，安装到数据目录，无需管理员权限）。
preferences-ztransplit-pdf-java-status-error =
    检测失败：{ $detail }。请稍后再点「检测状态」重试；仍失败请查看调试输出。
preferences-ztransplit-pdf-java-status-nobundle =
    插件主包未加载，无法检测或安装。请重启 Zotero；仍未恢复时请重新安装本插件。

## OpenDataLoader 解析组件（精简版安装包的下载/修复入口）
preferences-ztransplit-pdf-odl-comp =
    .value = 解析组件
preferences-ztransplit-pdf-odl-comp-check =
    .label = 检查状态
preferences-ztransplit-pdf-odl-comp-download =
    .label = 下载 / 修复…
preferences-ztransplit-pdf-odl-comp-downloading =
    .label = 正在下载…
preferences-ztransplit-pdf-odl-comp-desc =
    精简版安装包不内置约 24MB 的解析组件：首次「翻译并分屏」时自动从镜像下载，逐字节校验后保存到数据目录。组件缺失或下载失败时，点「下载 / 修复…」手动重试；下载进度显示在 Zotero 主窗口。
preferences-ztransplit-pdf-odl-comp-status-checking =
    正在检查解析组件…
preferences-ztransplit-pdf-odl-comp-status-downloading =
    正在下载解析组件，进度显示在 Zotero 主窗口。完成后此处会自动刷新状态。
preferences-ztransplit-pdf-odl-comp-status-ready-landed =
    解析组件就绪：{ $version }（已下载到数据目录）。
preferences-ztransplit-pdf-odl-comp-status-ready-bundled =
    解析组件就绪：{ $version }（安装包内置）。
preferences-ztransplit-pdf-odl-comp-status-missing =
    未找到解析组件。点「下载 / 修复…」自动从镜像下载（约 24MB，保存到数据目录，无需重新安装插件）；下载失败时请检查网络后重试。
preferences-ztransplit-pdf-odl-comp-status-error =
    检查失败：{ $detail }。请稍后再点「检查状态」重试；仍失败请查看调试输出。
preferences-ztransplit-pdf-odl-comp-download-failed =
    下载失败：{ $detail }。请检查网络后再点一次「下载 / 修复…」。
preferences-ztransplit-pdf-odl-comp-status-nobundle =
    插件主包未加载，无法检查或下载解析组件。请重启 Zotero；仍未恢复时请重新安装本插件。

preferences-ztransplit-pdf-fonts-title =
    .value = 字体覆盖目录
preferences-ztransplit-pdf-fonts-desc =
    把自定义字体文件放进下面的目录即可覆盖 PDF 翻译使用的默认字体：常规字体
    命名为 translated-regular.ttf，粗体、斜体、粗斜体分别命名为
    translated-bold.ttf、translated-italic.ttf、translated-bold-italic.ttf
    （.otf / .ttc 同样接受）。想匹配论文的衬线风格可放入思源宋体。
    目录不存在时会自动创建，放入的字体在下次翻译时生效。
preferences-ztransplit-pdf-fonts-path =
    .value = 字体目录

# 字体目录在拿不到数据目录时的回退显示（花括号按 Fluent 语法转义）
preferences-ztransplit-data-dir-placeholder = {"{"}数据目录{"}"}

preferences-ztransplit-pdf-lang-title =
    .value = 译文语言
preferences-ztransplit-pdf-lang =
    .value = 目标语言
preferences-ztransplit-pdf-lang-desc =
    PDF 分屏翻译的目标语言；Zotero 10 双语对照视图与朗读译文也使用它作为
    默认目标语言。填写 BCP-47 语言码，如 zh-CN、en-US、ja-JP。留空时跟随
    Zotero 的界面语言（默认行为）。阅读器条目面板的文本翻译使用自己的
    目标语言框，与此处互不影响。

## OpenDataLoader 解析选项（addon/prefs.js 的 pdfParser.opendataloader.*）
preferences-ztransplit-pdf-odl-title =
    .value = OpenDataLoader 解析选项
preferences-ztransplit-pdf-odl-desc =
    以下选项控制本地 Java 解析组件的行为，影响「翻译并分屏」的版面解析质量
    与耗时。除超时外，改动都在下次翻译时生效。
preferences-ztransplit-pdf-odl-enabled =
    .label = 启用 OpenDataLoader 解析
preferences-ztransplit-pdf-odl-enabled-desc =
    OpenDataLoader 是「翻译并分屏」唯一使用的版面解析后端。关闭后翻译并分屏
    会直接失败并提示回到这里开启；除非它在你的系统上确实无法运行，否则应保持
    开启。
preferences-ztransplit-pdf-odl-table =
    .value = 表格识别
preferences-ztransplit-pdf-odl-table-default =
    .label = 默认（按边框识别）
preferences-ztransplit-pdf-odl-table-cluster =
    .label = 聚类（无边框表格）
preferences-ztransplit-pdf-odl-table-desc =
    表格识别方法。「默认」按表格线切分，适合有线框的表格；「聚类」按文本块
    聚类，适合无边框表格，但耗时更长、误判率略高。
preferences-ztransplit-pdf-odl-structtree =
    .label = 使用结构树判定阅读顺序
preferences-ztransplit-pdf-odl-structtree-desc =
    PDF 自带结构树（StructTree）时按它判定阅读顺序，多栏排版更准确；没有
    结构树的 PDF 不受影响，但解析会稍慢。
preferences-ztransplit-pdf-odl-timeout =
    .value = 解析超时（秒）
preferences-ztransplit-pdf-odl-timeout-desc =
    单次版面解析的最长等待时间，可填 30–3600 秒，默认 300。大文档或慢磁盘上
    解析超时会表现为翻译失败，调大之前请先确认不是 Java 未安装。填错或留空时
    会继续使用上一次的合法值，不会改写设置。
preferences-ztransplit-pdf-odl-timeout-range = 请输入 30 到 3600 之间的整数。
preferences-ztransplit-pdf-odl-images =
    .label = 返回嵌入图像
preferences-ztransplit-pdf-odl-images-desc =
    让解析器输出页面内嵌图像，翻译后随译文贴回原位置，图表更完整；关闭后只
    翻译文字，图像区域留白，解析更快、生成的文件更小。
preferences-ztransplit-pdf-removal-enabled =
    .label = 删除已翻译段落的原文
preferences-ztransplit-pdf-removal-enabled-desc =
    翻译并分屏时先从 PDF 中真正删除已翻译段落的原文，再叠加译文；删后的译
    文可正常搜索与复制，不再翻出被遮住的原文。删除失败会自动回退为白色遮
    罩，关闭后始终使用遮罩。
preferences-ztransplit-pdf-scan-enabled =
    .label = 识别扫描页（实验性）
preferences-ztransplit-pdf-scan-enabled-desc =
    翻译前逐页判断：扫描页与乱码文本层页交给本地识别侧车还原文字，数字页
    仍走 OpenDataLoader。未配置侧车或识别跳过的页保持原文，不会静默丢
    弃。属于实验性能力，识别速度与准确率取决于侧车所装的模型。
preferences-ztransplit-pdf-scan-sidecar =
    .value = 识别侧车命令
preferences-ztransplit-pdf-scan-sidecar-desc =
    完整命令行，例如 "C:\Python\python.exe" C:\tools\scan-sidecar\sidecar.py；
    路径带空格时必须加引号。留空表示未配置：扫描页保持原文，翻译流程不受
    影响。设置方法见开发文档的「扫描页识别侧车」一节。
preferences-ztransplit-pdf-scan-dpi =
    .value = 识别分辨率（dpi）
preferences-ztransplit-pdf-scan-dpi-desc =
    送侧车渲染的页面分辨率，可填 72–600，默认 200。调高更清晰但更慢；填写
    超出范围的值时按最接近的边界处理。
preferences-ztransplit-pdf-scan-batch =
    .value = 每批页数
preferences-ztransplit-pdf-scan-batch-desc =
    一次调用侧车连续识别的页数，可填 1–200，默认 10。批次越小单次等待越
    短、断点越细；每批结束会记录一次进度，全部批完成后才进入翻译。
preferences-ztransplit-pdf-scan-timeout =
    .value = 单批超时（秒）
preferences-ztransplit-pdf-scan-models =
    .value = 模型档位
preferences-ztransplit-pdf-scan-models-light =
    .label = 轻量（默认）· 本地 · 约 52 MB
preferences-ztransplit-pdf-scan-models-api =
    .label = 远程（API）· 需令牌 · 文档离机
preferences-ztransplit-pdf-scan-models-desc =
    识别档位决定识别在哪跑、认多细。两档都完整支持扫描件，版面检测与行级
    文字都跑；单个模型都不超过 500 MB。

    「轻量」（默认）在本地跑：只下载三个模型，权重合计约 52 MB，单个最大
    22.3 MB，内存峰值实测 1.02 GB；公式与表格按源文件原图保留，页面上看得见，
    但不转成可搜索的结构。

    「远程（API）」不下载任何模型、不占本地内存，把页面图发给下面的服务商，
    表格与公式都转成结构化结果，速度取决于网络与服务端排队。

    选远程档前请知道两件事：文档图片会离开本机，发到第三方服务器；远程服务
    按页计免费额度，超限会失败（PaddleOCR 每用户每模型每日 3000 页）。

    切换档位后，新档位的模型在下次识别时按需下载，「远程」首次运行要多等
    一会；点「修复（重装）…」可清掉重装。
preferences-ztransplit-pdf-scan-api-provider =
    .value = 远程服务商
preferences-ztransplit-pdf-scan-api-provider-paddleocr =
    .label = PaddleOCR 官方服务
preferences-ztransplit-pdf-scan-api-provider-mineru =
    .label = MinerU
preferences-ztransplit-pdf-scan-api-token =
    .value = 访问令牌
preferences-ztransplit-pdf-scan-timeout-desc =
    一批页面的最长识别时间，可填 30–3600，默认 1800。每批都是一个新进程，
    要先加载模型（约一两分钟）再逐页识别；兼容模式（本机不支持 oneDNN
    加速时自动启用）没有加速，慢机器上十分钟不够用，所以默认给到半小时。
    超时的批按失败记账（该批页面保持原文），不影响已完成的批次。
preferences-ztransplit-pdf-scan-python =
    .value = 识别运行时
preferences-ztransplit-pdf-scan-python-desc =
    识别侧车所需的 Python。机器上已有合格的 Python（3.9 以上、带 pip、64 位）时
    识别直接用它，不额外下载；点「安装 / 修复…」则显式安装插件自己分发的运行时
    （约 20–70 MB，存到 Zotero 数据目录，指纹核对通过才启用）。识别依赖与模型
    由下面的「识别环境」一键装好。
preferences-ztransplit-pdf-scan-env =
    .value = 识别环境
preferences-ztransplit-pdf-scan-env-desc =
    一键装好扫描识别所需的全部组件：解释器、识别依赖与模型，装好后自动填好上面的
    「识别侧车命令」。机器上已有合格的 Python 时直接使用它（依赖会装入那个环境），
    没有时才下载插件分发的运行时。模型只下载上面「模型档位」选中的那一档：默认
    轻量档约 52 MB，选「远程（API）」则不下载任何模型。首次安装可能持续几分钟到十几分钟，
    进度显示在 Zotero 主窗口。安装失败时，这里会说明失败发生在哪一步；「修复」
    先删掉已装的环境再重装，重装会下载当前档位的模型。
preferences-ztransplit-pdf-scan-env-install =
    .label = 一键安装识别环境
preferences-ztransplit-pdf-scan-env-installing =
    .label = 正在安装…
preferences-ztransplit-pdf-scan-env-ready = 已就绪，无需再填命令
preferences-ztransplit-pdf-scan-env-ready-system = 已就绪（使用机器上已有的 Python），无需再填命令
preferences-ztransplit-pdf-scan-env-ready-compat = 。兼容模式：本机处理器不支持 oneDNN 加速，已自动关掉，识别速度略慢
preferences-ztransplit-pdf-scan-env-repair =
    .label = 修复（重装）…
preferences-ztransplit-pdf-scan-python-check =
    .label = 检查状态
preferences-ztransplit-pdf-scan-python-install =
    .label = 安装 / 修复…
preferences-ztransplit-pdf-scan-python-installing =
    .label = 正在安装…
preferences-ztransplit-pdf-scan-python-status-not-installed = 未安装
preferences-ztransplit-pdf-scan-python-status-ready = 已安装：Python { $version }（插件分发）
preferences-ztransplit-pdf-scan-python-status-ready-system = 已安装：Python { $version }（机器上已有，未使用插件分发的运行时）
preferences-ztransplit-pdf-scan-python-status-checking = 正在检查识别运行时…
preferences-ztransplit-pdf-scan-python-status-installing = 正在安装识别运行时，进度显示在 Zotero 主窗口。完成后此处会自动刷新状态。
preferences-ztransplit-pdf-scan-python-status-nobundle = 插件主包未加载，无法检查或安装识别运行时。请重启 Zotero；仍未恢复时请重新安装本插件。
preferences-ztransplit-pdf-scan-python-install-failed = 安装失败：{ $detail }

## ── 词卡 ───────────────────────────────────────────────────────────────────
preferences-ztransplit-wordcards-enabled =
    .label = 记录查过的单词（词卡）
preferences-ztransplit-wordcards-enabled-desc =
    开启后，在 PDF 阅读器中选中一个单词会按词典卡片查询（音标、词性、释义、
    例句），并自动积累到「词卡」标签页中。关闭后单词按普通文本翻译，已有词卡
    保留，可随时重新开启。
