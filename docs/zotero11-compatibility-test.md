# Zotero 11 兼容适配与回归报告

- 日期：2026-12-31
- 插件：Z-Transplit v1.24.0（Zotero 11 兼容适配）
- 宿主：Zotero 11.0.1 Windows x64（Mozilla 平台 153）
- 回归宿主：Zotero 10.0.10 Windows x64
- 隔离环境：`D:\zotero11-qa3`、`D:\zotero11-qa-xpi`、`D:\zotero10-qa-compat`
- 官方参考：[Zotero 11 发布说明](https://www.zotero.org/blog/zotero-11/)、[Zotero 11 for Developers](https://www.zotero.org/support/dev/zotero_11_for_developers)

## 结论

**适配已完成并在 Zotero 11.0.1 真机通过回归。** 插件声明 `strict_min_version: "10.0"`、`strict_max_version: "11.*"`，同时保留 Zotero 10 支持。

首个测试轮发现 `10.*` 门禁与 5 个运行时阻断点；实施修复后又发现双语阅读退出后懒队列在 Zotero 11 的“dead object”异常下无法自停，已一并修复。最终构建产物可从 XPI 文件直接安装并在 Zotero 11.0.1 启动。

## 适配内容

| # | 问题 | 修复位置 | 验证结果 |
| --- | --- | --- | --- |
| 1 | 稳定版 Zotero 11 因 `strict_max_version: "10.*"` 禁用插件；自动更新清单同样限制 10.* | `addon/manifest.json`、`scripts/make-update-manifests.mjs`、`package.json` | 构建产物 manifest 与 `update.json` 均为 `11.*`；真实 XPI 安装 `active:true`、`appDisabled:false` |
| 2 | bundle 未获得 `Localization`，`Zotero.getGlobal` 在 11 已移除，菜单显示原始 Fluent ID、翻译面板空白 | `addon/bootstrap.js` 将 bootstrap 作用域的 `Localization` 传入 bundle `ctx`；优先使用 `loadSubScriptWithOptions(allowUnsafeURL: true)` 加载 bundle | `snapshot` 返回正常英文标签；翻译面板按钮、输入框、双语控制条均正常本地化，无裸 FTL ID |
| 3 | Zotero 11 的 XUL 布尔属性按“是否存在”判断，`hidden="false"` / `checked="false"` 实际为真，条目右键子菜单在选中 PDF 时仍隐藏 | `src/modules/registerItemTreeMenu.ts` 改用 `menu.hidden = !show`、`mi.checked = ...` 等属性赋值 | Zotero 11 中选中 PDF 时 `hiddenProperty:false`、`hiddenAttr:null`，5 个条目均可见且 `checkedProperty:false` |
| 4 | Zotero 11 支持一窗多库标签页，`onMainWindowLoad` 先于库视图创建；旧代码只注入文档级工具栏按钮，第二个库标签页无入口 | `addon/bootstrap.js` 新增 `onLibraryViewLoad` / `onLibraryViewUnload`；`src/hooks.ts` 转发；`src/modules/registerWordCardsUI.ts` 按 `LibraryView.getElement("zotero-items-toolbar")` 注入并逐视图清理，Zotero 10 文档级回退保留 | 新建第二个库标签页后两个工具栏分别有 `ztransplit-wordcards-button` 与带 tab 后缀的按钮；在第二标签页选中 PDF 时子菜单可见；关闭标签页后按钮移除 |
| 5 | 分屏 `<browser>` 初始 `about:blank` 已是 `complete`，旧 `waitForBrowserLoad` 提前返回，调用 `createReader` 报 `wrappedWin.createReader is not a function` | `src/core/pdf/splitview/readerPaneAdapter.ts` 改为轮询，要求文档 URL 含 `reader.html` 且 `readyState === "complete"`，15s 超时 | Zotero 11 中“分屏阅读”成功，`ztransplit-split-resizer` 存在，两个注入阅读器均有内部 reader、iframe 与 `#viewerContainer` |
| 6 | 退出双语阅读后 SDT 文档成为 dead object，`lazyQueue.poll()` 捕获异常后只记录不停止，700ms 定时器持续空转并不断报 `TypeError: can't access dead object`，同时 `onStopped` 不触发导致会话状态残留 | `src/core/pdf/sdt/lazyQueue.ts` 在 poll 捕获到不可访问视图时 `stop()` 并触发 `onStopped` | 退出双语阅读后日志仅出现 1 条 `lazyQueue poll stopped`，无重复异常；定时器已清除，会话结束回调触发 |

## 自动化测试

- `npx tsc --noEmit`：通过。
- `npm run test:unit`：**1723 通过，1 跳过**（含本次新增的 9 个回归用例）。
- `npm run build`：production XPI 构建成功，产物 `.scaffold/build/z-transplit.xpi`（5,288,620 字节左右，以实际构建为准）。
- `node scripts/structure-check.mjs`：**9/9 通过**。
- 新增回归测试：
  - `tests/node/readerPaneAdapter-reader-load.spec.ts`：忽略 `about:blank`、等待 `reader.html` 就绪、已就绪立即返回、超时拒绝。
  - `tests/unit/modules/registerItemTreeMenu.bool.test.ts`：Zotero 11 presence-based 布尔语义下子菜单显隐与勾选状态。
  - `tests/unit/modules/registerWordCardsUI.test.ts`：多库视图逐视图注入/幂等/按视图与按窗口清理/Zotero 10 回退。
  - `tests/unit/readAloud/lazyQueue.timer.test.ts` 增补：dead object 异常时自停且只通知一次。

## Zotero 11.0.1 真机回归明细

证据目录：`D:\zotero11-qa3\evidence`，日志 `D:\zotero11-qa3\zotero-stdout-final.log`，探针 `D:\zotero11-test\probe-z11.js`。

| 项目 | 结果 | 关键证据 |
| --- | --- | --- |
| 真实 XPI 文件安装（`jar:file:...!/`） | **通过** | `D:\zotero11-qa-xpi\profile\extensions.json`：`active:true`、`appDisabled:false`；日志出现 startup、section、Tools/工具栏、设置 pane 注册 |
| 插件启动与初始化 | **通过** | `z11Info.json`：`addon.initialized:true`，Zotero 11.0.1 |
| 设置面板 | **通过** | `prefs.json`：`paneFound:true`、`containsRawIds:false`，字段与默认值正常 |
| 条目右键子菜单 | **通过** | `z11ItemTree.json`：选中 PDF 时子菜单 `hiddenProperty:false`，5 项可见、均未勾选 |
| 工具菜单 / 生词本 | **通过** | `z11Info`、`wordcards.json`：Tools 项存在，生词本标签页打开、DOM 完整、无 FTL 泄漏 |
| 多主窗口 | **通过** | `z11MultiWindow.json`：打开第二个主窗口后两窗口均有子菜单、Tools 项与工具栏按钮 |
| 多库标签页 | **通过** | `z11LibraryTab.json`：两个视图各有一个按钮；第二标签页选中 PDF 时子菜单可见；关闭后仅剩 1 个视图且旧视图按钮清空 |
| 阅读器翻译面板 | **通过** | `openContextPane.json`：打开阅读器右侧面板后自动渲染，无裸 FTL ID，含“Refresh selection”“Bilingual reading”及朗读按钮 |
| 划词读取与翻译提交 | **通过（宿主链路）** | `selectText` 选中 186 字符；`paneFlow` 显示原文并进入 Translating；本机网络导致最终 `AbortError`，非 Zotero 11 兼容问题 |
| 双语阅读（SDT） | **通过** | `bilingual.json` toggle `data-active:true`；`biState.json` 生成 18 个区块，模式 `ztransplit-bi-mode-interleave` |
| 双语退出清理 | **通过** | `biTeardown` 成功退出；日志仅 1 条 `lazyQueue poll stopped`，之后无重复 `lazyQueue poll` 错误 |
| 分屏对照 | **通过** | `menus.json` 调用成功（约 1.37s）；`splitPanes.json` 存在 `ztransplit-split-resizer`，2 个注入阅读器均有内部 reader 与 `viewerContainer` |
| 自动更新清单 | **通过** | `.scaffold/build/update.json` 的 `strict_min_version:"10.0"`、`strict_max_version:"11.*"` |

## Zotero 10.0.10 回归

证据目录：`D:\zotero10-qa-compat\evidence`。

- 启动与初始化、条目菜单、设置面板、本地化均正常（`snapshot.json`）。
- 翻译面板正常渲染，无裸 FTL ID，划词读取 186 字符并进入翻译流程（`openContextPane.json`、`paneFlow.json`）。
- “分屏阅读”成功创建两个阅读器与分隔条（`splitPanes.json`）。

## 未覆盖 / 后续注意

- 测试机网络环境使 Google 翻译请求返回 `AbortError`，本轮不评价翻译质量、引擎可达性或全文 PDF 翻译/OCR 的实际译文产出；宿主 UI、事件、菜单、双语会话与分屏阅读器链路均已验证。
- 未单独回归 Zotero 11 “第二主窗口内直接发起分屏”的目标窗口选择；当前运行入口使用 `Zotero.getMainWindow()`，在极端多窗口场景仍建议后续改为使用事件所属窗口。
- 未在 macOS / Linux 上重复测试；本轮为 Windows x64。
