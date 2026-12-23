---
kind: issue
title: 恢复 macOS 节点标题框的 Command 编辑快捷键
type: ff
status: closed
created: 2026-12-19
---

# 恢复 macOS 节点标题框的 Command 编辑快捷键

0.2.3 的节点标题框能获得焦点。双击选中 `copy` 后，输入字母能替换选区，但 ⌘X 留下原文，⌘A 也只保留原选区。Electron 自定义应用菜单缺少原生编辑命令。

0.2.4 在 `web/electron/main.cjs` 的 Edit 菜单注册 Cut、Copy、Paste 和 Select All。打包启动检查核对四个角色，`main-runtime-smoke.test.cjs` 覆盖缺少 Paste 时检查失败的情况。

在 macOS 安装版的隔离项目中，双击 `TS1-cut-copy-paste` 中的 `copy`，⌘X 得到 `TS1-cut--paste`，⌘V 恢复原名。⌘A 后剪切能清空整行，再粘贴恢复。复制选词后移到末尾粘贴得到 `TS1-cut-copy-pastecopy`。Escape 取消改名。Web 599 项、脚本 31 项、Electron 100 项和 Python 64 项通过，macOS arm64 构建、本机签名校验、首次启动与恢复启动通过。

画布另有一处焦点限制。0.2.3 和 0.2.4 从工具栏直接点节点时，焦点可能留在工具按钮上，⌘C、⌘V 无法复制节点。先点击画布空白处再选节点，0.2.4 的全选、复制、剪切、粘贴与撤销均可操作节点。
