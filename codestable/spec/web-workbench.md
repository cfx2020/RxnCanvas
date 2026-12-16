---
doc_type: spec
slug: web-workbench
status: current
last_reviewed: 2026-12-08
tags: [react, canvas, project, energy, report]
---

# 工作台与状态

## 界面组织

工作台按项目侧栏、中央工作区和功能侧栏组织，桌面状态如下。图示表达当前区域关系，默认宽度可由用户拖动修改。

```text
┌─ 项目侧栏 ──────┐ ┌─ 画布标签 ──────────────────┐ ┌─ 功能页签 ─────────┐
│ RxnCanvas       │ │                            │ │ 画布              │
│ 项目与画布列表  │ │ 画布 / 表格 / 路径对照      │ │ Node Structure    │
│                 │ │                            │ │ Source            │
│ 来源文件列表    │ │ 共用浮动工具条             │ │                   │
│                 │ │                            │ │ 路径对照          │
│ Settings        │ │ 编辑区与缩放控件           │ │ Structure Node    │
└─────────────────┘ └────────────────────────────┘ │ Router            │
                                                   └───────────────────┘
```

左栏包含项目、画布和来源文件列表，支持文件搜索、筛选、排序、gas/sol 分组和拖入画布。点击当前项目可展开或收起画布列表，切换项目及列表出入场使用过渡，减少动态效果的系统偏好会关闭相应动效。项目与画布的右键菜单、更多菜单和标签页删除入口使用共享确认对话框。最后一个画布的删除入口禁用。

左右栏独立折叠或拖动宽度，默认左栏 204px、右栏 304px，已保存的用户宽度优先。画布与路径对照共享右栏宽度。两侧调整分隔条位于面板与中央工作区之间的间隙中，窄屏侧栏转为抽屉。

画布与路径对照共用可停靠、可拖动的浮动工具条，切换视图保留位置。能量源为原生下拉，显示 ΔEgas 与 ΔGsol，gas/sol 使用下标。选择、平移、文字、插图及撤销重做作用于当前视图。路径对照隐藏自动布局，增加路径选择。工作区最大化收起侧栏，再次点击恢复原先打开的面板。右下缩放控件提供复位，画布 100% 缩放时隐藏 minimap。

画布右栏分为 Node、Structure 和 Source，路径对照右栏分为 Structure、Node 和 Router，同名功能复用图标与选中反馈。Node 显示节点摘要、计算信息与相对能量表达式。画布的 Structure 上方显示 2D，下方显示 3D。路径对照的 Structure 可切换 2D/3D，默认联动显示相邻结构。关闭结构联动后，各窗口可独立选择当前画布的路径状态节点，包含其他路径与独立节点。能量图、Route/Router 路径选择和箭头导航只更新当前活动卡片。恢复联动时围绕当前卡片重建相邻结构。Router 管理路径选择，Source 提供来源摘要、候选登记和外部打开。

结构对话框提供 Ketcher 2D 编辑与 3Dmol 查看，支持振动、原子编号和距离/角度/二面角量测。手工结构保存 KET/Molfile/CDXML，预览由受控代码生成。

`web/src/main.tsx` 引入 `web/src/styles.css`，由 Tailwind CSS v4 映射工作台的 `--rxn-*` 主题变量。侧栏、工具栏、表单、标签、浮层和报告控件复用 `web/src/components/ui/` 内的 shadcn/ui 与 Radix 组件。画布几何、分子视图和报告绘图由各自的领域组件负责。开发样例入口为 `/design-system.html`。详见[设计规范](../../docs/dev/design-system.md)。

## 状态与持久化

