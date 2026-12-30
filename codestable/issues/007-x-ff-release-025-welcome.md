---
kind: issue
title: 简化欢迎页并准备 RxnCanvas 0.2.5
type: ff
status: closed
created: 2026-12-30
---

# 简化欢迎页并准备 RxnCanvas 0.2.5

欢迎页用共享按钮提供 New project 和 Open project，按可用宽度换行，并列出 Gaussian、ORCA、XYZ 和 extxyz。删除旧卡片的装饰元素和局部样式。工作台沿用原版青绿色选中态和系统 UI 字体，与[设计规范](../../docs/dev/design-system.md)一致。

Python 引擎、桌面包和锁文件版本统一为 0.2.5。发布审计发现测试和打包依赖中的两项高危告警。将 parse5 更新到 8.1.1，按其依赖要求同步更新 entities 到 9.0.0，将 tar 覆盖版本更新到 8.2.3。全量 `npm audit --audit-level=high` 通过，仍有 11 项中危告警。

浅色与深色下验证了 1440、1181、1180 和 390 像素宽度的欢迎页，以及侧栏和工具条选中态。Python 64 项、Web 599 项、脚本 31 项和 Electron 100 项测试通过。全新安装依赖后，生产构建、包体预算和桌面引擎检查通过。macOS arm64 隔离打包使用经校验的 Electron 43.8.12 缓存，包内前端资源与构建结果一致，首次启动、恢复启动及发布配置检查通过。
