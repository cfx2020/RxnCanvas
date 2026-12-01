---
doc_type: decision
category: tech-stack
date: 2026-12-01
slug: workbench-ui-foundation
status: active
area: web-workbench
tags: [tailwindcss, shadcn-ui, radix, design-system]
---

# 工作台采用 Tailwind CSS v4 与项目自有的 shadcn/ui 组件

## 背景与理由

同一种操作在不同页面使用了不同样式，路径对照的结构工具栏与画布预览就是一个例子。项目尚未发布，后续功能也在演进。现在统一主题和控件入口，后续页面就能直接继承同一套尺寸、交互状态和键盘行为。

## 决定

工作台使用 Tailwind CSS v4。`web/src/styles.css` 将语义工具类映射到 `web/src/app/tokens.css` 中的主题变量。项目维护 `web/src/components/ui/` 中的 shadcn/ui 源码，菜单、浮层、标签页等交互基于 Radix。

## 对后续开发的影响

新增或改造界面时，先检查共享目录和已有业务入口。已有控件直接复用，共有的状态或外观差异通过组件变体表达；有实际用途的新通用控件再纳入共享目录。画布几何、分子绘制和能量图继续由各自的领域渲染器负责，其外围工具栏、菜单和表单使用共享控件。

具体组件、主题和开发预览入口见[工作台设计规范](../../docs/dev/design-system.md)。
