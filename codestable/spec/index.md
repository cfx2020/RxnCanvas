---
doc_type: project-spec
slug: rxncanvas
status: current
last_reviewed: 2026-12-08
tags: [desktop, electron, react, python, architecture]
---

# RxnCanvas 当前能力与架构

RxnCanvas 是本地优先的计算化学反应图谱编辑器。当前应用由 React/TypeScript/Vite 工作台、Electron 桌面壳和 Python+cclib 解析引擎组成。macOS 与 Windows 共用 renderer；浏览器开发预览通过 Vite 的同源本地接口调用同一 Python 引擎。

## 使用路径

用户创建或打开课题项目，导入 Gaussian、ORCA 或 XYZ/extxyz 文件，选择解析候选并登记节点。画布用于连接反应步骤、编辑加入与释放物种、设置能量零点和添加标注。表格集中查看绝对或相对能量，路径对照默认联动显示相邻结构，关闭联动后可在各窗口独立比较其他路径的结构。结果可保存为包含原始文件的 `.rxncanvas` 文档，并导出 PNG、CDXML 或 XLSX。

各项目共享其来源文件，各画布独立保存图谱、标注和视口。相互独立的反应路径可分别选择零点，同一连通路径保留一个零点。项目与画布的删除操作先显示确认对话框，删除项目移除当前工作区中的登记，磁盘上的计算原文件和已保存文档继续保留。

工作台采用项目侧栏、中央编辑区和功能侧栏的三栏布局。左右栏可独立折叠或拖动宽度，画布与路径对照共用右栏宽度和浮动工具条位置。当前默认左栏为 204px，右栏为 304px，已保存的个人宽度优先。

## 模块与职责

| 模块 | 当前职责 | 代码入口 |
|---|---|---|
| 工作台 | 项目/文件列表、多画布、节点与反应连线、表格、Inspector、设置、命令面板 | `web/src/app/App.tsx` |
| 结构化数据 | 项目包、节点、边、能垒、标注、来源账本、解析类型 | `web/src/domain/projectPackages.ts`、`web/src/domain/sourceParseTypes.ts` |
| 图谱与能量 | 显式步骤语义、系数、各独立路径零点、相对能量、布局和编辑历史 | `web/src/app/energyDisplay.ts`、`web/src/domain/reactionGraphRoles.ts`、`web/src/app/stepCompositionAuthoring.ts`、`web/src/app/canvasGeometry.ts` |
| 解析引擎 | 完整文件解析、候选登记、项目校验及 JSON 命令 | `rxncanvas/engine.py`、`rxncanvas/engine_ipc.py` |
| 桌面壳 | 窗口、文件对话框、文档会话、进程池和本机偏好 | `web/electron/main.cjs`、`web/electron/project-documents.cjs`、`web/electron/engine-bridge.cjs` |
| 项目存储 | 领域行映射、SQLite worker、本地工作库、完整快照发布与外部冲突检测 | `web/shared/project-rows.mjs`、`web/electron/project-database.cjs`、`web/electron/project-publication.cjs` |
| 浏览器解析接入 | 上传完整 File bytes、限流、临时文件清理、引擎状态 | `web/scripts/browser-engine.cjs`、`web/src/app/browserEngine.ts` |
| 结构显示与编辑 | 受控 2D depiction、Ketcher 编辑、3Dmol 查看/振动/量测 | `web/src/app/Molecule2DDepiction.tsx`、`web/src/app/KetcherEditorHost.tsx`、`web/src/app/Molecule3DmolViewer.tsx` |
| 报告 | PNG、CDXML、XLSX 生成及保存 | `web/src/domain/reportExports.ts`、`web/src/app/reportExportWorkflow.ts` |

## 数据流

1. 桌面通过 IPC 导入，在解析前冻结完整原文件快照，Python 解析与来源库暂存消费同一份快照。浏览器通过同源 loopback 上传完整字节。提交来源行时绑定 source id 和 SHA-256，后续读取来自会话中冻结的来源版本。
2. 打开先读取全部画布图谱与来源摘要。当前画布读取坐标，结构对话框和导出按需读取振动详情，图片按需读取。Gaussian/ORCA 标准字段由 cclib 提供，解析失败显式返回错误，不以 preview 文本代替完整输入。
3. 项目共享 `files`；各画布独立保存节点、边、能垒、画布与路径对照各自的文字/图片标注、视口和选择。`ProjectWorkspaceSnapshot` 负责运行时投影，`buildProjectPackage()` 写出 schemaVersion 2 的界面快照。SQLite 文档当前使用独立的 schema 版本 4。
4. 相对能量在 renderer 的纯函数中计算，消费节点能量、系数、显式 edge stepRole 和节点上的路径零点标记。反应路径按普通路径连线的连通分量确定，加入与释放物种不把独立路径连成一组。报告生成复用这些结果。
5. 界面编辑保留在内存；保存先更新本地 SQLite 工作库，再向用户位置发布完整关闭快照。`.rxncanvas` 内含结构化表及 `sqlar` 原始文件/图片；用户文档可在 OneDrive，本地工作库不在同步目录。只有完整发布成功才更新已保存基线。浏览器下载同格式文档，桌面自动保存默认关闭。
6. 打开后逐文件后台校验内嵌内容，发现损坏显示项目问题；外部查看器只接收经过 SHA-256 校验的只读副本。旧 ZIP 仅由独立转换工具读取，不在产品打开流程中兼容。

## 阅读路径

- 修改导入、保存或桌面接入时，先读[引擎与持久化](core-platform.md)，了解来源完整性、本地编辑会话和快照发布的边界。
- 修改编辑、侧栏、路径对照或报告交互时，先读[工作台与状态](web-workbench.md)，核对当前界面与状态归属。
- 检查发布能力或安排验证时，读[当前功能范围](../../docs/dev/release-scope-boundary.md)和[开发与验证指南](../../docs/dev/desktop-rebuild-verification.md)。
- 搭建解析环境时，读[Python 解析开发](../../docs/dev/python-parser.md)。
- 查阅 UI 选型与已知浏览器行为时，读[共享控件选型](../notes/001-workbench-ui-foundation.md)、[标签页焦点经验](../notes/002-radix-tabs-pointer-focus-visible.md)和[CSS 分层经验](../notes/003-unlayered-important-css-effective-values.md)。

文档只描述当前代码。新增需求由用户确认后另立方案，不能从已删除系统或旧验收记录推导待办。

真实 OneDrive 双机同步和 Windows 平台验收仍需独立进行，本机保存或 macOS 验收通过不能代替这些结果。
