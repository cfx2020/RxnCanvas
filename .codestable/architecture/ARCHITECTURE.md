---
doc_type: architecture
slug: architecture
status: current
last_reviewed: 2026-11-26
tags: [desktop, electron, react, python, architecture]
---

# RxnCanvas 当前架构

RxnCanvas 是本地优先的计算化学反应图谱编辑器。当前应用由 React/TypeScript/Vite 工作台、Electron 桌面壳和 Python+cclib 解析引擎组成。macOS 与 Windows 共用 renderer；浏览器开发预览通过 Vite 的同源本地接口调用同一 Python 引擎。

## 模块与职责

| 模块 | 当前职责 | 代码入口 |
|---|---|---|
| 工作台 | 项目/文件列表、多画布、节点与反应连线、表格、Inspector、设置、命令面板 | `web/src/app/App.tsx` |
| 结构化数据 | 项目包、节点、边、能垒、标注、来源账本、解析类型 | `web/src/domain/projectPackages.ts:44`、`web/src/domain/sourceParseTypes.ts` |
| 图谱与能量 | 显式步骤语义、系数、零点、相对能量、布局和编辑历史 | `web/src/app/energyDisplay.ts`、`web/src/app/stepCompositionAuthoring.ts`、`web/src/app/canvasGeometry.ts` |
| 解析引擎 | 完整文件解析、候选登记、项目校验及 JSON 命令 | `rxncanvas/engine.py:382`、`rxncanvas/engine_ipc.py:36` |
| 桌面壳 | 窗口、文件对话框、文档会话、进程池和本机偏好 | `web/electron/main.cjs`、`web/electron/project-documents.cjs`、`web/electron/engine-bridge.cjs` |
| 项目存储 | 领域行映射、SQLite worker、本地工作库、完整快照发布与外部冲突检测 | `web/shared/project-rows.mjs`、`web/electron/project-database.cjs`、`web/electron/project-publication.cjs` |
| 浏览器解析接入 | 上传完整 File bytes、限流、临时文件清理、引擎状态 | `web/scripts/browser-engine.cjs`、`web/src/app/browserEngine.ts` |
| 结构显示与编辑 | 受控 2D depiction、Ketcher 编辑、3Dmol 查看/振动/量测 | `web/src/app/Molecule2DDepiction.tsx`、`web/src/app/KetcherEditorHost.tsx`、`web/src/app/Molecule3DmolViewer.tsx` |
| 报告 | PNG、CDXML、XLSX 生成及保存 | `web/src/domain/reportExports.ts`、`web/src/app/reportExportWorkflow.ts` |

## 数据流

1. 导入完整原文件交给 Python 解析，再将原始字节压缩暂存到本地来源库；提交来源行时绑定 source id 和 SHA-256。浏览器通过同源 loopback 上传，桌面通过 IPC；后续读取来自会话中冻结的来源版本。
2. 打开先读取全部画布图谱与来源摘要。当前画布读取坐标，结构对话框和导出按需读取振动详情，图片按需读取。Gaussian/ORCA 标准字段由 cclib 提供，解析失败显式返回错误，不以 preview 文本代替完整输入。
3. 项目共享 `files`；各画布独立保存节点、边、能垒、文字/图片标注、视口和选择。`ProjectWorkspaceSnapshot` 负责运行时投影，`buildProjectPackage()` 写出 schemaVersion 2。
4. 相对能量在 renderer 的纯函数中计算，消费节点能量、系数、显式 edge stepRole 和零点。报告生成复用这些结果。
5. 界面编辑保留在内存；保存先更新本地 SQLite 工作库，再向用户位置发布完整关闭快照。`.rxncanvas` 内含结构化表及 `sqlar` 原始文件/图片；用户文档可在 OneDrive，本地工作库不在同步目录。只有完整发布成功才更新已保存基线。浏览器下载同格式文档，桌面自动保存默认关闭。
6. 打开后逐文件后台校验内嵌内容，发现损坏显示项目问题；外部查看器只接收经过 SHA-256 校验的只读副本。旧 ZIP 仅由独立转换工具读取，不在产品打开流程中兼容。

## 文档入口

- [引擎与持久化](core-platform.md)
- [工作台与状态](web-workbench.md)
- [当前功能范围](../../docs/dev/release-scope-boundary.md)
- [验证与发布证据](../../docs/dev/desktop-rebuild-verification.md)
- [Python 解析开发](../../docs/dev/python-parser.md)
- [数据来源约束](../compound/2026-09-04-decision-canonical-import-data-current.md)

文档只描述当前代码。新增需求由用户确认后另立方案，不能从已删除系统或旧验收记录推导待办。

## 更新记录

- 2026-11-26：SQLite 单文件、本地工作库、完整快照发布与按需详情接入；真实 OneDrive 双机同步和 Windows 验收仍需独立进行。
- 2026-10-02：按当前代码重建模块地图，移除已失效的重构规划和旧系统恢复清单。
