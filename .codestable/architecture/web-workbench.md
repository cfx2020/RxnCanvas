---
doc_type: architecture
slug: web-workbench
status: current
last_reviewed: 2026-12-01
tags: [react, canvas, project, energy, report]
---

# 工作台与状态

## 界面组织

`web/src/app/App.tsx` 装配 React 工作台；`ProjectRail.tsx` 管理项目、画布和 source 文件列表，包含搜索、筛选、排序、gas/sol 分组和拖入画布。侧栏宽度、折叠状态和工具条位置由 `workbenchLayoutPreferences.ts`、`toolbarPlacement.ts` 管理。

`CanvasWorkspace.tsx` 显示节点、反应边、能垒和文字/图片标注。`WorkbenchToolbar.tsx:22` 提供能量源、表格、选择/平移/文字工具、图片插入、撤销重做、布局和适配视图。删除、系数、零点等动作通过上下文菜单和快捷键操作；`CommandPalette.tsx` 搜索已有动作。

`InspectorPanels.tsx` 根据选中对象显示节点、来源、边或能垒信息；节点摘要包含计算信息与相对能量表达式。`Open structure` 打开结构对话框，2D 编辑使用 Ketcher，3D 使用 3Dmol，支持默认模式振动、原子编号和距离/角度/二面角量测。手工结构保存 KET/Molfile/CDXML，预览由受控代码生成，不保存外部 SVG。

`web/src/main.tsx` 引入 `web/src/styles.css`，由 Tailwind CSS v4 映射工作台的 `--rxn-*` 主题变量。侧栏、工具栏、表单、标签、浮层和报告控件复用 `web/src/components/ui/` 内的 shadcn/ui 与 Radix 组件。画布几何、分子视图和报告绘图由各自的领域组件负责。开发样例入口为 `/design-system.html`。详见[设计规范](../../docs/dev/design-system.md)。

## 状态与持久化

| 类型 | 含义 | 定义 |
|---|---|---|
| ProjectWorkspaceSnapshot | 项目运行时快照，含共享 source、各画布及活动画布投影 | `web/src/app/projectWorkspace.ts` |
| CanvasTabState | 画布标签、当前投影与切换状态 | `web/src/app/projectCanvasState.ts:14` |
| RxnCanvasProjectCanvas | 节点、边、能垒、标注、viewport、selection | `web/src/domain/projectPackages.ts:150` |
| SourceFile | 结构化 parse、source 关联和磁盘/解析版本 | `web/src/domain/projectPackages.ts:115` |
| ImportLedger | files 与全部画布节点派生的候选/解析来源账本 | `web/src/domain/projectPackages.ts:312` |

活动画布切换先保存投影再恢复目标；项目序列化覆盖所有画布，不能只保存屏幕上当前节点。`projectCanvasState.ts`、`projectWorkspace.ts` 保留纯转换函数，App 负责接线。

启动恢复的 IPC payload 为一次性消费，`appRuntimeEffects.ts` 用稳定 effect 和最新 handler ref 承接，再恢复会话绑定。保存按项目排队，main process 的 generation 检查阻止已移除项目被迟到保存重新加入。`projectStorage.ts` 跟踪本地行基线，`useProjectSaving.ts` 单独跟踪成功发布基线。相关实现：`App.tsx`、`web/electron/main.cjs`、`project-documents.cjs`、`recent-projects.cjs`。

## 导入与刷新

`appImportActions.ts`、`importParseJobs.ts` 先登记 metadata-only placeholder，再限并发解析。两端使用 Python+cclib，并把完整原始字节及解析行暂存到会话数据库；登记成功后 UI 保留来源摘要与校验值。

`candidateReview.ts` 管理多候选选择，`importNodes.ts` 生成节点；桌面可调用无状态登记命令，renderer 也可将已解析候选映射为节点。该映射不解析原始文本。gas/sol 分组与能量合并位于 `fileDisplay.ts`、`importWorkspace.ts`。

sourceFileId/sourceCandidateId 保持节点来源；storedPath 指向数据库内的原文件条目。原始内容通过校验后物化成只读副本供外部查看，不在窗口聚焦或拖入画布时重新解析外部文件。结构/报告通过 `loadSourceDetails()` 补载坐标和振动；缺失或失败显式报错。

## 画布与能量

- 普通 wheel 按 `x -= deltaX`、`y -= deltaY` 平移；Ctrl/Meta wheel 以指针为锚点缩放。拖动和 wheel 先预览后提交。几何在 `canvasGeometry.ts:137`，订阅在 `appCanvasEffects.ts:12`。
- `useCanvasPreview.ts` 集中管理 DOM/SVG 预览、实时视口和节点几何缓存。节点拖动与尺寸调整共用连线、标签和能垒更新逻辑，不在逐帧预览中提交领域状态；最终位置、尺寸和历史记录仍由 App 与编辑动作提交。
- 切换项目或画布及卸载工作台时，App 取消待处理的指针帧、移除尺寸调整的全局监听并清理预览缓存。尺寸调整收到 `pointercancel` 时恢复起始尺寸和连线几何；取消势垒连线仅清除草稿，不写入图谱或历史。
- 选择、拖动、复制粘贴、撤销重做、键盘和上下文菜单分别由 `canvasEditState.ts`、`canvasClipboardState.ts`、`canvasEditHistory.ts`、`appCanvasKeyboardActions.ts` 等模块处理。
- `stepCompositionAuthoring.ts` 把连接锚点操作写为显式 `FlowEdge.stepRole`。`reactionGraphRoles.ts`、`energyDisplay.ts` 根据 path/addition/release/branch 和系数计算路径局部表达式，Inspector 显示计算项。
- `energyDisplay.ts:5` 的能量源是 gas/solution；工具条显示 ΔEgas/ΔGsol。输出单位在 Settings 设置，默认 kcal/mol，可选 Hartree、kJ/mol；原始能量值及其单位保留。
- `ReportPanels.tsx` 提供 Absolute/Relative 能量表；显示列统一来自 `energyTableColumnSpecs`，包含 Egas、Ggas、Ggas+1M、Esol、Gsol 及 basis count，缺失值按缺失处理。

## 报告与本机偏好

`web/src/domain/reportExports.ts` 生成 PNG/CDXML/XLSX，`chemdrawCdxmlComposer.ts` 负责 CDXML 组合及预检。`reportExportWorkflow.ts`、`appReportExport.ts` 编排浏览器下载与桌面保存；导出物写入用户选择的位置，不维护项目内导出清单。

`desktopPreferences.ts`、`web/electron/preferences-store.cjs` 管理外观、输出单位和外部应用路径。桌面偏好存 userData，浏览器可保存外观/单位到 localStorage。应用路径属于本机偏好，不进入项目包；`source-openers.cjs` 以应用和文件参数打开 source。

## 验证与约束

测试、构建、浏览器交互、性能和桌面打包检查见[验证指南](../../docs/dev/desktop-rebuild-verification.md)。普通 UI 修改必须检查桌面和窄屏；结构化项目包和格式解析测试不能替代真实安装包验收。

[项目数据约束](../compound/2026-09-04-decision-canonical-import-data-current.md)与[启动恢复约束](../compound/2026-06-19-learning-startup-restore-one-shot-ipc.md)描述当前实现需要保持的边界。

## 更新记录

- 2026-11-14：明确预览与状态提交边界，合并拖动和尺寸调整的几何更新，补充跨画布手势清理约束。
- 2026-10-02：按实际模块重写状态、解析、交互、能量与报告说明，删除过时入口和过时规划。
