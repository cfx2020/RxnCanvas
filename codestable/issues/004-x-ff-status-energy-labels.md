---
kind: issue
title: 配对提示灯与自由能相态显示修正
type: ff
status: closed
created: 2026-12-08
---

# 配对提示灯与自由能相态显示修正

来源列表与节点卡片共用 gas/sol 日志配对判定和缺失原因，提示灯统一为主题警告色 6px 圆点。清理节点灯的重复覆盖样式、无用途标记与重复测试断言，保留节点悬停放大入口。

Node 摘要分别显示 Energy (gas)、Free energy (gas) 和 Free energy (sol)。能量表与摘要的 Gsol 仅使用明确字段，气相自由能不会填入 Gsol，相对表基准节点也不会将缺失列补为零。移除已不再读取的表格参数与重复能量格式包装。改动位于 `fileDisplay.ts`、`ProjectRail.tsx`、`CanvasWorkspace.tsx`、`InspectorPanels.tsx`、`energyDisplay.ts` 及其样式和回归测试。

前端全量 594 项与生产构建通过。Ir 项目副本实机验证 Ggas 与 Absolute 表对应列一致、只有气相结果时 Gsol 保持缺失、两处提示灯的尺寸颜色一致及节点悬停入口正常。1440px 桌面、280px 侧栏与 390px 窄屏亮暗主题无能量文字重叠或页面横向溢出，未捕获页面异常或 console error。用户截图对应的原始日志未定位，本轮未独立核查该计算结果。证据位于 `/tmp/opencode/rxn-status-energy-20261208/`。

提交前的收敛验证使用独立目录中的暂存源码，60 个测试文件共 591 项通过，生产构建与体积预算通过。首次运行有一项图片粘贴用例超时，App 套件 108 项和完整套件复跑均通过，该用例及粘贴实现未改动。清理后的桌面和窄屏开发预览复核通过。证据位于 `/tmp/opencode/rxn-status-energy-scopecommit-20261208/`。

当前事实已同步 `codestable/spec/web-workbench.md`。改动仅在源码与开发预览中，本机安装的 0.2.1 尚未包含本轮修复。