| 类型 | 含义 | 定义 |
|---|---|---|
| ProjectWorkspaceSnapshot | 项目运行时快照，含共享 source、各画布及活动画布投影 | `web/src/app/projectWorkspace.ts` |
| CanvasTabState | 画布标签、当前投影与切换状态 | `web/src/app/projectCanvasState.ts` |
| RxnCanvasProjectCanvas | 节点、边、能垒、画布与路径对照各自的标注、viewport、selection | `web/src/domain/projectPackages.ts` |
| SourceFile | 结构化 parse、source 关联和磁盘/解析版本 | `web/src/domain/projectPackages.ts` |
| ImportLedger | files 与全部画布节点派生的候选/解析来源账本 | `web/src/domain/projectPackages.ts` |

活动画布切换先保存投影再恢复目标；项目序列化覆盖所有画布，不能只保存屏幕上当前节点。`projectCanvasState.ts`、`projectWorkspace.ts` 保留纯转换函数，App 负责接线。

路径对照的文字与图片标注有独立的撤销重做历史。异步插图在读文件前捕获项目、画布、图层和生命周期，完成后写回原目标，已关闭或已删除的目标不会被重新创建。

路径对照的结构联动、各窗口选择、活动卡片、窗口数和 2D/3D 模式保留在当前会话按项目与画布归属的 `presentation` 中，切换视图或画布后可恢复。结构对照最大化时横向排列两列或三列，每列上方显示 2D，下方显示同一结构的 3D。

启动恢复的 IPC payload 为一次性消费，`appRuntimeEffects.ts` 用稳定 effect 和最新 handler ref 承接，再恢复会话绑定。保存按项目排队，main process 的 generation 检查阻止已移除项目被迟到保存重新加入。`projectStorage.ts` 跟踪本地行基线，`useProjectSaving.ts` 单独跟踪成功发布基线。相关实现：`App.tsx`、`web/electron/main.cjs`、`project-documents.cjs`、`recent-projects.cjs`。

## 导入与刷新

`appImportActions.ts`、`importParseJobs.ts` 先登记 metadata-only placeholder，再限并发解析。两端使用 Python+cclib，并把完整原始字节及解析行暂存到会话数据库。桌面在解析前冻结快照，解析与原始字节暂存使用同一版本。登记成功后 UI 保留来源摘要与校验值。

`candidateReview.ts` 管理多候选选择，`importNodes.ts` 生成节点；桌面可调用无状态登记命令，renderer 也可将已解析候选映射为节点。该映射不解析原始文本。gas/sol 分组与能量合并位于 `fileDisplay.ts`、`importWorkspace.ts`。

来源列表与节点卡片共用 gas/sol 日志配对分组、可用解析结果与版本校验判定。缺少对应日志、尚未解析或解析版本过期时，配对提示使用相同的主题警告色圆点，悬停说明具体原因。来源列表优先显示解析中或解析错误，Node 中的终止状态徽标单独表示计算是否正常结束。

sourceFileId/sourceCandidateId 保持节点来源；storedPath 指向数据库内的原文件条目。原始内容通过校验后物化成只读副本供外部查看，不在窗口聚焦或拖入画布时重新解析外部文件。结构/报告通过 `loadSourceDetails()` 补载坐标和振动；缺失或失败显式报错。

## 画布与能量

