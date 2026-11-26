---
doc_type: dev-guide
slug: sqlite-storage-verification
status: current
summary: SQLite 实施自检、真实项目保真、本机 OneDrive 验证及尚未完成的平台验收
tags: [sqlite, persistence, verification, onedrive]
last_reviewed: 2026-11-26
---

# SQLite 实施自检

本记录是实现者的自检，不是独立评审或跨平台发布验收。用户已授权实施本地工作库与 OneDrive 完整快照方案，后续测试安装及独立评审记录见末节。没有提交代码或发布正式版本；既有未提交的侧栏、3Dmol 和 Indigo 工作保留。

## 已实现

- `web/shared/project-rows.mjs`：领域对象映射到规范化行，保存只发送图谱差异、来源身份和新增图片；不依赖 Electron。
- `web/electron/project-database.cjs`、`project-schema.sql`：SQLite 与 `sqlar` 保存解析数据、完整原始文件和图片；按需读详情，来源暂存版本与图片缓存支持保存后的撤销。
- `project-publication.cjs`、`project-documents.cjs`：编辑库留在本地，保存生成完整关闭快照再替换目标；区分本地事务和成功发布，检测可观察的外部变更，保存失败保留编辑。
- `local-workspace.cjs`：解析工作目录真实路径，拒绝已知同步根目录与 Documents/Desktop；用户文档仍可在 OneDrive。
- `src/app/projectStorage.ts`、`appRuntimeEffects.ts`、`scripts/browser-projects.cjs`：桌面和浏览器共用存储，详情/图片补载不误报修改，已打开项目再次打开只切换到原会话。
- `scripts/convert-project-sqlite.cjs`：独立 ZIP 转换，校验 CRC、路径与来源哈希，拒绝覆盖原输入及已有输出。产品打开不包含旧格式分支。
- 旧 ZIP 产品模块、源文件聚焦刷新/自动重解析路径已删除。ZIP 库只用于开发转换和测试，不再是桌面运行依赖。测试/性能夹具已使用 SQLite。

代码组织遵循已确认的存储、会话、壳层和领域映射边界。新增后台原始文件校验与本地目录真实路径检查均来自方案要求；未引入云端同步 SDK 或第二套同步引擎。

## 回归与故障测试

本机报告统一保存在 `/tmp/opencode/rxncanvas-sqlite-implementation-20261126/`，该临时目录可能被系统清理。当前可复现命令见 [工作台验证](desktop-rebuild-verification.md)。

| 范围 | 结果 | 报告 |
|---|---|---|
| Vitest 工作台 | 545 项通过 | `web-tests.json` |
| Electron 会话/存储 | 71 项通过 | `electron.xml` |
| 开发/性能脚本 | 31 项通过 | `scripts.xml` |
| Python 解析 | 锁定依赖环境 64 项通过 | `python-locked-tests.log` |
| TypeScript、Vite 与 bundle budgets | 通过 | `build.log` |
| 引擎与文档 smoke | 通过 | `desktop-smoke.log` |
| 隔离 macOS 包首次启动、preload、bundled engine、恢复 | 通过 | `desktop-runtime.log` |
| 发布配置与产物结构检查 | 通过 | `release-smoke.log` |

故障验证覆盖候选生成、校验、刷盘、替换、替换后的确认失败、worker 退出、外部修改、目标消失、独立事务日志、缺失来源/图片、损坏原始字节、Save As 失败、取消、丢弃与迟到回执。原文件替换前失败保留上次正式版本；替换后无法确认结果返回 `publish_uncertain`，不宣称原文件未变。worker 退出后既有正式文档仍可读，不承诺自动恢复尚未保存的内存编辑。

Python 首次系统环境测试缺少 Open Babel；使用 `uv run --offline --isolated --with-requirements web/engine-requirements.lock python -m unittest discover` 完整通过。打包使用已经安装的 Electron 分发和缓存的锁定 Python 依赖，没有关闭 TLS 校验。

## 真实项目与界面

Ni-fxc 仅操作转换/测试副本。用户原 ZIP 的 SHA-256 保持 `21a7e311c34b3f3e53bb008d642f47b9c37b938ae28a09d23a84340b3908e564`。

