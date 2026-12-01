---
doc_type: learning
track: pitfall
date: 2026-12-01
slug: radix-tabs-pointer-focus-visible
component: web/src/components/ui/tabs.tsx
severity: low
tags: [radix, tabs, focus-visible, chromium, electron, accessibility]
---

# 鼠标点击 Radix 标签页会出现键盘焦点环

## 问题

画布标签栏换成 Radix Tabs（`@radix-ui/react-tabs` 1.2.1）后，用鼠标点击标签，标签上会出现 2px 青绿色焦点环。原版标签栏是普通按钮，点击后没有焦点环。

## 症状

- 在 Chromium 里点击一个标签，`document.activeElement.matches(':focus-visible')` 返回 `true`，`.ui-control:focus-visible`（`web/src/styles.css`）的 outline 生效。
- 同一操作在原版工作树返回 `false`。
- Electron 桌面端同样基于 Chromium，也会出现。
- jsdom 不实现 `:focus-visible`，vitest 测不出来。

## 没用的做法

- 只读样式表、凭经验判断“鼠标点击不会匹配 `:focus-visible`”。本次有一个子代理就是这样下了“无需修复”的结论，但浏览器实测结果相反。
- 依赖单元测试。jsdom 环境下这条行为不存在。

## 解法

Radix 的 `TabsTrigger` 在 `onMouseDown` 里调用 `event.currentTarget.focus()`。这是一次脚本聚焦，Chromium 把它判定为 `:focus-visible`。

`web/src/components/ui/tabs.tsx` 为 `TabsTrigger` 记录聚焦的来源：

- `onPointerDown` 设置 `data-pointer-focus`；
- `onKeyDown` 和 `onBlur` 删除该属性；
- 类名加 `data-pointer-focus:focus-visible:outline-none`。

调用方传入的同名事件处理函数照常执行。

## 为什么有效

只有鼠标按下的那一次聚焦带这个标记，所以只隐藏这一次的焦点环。按方向键切换时，Radix 把焦点移到另一个标签，那个标签没有标记，焦点环照常显示。元素失焦时标记被清掉，之后从 Tab / Shift+Tab 回到标签栏时也有焦点环。

在 1440×900 的 Chromium 里实测：

| 操作 | 焦点环 |
| --- | --- |
| 点击标签 | 无 |
| 按 ArrowLeft | 有 |
| Tab 后 Shift+Tab 回到标签 | 有 |
| 再次点击标签 | 无 |

## 预防

- 引入会在 mousedown 时主动 `focus()` 的 Radix 组件后，在真实浏览器里点击一次，检查 `document.activeElement.matches(':focus-visible')`。原版和改版用同一操作对照。
- 焦点相关的验收至少分别检查鼠标点击、方向键和 Tab 三种路径，结果以浏览器探针为准，单元测试不能代替。
