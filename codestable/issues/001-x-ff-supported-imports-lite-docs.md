---
kind: issue
title: 整理导入范围与 CS Lite 文档
type: ff
status: closed
created: 2026-12-06
---

# 整理导入范围与 CS Lite 文档

按用户要求移除停用格式的专用解析、轨迹识别、界面分支、测试及文档描述。通用 XYZ / extxyz 继续支持多帧几何与显式能量单位。

- 改动涉及 `rxncanvas/engine.py`、解析和前端测试、工作台文件展示及欢迎页、Electron smoke 和用户文档。
- 验证通过 Python 64 项、前端 585 项、Electron 回归、31 项脚本测试、生产构建与桌面及 390px 浏览器导入验收。前端全量以单 worker 执行。
- CS Lite 当前事实入口迁入 [Project Spec](../spec/index.md)，知识记录迁入 `notes/`，YAML 工具迁入 `tools/`。旧流程材料保留在 `.codestable/` 作为历史记录。
- 源码、文档、CS 文件与本地 QA 材料完成残留扫描。含已移除内容的 ignored 备份及 QA 文件移出项目，迁移前后已核对文件 SHA-256。