- 普通 wheel 按 `x -= deltaX`、`y -= deltaY` 平移；Ctrl/Meta wheel 以指针为锚点缩放。拖动和 wheel 先预览后提交。几何在 `canvasGeometry.ts`，订阅在 `appCanvasEffects.ts`。
- `useCanvasPreview.ts` 集中管理 DOM/SVG 预览、实时视口和节点几何缓存。节点拖动与尺寸调整共用连线、标签和能垒更新逻辑，不在逐帧预览中提交领域状态；最终位置、尺寸和历史记录仍由 App 与编辑动作提交。
- 切换项目或画布及卸载工作台时，App 取消待处理的指针帧、移除尺寸调整的全局监听并清理预览缓存。尺寸调整收到 `pointercancel` 时恢复起始尺寸和连线几何；取消势垒连线仅清除草稿，不写入图谱或历史。
- 选择、拖动、复制粘贴、撤销重做、键盘和上下文菜单分别由 `canvasEditState.ts`、`canvasClipboardState.ts`、`canvasEditHistory.ts`、`appCanvasKeyboardActions.ts` 等模块处理。
- `stepCompositionAuthoring.ts` 把连接锚点操作写为显式 `FlowEdge.stepRole`。`reactionGraphRoles.ts`、`energyDisplay.ts` 根据 path/addition/release/branch 和系数计算路径局部表达式，Inspector 显示计算项。
- 普通路径连线形成的每个连通分量可独立设置一个零点。设置新零点只替换同一路径原有的节点标记，其他独立路径保留各自零点。加入与释放物种可以由路径共享，但不把独立路径合并成一个零点范围，participant 节点不能设为零点。
- `energyDisplay.ts` 的能量源是 gas/solution；工具条显示 ΔEgas/ΔGsol。输出单位在 Settings 设置，默认 kcal/mol，可选 Hartree、kJ/mol；原始能量值及其单位保留。
- Node 摘要分别显示气相电子能 Egas、气相自由能 Ggas 与溶液自由能 Gsol。Ggas/Gsol 仅使用对应的明确字段，单位为 Hartree，缺失时显示 pending。
- `ReportPanels.tsx` 提供 Absolute/Relative 能量表；显示列统一来自 `energyTableColumnSpecs`，包含 Egas、Ggas、Ggas+1M、Esol、Gsol 及 basis count，缺失值按缺失处理。
- 能量表的 Gsol 仅取明确的溶液自由能，只有气相结果时保持缺失。相对表中的基准零值也仅适用于该节点已有的能量列。
- 画布能垒标注与路径对照结构卡的默认能垒徽标仅显示数值，单位由能量设置确定，自定义标注保留用户文本。

节点、空白、选择、连线、能垒和标注的画布右键菜单复用工作台菜单控件。删除项目移除当前工作区的项目及来源登记，保存的 `.rxncanvas` 文档和原始计算文件保留。删除画布移除该画布及图谱布局，项目共享来源继续可用。

## 报告与本机偏好

`web/src/domain/reportExports.ts` 生成 PNG/CDXML/XLSX，`chemdrawCdxmlComposer.ts` 负责 CDXML 组合及预检。`reportExportWorkflow.ts`、`appReportExport.ts` 编排浏览器下载与桌面保存；导出物写入用户选择的位置，不维护项目内导出清单。

`desktopPreferences.ts`、`web/electron/preferences-store.cjs` 管理外观、输出单位和外部应用路径。桌面偏好存 userData，浏览器可保存外观/单位到 localStorage。应用路径属于本机偏好，不进入项目包；`source-openers.cjs` 以应用和文件参数打开 source。

## 验证与约束

测试、构建、浏览器交互、性能和桌面打包检查见[验证指南](../../docs/dev/desktop-rebuild-verification.md)。普通 UI 修改必须检查桌面和窄屏；结构化项目包和格式解析测试不能替代真实安装包验收。

原始来源、结构化结果和保存发布的边界见[引擎与持久化](core-platform.md)。共享控件的选型依据见[工作台 UI Note](../notes/001-workbench-ui-foundation.md)。

## 界面代码落点

- 三栏布局与偏好接线位于 `web/src/app/App.tsx`，侧栏位于 `ProjectRail.tsx`、`InspectorPanels.tsx`。
- 共用工具条位于 `WorkbenchToolbar.tsx`，位置计算位于 `toolbarPlacement.ts`。
- 项目与画布确认动作位于 `ProjectRail.tsx`、`CanvasTabBar.tsx`，画布菜单位于 `CanvasContextMenu.tsx`，确认框复用 `web/src/components/ui/dialog.tsx`。
- 路径连通分量和零点标记位于 `web/src/domain/reactionGraphRoles.ts`，各路径能量计算位于 `energyDisplay.ts`。
