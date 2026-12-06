---
doc_type: note
slug: workbench-design-system
status: historical
created: 2026-12-01
last_reviewed: 2026-12-01
tags: [workbench, design-system, react]
---

# 工作台设计系统实施记录

本文记录 2026-12-01 已完成的实施与当次验收。当前工作台能力见[工作台规格](../spec/web-workbench.md)。

欢迎页与侧栏各自实现新建项目，动作名称、顺序和键盘焦点不一致。2026-11-30 的视觉审查也记录了次要文字对比度、局部字重、保存提示配色及工作台背景装饰的问题。

## 组件与契约

- `web/src/app/tokens.css` 定义两种主题的颜色、字重、间距、控件尺寸和动效。Tailwind v4 的语义工具类从同一组变量取值。浮层与工作台使用相同主题。
- `web/src/components/ui/` 提供 shadcn/ui 的本地组件和 Radix 交互实现。调用者选择动作语义和密度，传递标准 React 元素属性与 ref。菜单、标签页和对话框提供键盘操作及焦点管理。
- 项目新建表单接收 `onCreate(label)`，提交中阻止重复操作，创建失败保留输入，`onCancel()` 关闭。侧栏与欢迎页使用同一字段、操作和按钮顺序。
- 工作台负责窗口、侧栏与 Inspector 的位置、宽度和拖动。分子元素颜色、振动、连线、能垒、路径和导出图像继续由领域渲染代码控制。

## 实施与验收

- [x] `foundation` 已将工作台主题接入 Tailwind。欢迎页和侧栏共用新建表单，保存提示使用共享对话框。
- [x] `workbench` 已迁移侧栏、工具栏、设置、表格、Inspector、命令与弹窗，并清理被替代的局部样式。
- [x] `verification` 已提供[复用规范](../../docs/dev/design-system.md)及 `/design-system.html` 交互样例。用真实项目副本在浅深主题、1440px、1181px、1180px 和 390px 窗口验证工作台，并导出 PNG、XLSX 和 CDXML。

2026-12-01，Web 与 Electron 回归、生产构建及体积预算均通过。macOS arm64 包在隔离配置目录首次启动并恢复两份项目，两次均加载内置 Python 引擎。
