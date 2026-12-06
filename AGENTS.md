# AGENTS.md

本文件是 AI 协作的项目级硬约束入口。所有 CodeStable 子工作流和代码修改默认遵守本文件。

## 项目定位

- RxnCanvas 是面向计算化学结果的反应路径登记、图谱组装与可视化报告生成应用。
- 核心产品形态是计算化学领域的图谱编辑器，不是量化计算任务调度器。
- 原始计算输出由外部程序生成；本项目负责导入、解析、登记、编辑、计算路径能量、可视化和导出。

## 架构约束

- 当前项目尚未发布正式版，不需要考虑旧版本、旧 UI、旧数据或旧设计的兼容性；以用户最新表述为准，必要时可以直接做破坏性更改、删除旧实现或重构既有方案。
- 优先保持领域核心、平台壳层、UI、导入解析、导出报告之间解耦。
- 领域核心不得依赖具体 UI 框架、桌面运行时或部署平台。
- Web、macOS app、Windows exe、Linux CLI 等端侧能力应通过薄壳层适配共享核心能力。
- 解析器按格式划分职责，避免把 Gaussian、ORCA、XYZ/extxyz 等格式逻辑混在同一个大函数里。
- 图谱编辑状态、化学对象登记、能量计算和报告导出应使用明确的数据结构与接口契约，方便 agent 和测试直接操作。
- 当前技术栈为 React + TypeScript + Vite + npm、Electron 桌面壳与 Python/cclib 引擎；保持 UI、壳层和解析边界清晰。

## 代码规范

- 新增代码应优先选择小而清晰的模块边界，每个模块只承担一种主要职责。
- 共享数据结构需要有稳定命名和清晰字段含义，避免用松散字典在模块间传递关键领域数据。
- 计算化学数值处理必须显式记录单位、能量基准和校正项来源。
- 解析器和能量计算逻辑应可用无 UI 的单元测试验证。
- 涉及文件格式读写时，优先使用结构化解析/生成方式，不用脆弱的字符串拼接模拟格式。

## CodeStable 使用规则

- 使用 CS Lite，按任务采用讨论、快改、规格维护或受管理实现等相应姿态。
- `codestable/spec/` 保存当前已落地事实，`codestable/epics/` 保存有边界的大变化，`codestable/issues/` 保存独立事项与快改记录，`codestable/notes/` 保存可复用经验，`codestable/tools/` 保存稳定工具。愿景与讨论按实际需要进入 `vision/` 和 `talks/`。
- 当前功能和测试入口先查 `codestable/spec/index.md` 与 `docs/dev/desktop-rebuild-verification.md`，再核对代码。Epic 内的事项进入该 Epic 的 `issues/`；完成、关闭与 Git 提交分别遵守用户授权。
- `.codestable/` 保留旧流程历史，仅供证据检索；当前事实与后续工作记录以 `codestable/` 为准。历史文档的状态和规划不能推导为当前待办。
- 文档只能将代码已有能力写为现状；发现可复用的选型、踩坑或调查结论时，更新相应 Note。

## 禁止事项

- 不要把外部量化计算软件的任务调度当作 RxnCanvas 初始范围来实现。
- 不要在没有用户确认的情况下删除、移动或重写已有文档和规格文件。
- 不要为了演示 UI 而把领域数据模型写死在组件内部。
- 不要在未明确范围时一次性实现完整大系统；先明确变化边界，再按需要拆成 Epic 和 Issue 推进。
- 不要未经用户明确要求提交 git commit、创建分支或推送远端。

## UI 验证要求

- 工作台以 Tailwind CSS v4 和项目自有的 shadcn/ui 组件（基于 Radix）为基础。新增或改造界面时，先查 `web/src/components/ui/`、相同业务入口和 `docs/dev/design-system.md`，复用已有控件。遇到实际缺少的通用控件，在共享目录补齐后供各入口使用。共用动作使用同一组件、名称、操作顺序和键盘行为。
- 颜色、字重、间距和控件高度来自 `web/src/app/tokens.css`。跨界面的样式差异用共享组件变体表达。替换旧控件时同步清理其局部样式。在 `/design-system.html` 可操作开发样例。
- 新样式文件必须声明 cascade layer，可用 `@layer components { ... }` 或在导入处指定层。现有层顺序为 `theme, base, workbench, components, utilities`。
- 节点、端口、反应连线、分子元素色、能量图和导出制图使用领域渲染规则；外围操作、表单和浮层复用工作台组件。

- 涉及前端视觉、画布交互、图谱编辑或报告预览的改动，必须在浏览器或目标端里验证。
- 画布、表格、曲线和导出预览必须检查桌面与窄屏布局，避免文字和控件重叠。
- 图谱编辑器类界面优先服务高频编辑和信息扫描，不做营销式落地页布局。
- Web 工作台开发预览必须从 `web/` 目录运行 `npm run dev`，再打开 `http://127.0.0.1:5173/`；不要直接用 `file://.../web/index.html` 预览 Vite/React 源码入口。

## 常用验证命令

- 运行当前 Python 单元测试：`python3 -m unittest discover`
- 运行 Web 工作台开发服务：`cd web && npm run dev`
- 运行 Web 前端测试：`cd web && npm run test`
- 运行 Web 前端构建：`cd web && npm run build`
- 运行 Electron 回归测试：`cd web && node --test electron/*.test.cjs`（不包含在 `npm run test` 中）
- 校验 Markdown frontmatter：`python3 codestable/tools/validate-yaml.py --file <path.md>`
- 校验纯 YAML：`python3 codestable/tools/validate-yaml.py --file <path.yaml> --yaml-only`

## 当前实现与文档入口

- 工作台：React + TypeScript + Vite + npm；macOS/Windows：Electron；解析：Python+cclib。浏览器开发服务与桌面端使用同一 Python 引擎。
- 项目主格式：`.rxncanvas` 单文件 SQLite 文档，结构化表保存图谱与解析数据，`sqlar` 内嵌完整原始文件及图片。编辑库位于非同步的本地应用目录；保存向用户位置（可为 OneDrive）发布完整关闭快照，浏览器下载同格式文档。产品不打开旧 ZIP；独立转换工具保留原文件并生成新文档。
- 导出：renderer 生成 PNG/CDXML/XLSX，CDXML 包含 Ketcher 结构片段和项目组合逻辑。
- 支持格式与可信边界：`docs/user/supported-import-formats.md`。
- 架构：`codestable/spec/index.md`；发布验证：`docs/dev/desktop-rebuild-verification.md`。
