---
doc_type: learning
track: pitfall
date: 2026-12-01
slug: unlayered-important-css-effective-values
component: web/src/app/workbench.css, web/src/styles.css
severity: medium
tags: [css, cascade-layers, tailwindcss, important, design-system, migration]
---

# 原版样式实际生效的值与 token 和文档不一致

## 问题

原版工作台的 `web/src/app/workbench.css` 不在任何 cascade layer 中。文件约 11967 行，含 3123 个 `!important`，还有 58 段按日期追加的覆盖块。界面最终显示的值来自最后一条强规则，与 `tokens.css` 和 `docs/dev/design-system.md` 记录的值经常不同。

上一轮迁移到 Tailwind CSS v4 时，以 token 和文档为准，没有核对实际渲染，界面偏离了原产品。

## 症状

- 原版文档写“标签 700 / 数值 750”，浏览器里检查器标签和数值都按 850 渲染。
- 浮动工具栏的圆角实际是 22px，按钮是 36×34、圆角 14px，按下态带内描边和投影。这些都来自 `workbench.css` 的覆盖块（原版 4192–4252、11815–11845 行），token 里没有对应值。
- 迁移进分层体系（`@layer theme, base, workbench, components, utilities`）后，规则之间的胜负关系变了：
  - **工具类压过了旧局部样式。** 共享 Input 的工具类压过了 `.canvas-tab-input`，重命名输入框盖住了关闭按钮。欢迎页的 `border-transparent` 让两个操作之间的分隔线消失。
  - **不分层的样式压过了组件。** 不分层的 `catalog.css` 压过了共享组件的样式。
  - **旧 `!important` 压过了工具类。** 迁移后 `workbench.css` 被导入为 `layer(workbench)`，但仍有 1134 个 `!important`。低层的 `!important` 会赢过高层的普通工具类，给组件加的工具类可能不生效。
- 原版自身也有优先级事故：状态徽章本应显示青绿色，被别的规则盖掉了。

## 没用的做法

- 只读 `tokens.css` 和设计文档就下结论“原版是 X”。
- 只按选择器搜索样式规则。同一选择器在文件里可能有十几处覆盖，看不出哪一条最终生效。
- 用新分支自己写的规范来证明新分支的视觉选择，这是循环论证。

## 解法

1. **以浏览器实测值为准。** 两个工作树各起一个开发服务，打开同一个 `.rxncanvas` 文件、同一画布，缩放和选中节点保持一致。用 `getComputedStyle` 读工具栏、缩放、项目栏和检查器的颜色、字号、字重、圆角、间距、阴影。
2. **用实测值作为 token。** 把实测值写进 `tokens.css` 和 `@theme inline`。跨界面复用的差异写成共享组件的变体，比如 Button 的 `tool` / `soft`、`SectionLabel`、Sidebar 系列组件。
3. **同一次改动里删掉旧规则。** 替换哪个控件，就删掉它在 `workbench.css` 中的旧选择器，包括深色模式的副本。这次检查器的旧规则已全部删除。
4. **新样式文件必须声明层。** `catalog.css` 改为包在 `@layer components` 里。组件实例的局部差异优先用 TSX 里的工具类表达，不写局部 CSS 类。
5. **发现原版本身的事故时，按设计意图修复，并在结论里写明。** 例如状态徽章恢复显示青绿色，不要照搬原版的错误渲染。

## 为什么有效

实测值就是用户看到的界面，绕开了文档和 token 的失真。旧规则和新组件不同时存在，就不会因为层顺序或 `!important` 互相覆盖。所有样式都进了明确的层，胜负关系可以从层顺序直接推出来。

## 预防

- 做视觉回退或迁移前，先截两个工作树在相同数据、相同视口下的对照图，并记录关键元素的计算样式。
- 给组件加的工具类不生效时，先在 `workbench.css` 里搜同一元素或同一类名上的 `!important`。
- 修改设计文档里的数值时，写的是浏览器实测值，并注明来源文件和行号。