- 转换、保存和重开后，154 个原始文件、4 张画布、93 个节点保持一致；原始文件共 398,117,893 字节，逐文件 SHA-256 一致。报告 `real-project.json`、`conversion.json`。
- 双倍来源样本含 308 个来源，全部原始字节再次验证通过。报告 `scaled-storage.json`。
- 浏览器打开 Ni-fxc，当前画布 57 个节点，显示 100 原子的 3D；760 像素宽无横向溢出。截图 `structure-desktop.png`、`structure-narrow.png`。
- 在界面重命名节点、保存下载，再用界面重开，名称保留，标题没有未保存标记、没有错误提示；来源条目和压缩原始字节均与保存前一致。报告 `browser-save-verification.json`，截图 `browser-reopened.png`。
- 浏览器新建项目、导入 `gaussian-water.log`、拖入画布、保存下载并重开通过：内嵌原始文件与导入文件逐字节一致，节点和解析摘要恢复，按需加载显示 3 原子的 3D 结构；标题无未保存标记、无错误提示。报告 `browser-created-verification.json`、`browser-created-reopened.json`，截图 `browser-created-reopened.png`。
- macOS 独立包恢复真实项目，显示当前画布 57 个节点，无 renderer console 错误。报告 `desktop-real-project.json`。工作台就绪不是所有缩略图生成完毕的证明。

本机性能测量与历史 ZIP 不是同轮对照；不承诺提速倍数。存储核心、renderer 和完整桌面启动口径分开记录，见 [性能说明](project-storage-performance.md)。

## OneDrive 与剩余验收

在本机运行中的 macOS OneDrive File Provider 目录创建了独立合成测试项目：会话持续打开时保存成功，第二个本地会话重开成功，原始字节一致；另一会话修改后拒绝覆盖，当前编辑可另存；目标目录没有数据库 sidecar 或未清理的候选文件。测试创建的目录已清理，没有改动用户原项目。报告 `onedrive-local.json`。

这仅验证本机 File Provider 的文件操作，**没有验证上传完成、另一台电脑收到文件、Windows 占用重试、云端占位文件下载失败、离线双机冲突及断电恢复**。普通文件同步仍存在检查与替换之间的竞态；本实现不提供跨设备事务或自动合并。上述项保留在 roadmap 验收清单中，不能标为发布验收通过。

## 使用与复现

旧文档转换生成新副本：

```bash
node web/scripts/convert-project-sqlite.cjs /absolute/old.rxncanvas /absolute/new.rxncanvas
```

存储性能仅操作临时副本：

```bash
cd web
npm run perf:storage -- --project /absolute/new.rxncanvas --samples 3 --scale 2 --output /absolute/storage.json
```

本次隔离测试包位于 `/tmp/opencode/rxncanvas-sqlite-implementation-20261126/desktop-package/mac-arm64/RxnCanvas.app`。它是本机测试产物，不是新发布版。用 `RXNCANVAS_DESKTOP_EXECUTABLE` 指定精确可执行文件运行 runtime smoke，避免测到较早安装包。

## 2026-11-26 测试安装与保存误报修复

用户随后授权安装，SQLite 测试版已安装到 `/Applications/RxnCanvas Test.app`，使用独立的 `rxncanvas-test` 配置。普通 `RxnCanvas.app` 保留。旧测试版备份见 `~/Library/Application Support/RxnCanvas-install-backups/20261126-113841/`。

用户报告的保存冲突可由仅改变文件属性复现：旧判断同时比较 inode、时间等属性与 SHA-256，内容不变也拒绝保存。修复后跨次版本比较使用大小和完整 SHA-256；单次读取仍检查文件身份与时间是否变化，以拒绝不稳定读取。用户当时的正式测试文件哈希未变，但属性发生变化；尚未确定具体修改属性的系统进程，不将原因归结为 OneDrive。

保存、项目及桌面导出错误改用所属窗口的原生对话框，冲突支持直接另存。浏览器或原生对话框不可用时使用可关闭的固定浮层；提示不再占用画布行。自动保存失败暂停重试并明确告知用户，手动成功保存后恢复。重复后台详情或图片加载错误按项目去重。用户明确确认的另存可替换同一路径；确认后再次发生外部修改仍拒绝覆盖。

本轮证据位于 `/tmp/opencode/rxncanvas-save-feedback-20261126/`：

- `web-final.json`：120 项定向测试通过；`storage-final.xml` 与 `publication-final.xml`：25 项 Electron 存储和对话框测试通过；`build-final.log`：构建通过。
- `package-runtime-final.log`：修正版独立包首次启动、引擎与项目恢复通过。此项不是已安装应用验证。
- `browser-layout.json`、`notice-desktop-final.png`、`notice-narrow-final.png`：1380 和 760 像素宽下，提示前后画布位置、尺寸一致；提示完整可见，关闭按钮可操作，无横向溢出。
- `recovery.json`：保存失败后的本地工作库已一致性备份到 `~/Documents/chemistry/RxnCanvas-SQLite-test-20261126/Ni-fxc Recovered Edits 20261126.rxncanvas`。包含改动后的画布和节点，154 个内嵌原始文件保持一致；应用校验和浏览器重开通过。备份覆盖最近一次尝试保存时的工作库状态，不声称包含之后尚未尝试保存的编辑。

