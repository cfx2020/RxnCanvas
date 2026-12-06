---
kind: issue
title: 准备 0.2.1 并恢复发布日志展示
type: ff
status: closed
created: 2026-12-06
---

# 准备 0.2.1 并恢复发布日志展示

版本统一为 0.2.1，补齐 Changelog，提交前删除专用解析器移除后失去调用的三个辅助函数。

- 改动涉及 `rxncanvas/engine.py`、`rxncanvas/version.py`、Web package/lock 和 `CHANGELOG.md`。
- 核对 0.2.0 的 workflow 日志与发布后编辑记录，自动生成正常，完整提交列表由随后手工编辑放进折叠区。已仅移除该折叠包装，回读确认 43 条提交全部展开。
- 现有 `desktop-release.yml` 继续通过 `generate-release-notes.cjs` 自动写入完整提交和比较链接。
- 验证通过 Python 64 项、发布日志生成器 4 项、Electron 引擎 smoke 与发布配置 smoke。导入和 CS Lite 迁移的完整验证见 [001](001-x-ff-supported-imports-lite-docs.md)。
- 对当前产品规格无影响。
