---
kind: issue
title: 导入冻结快照与路径结构联动开关
type: ff
status: closed
created: 2026-12-08
---

# 导入冻结快照与路径结构联动开关

桌面解析与来源暂存共用解析前冻结的原始快照，捕获时核对实际内容，导入结束清理临时文件。路径对照默认联动，关闭后各窗口独立选当前画布的路径状态节点，恢复联动围绕活动卡片。

- 导入改动在 `web/electron/main.cjs`、`source-snapshot.cjs` 及 `main-source-import.test.cjs`，覆盖捕获变动、解析后原文件变化、取消、关闭及清理。
- 路径对照改动在 `PathComparison.tsx`、`ComparePanel.tsx`、`comparison.css` 及相应测试，选择与联动状态由当前会话的按画布 `presentation` 保留。
- 已复现相同字节仅元数据变化导致原完整性检查误判，实际 `TS1-R.log` 的触发原因仍未复现。真实 Python 与 SQLite 冒烟验证确认解析和内嵌来源使用同一捕获版本。
- Electron 100 项、前端全量 588 项、脚本 31 项与生产构建通过。首次并发前端测试有一个视图切换用例超过默认 5 秒，未修改实现或超时配置，孤立 108 项与串行全量复跑均通过。证据位于 `/tmp/opencode/rxn-import-link-20261208/{import,ui,parent}/`。
- Ni-fxc/ArBr 实机已验证跨路径独立选择、能量图/路径菜单/节点条/箭头仅更新活动卡片、2↔3 窗口与画布切换保留选择、重新联动、振动播放及 2D 保存/恢复。实际拖至 280px 后短名、能量、频率与播放保持同排，390px 亮暗主题无横向溢出，选择菜单可滚动，调试期间未捕获页面异常或 console error。当前改动尚未打入本机安装的 0.2.1。
- 当前事实已更新 `codestable/spec/index.md`、`core-platform.md`、`web-workbench.md`。