修正版先放在 `~/Library/Application Support/RxnCanvas-install-staging/20261126-save-feedback/RxnCanvas Test.app`，签名校验通过，应用内存储模块与评审源代码逐文件一致。首次替换因桌面控制接口返回 `cgWindowNotFound` 而暂停，等待用户自行保存并退出，没有强制退出或丢弃编辑；后续安装结果见下节。独立评审记录随本轮证据保存；不把自测等同于独立评审。

本轮独立评审由 Paseo 中的 Claude Fable 完成，第二轮结论为 approve；第一轮五项问题均已解决，完整目标哈希为 `9855db2947b5746cee7c315fcb57153996cb5b30b5d9f6d3b5a81fd6961273fe`，记录为 `review-r2.md`。评审基于代码和报告，第二轮未独立运行测试。同一项目内相同后台加载错误在用户关闭提示后不再弹出，这是避免循环打断的取舍；切换项目或重开后可再次提示。发布故障测试也已单独运行，4 项通过（`publication-final.xml`）。

### 修正版安装完成

用户确认已退出后，修正版已替换 `/Applications/RxnCanvas Test.app` 并打开，仍使用独立的 `rxncanvas-test` 配置；普通 `/Applications/RxnCanvas.app` 未改动。替换前的测试版备份在 `~/Library/Application Support/RxnCanvas-install-backups/20261126-134316/RxnCanvas Test.app`。已安装包签名验证通过，`app.asar` SHA-256 为 `06352d61078ba7c5730b7646bd26748536205f564db4d217bc5f91de52f1187c`，与准备安装的修正版一致。报告为 `installation-complete.json`、`install.log`。

对精确路径 `/Applications/RxnCanvas Test.app/Contents/MacOS/RxnCanvas Test` 运行 `desktop:runtime:smoke` 通过，覆盖首次启动、bundled Python/cclib 与项目恢复；报告为 `installed-runtime.log`。实际窗口已恢复用户退出前另存的 `~/Documents/Ni-fxc SQLite Test.rxncanvas`；该文档 SQLite 检查通过，含 4 张画布、93 个节点、154 个内嵌原始文件，交还窗口时文档哈希未变。

原生打开面板已实机操作通过。随后用户开始操作自己的画布，停止接管窗口，因此 macOS 原生保存错误框的完整交互尚未验证；Windows 实机与跨设备 OneDrive 验收仍未完成。安装与验证边界记录在 `installation-acceptance.json`，不将启动检查等同于错误框交互验证。

### 启动台副本与原生提示核对

用户随后反馈启动台重复图标及网页式 `Project notice`。逐像素比较确认，所附提示截图与本轮浏览器验证图 `notice-desktop.png` 完全相同；这是浏览器提示样式的证据，不是 macOS 原生对话框截图。比较结果为 `screenshot-origin-check.json`。

在精确安装路径 `/Applications/RxnCanvas Test.app` 中，通过打开面板选择已有的 `invalid.rxncanvas` 无效测试文件，实际出现 macOS 原生 alert sheet，包含应用错误图标、`Could not open project`、`file is not a database` 与 `OK` 按钮；关闭后返回原画布。此项验证原生项目错误展示，不代表保存冲突另存流程或 Windows 界面也已实机验收。截图接口未捕获到原生 sheet 的文字，本次以系统无障碍树和按钮交互为证据。

重复入口来自被系统登记或索引的构建产物、安装备份及独立 Python 引擎。定向取消了这些副本的 Launch Services 登记；三个旧 App 备份及一个待安装副本各移到原父目录下的 `Application backup.noindex/`，独立引擎构建产物移到 `web/.engine-build/launchpad-backups.noindex/20261126/`。所有移动均核对关键文件 SHA-256 不变，没有删除备份、修改已安装 App 或保存研究项目。当前可还原的最近备份路径为 `~/Library/Application Support/RxnCanvas-install-backups/20261126-134316/Application backup.noindex/RxnCanvas Test.app`。

清理后 Spotlight 查询和应用清单均仅返回 `/Applications/RxnCanvas.app` 与 `/Applications/RxnCanvas Test.app`。操作及完整还原路径见 `launch-services-cleanup.json`、`application-backup-relocation.json`。后续测试安装备份应直接放在不参与索引的目录，临时包运行后定向取消登记；重新生成的独立引擎产物也需要收尾，避免再次出现入口。本轮未修改产品源代码。
