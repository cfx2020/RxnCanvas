---
kind: issue
title: 整理旧 CS 档案与剩余提交范围
type: ff
status: open
created: 2026-12-29
---

# 整理旧 CS 档案与剩余提交范围

按用户要求核对 GitHub 推送提示、剩余改动及旧 CS 材料。旧 `.codestable/` 作为本机历史档案保留，当前事实和后续事项使用 `codestable/`。

- `.gitignore` 将 `.codestable/history/` 改为根目录的 `/.codestable/`。旧目录的 208 个文件全部未被 Git 跟踪，其中 77 份内容在当前可达 Git 历史中没有相同 blob，保留全部原文件。
- 旧记录中仍有 `active`、`current` 等历史状态，以及目录项目、默认自动保存、ZIP 分享和隐藏 CS 根目录等过时描述。现行 [项目规格](../spec/index.md)、[存储规格](../spec/core-platform.md)和[工作台规格](../spec/web-workbench.md)已描述 SQLite 文档、默认关闭自动保存、冻结来源及共享控件。
- `5b1133d` 已在 GitHub `main`。该分支要求 PR 和 1 人批准，推送账号 `cfx2020` 为管理员，`enforce_admins` 为 false。GitHub 接受了直接推送并记录绕过提示。对应 [CI](https://github.com/cfx2020/RxnCanvas/actions/runs/52478977809)失败在完整 npm 依赖审计。
- 剩余改动分别属于官网及素材、工作台欢迎页与主题、Paseo 服务配置。`docs/assets/` 中 7 张独立截图及 `site/public/assets/rxncanvas-m6.mp4` 未发现当前源码或文档引用，保留在本机。
- `codestable/` 的影响为新增本条快改记录。已知文档漂移在 [设计规范](../../docs/dev/design-system.md)，其中系统字体、teal/mint 选中色的说明与未提交工作台的 Inter 优先字体、蓝色主题不同，应随工作台改动一起核对。
- 验证通过 13 份现行 CS Markdown 的 frontmatter 校验与 `git diff --check`。208 个旧档案的 SHA-256 与整理前一致，`git check-ignore` 确认旧目录被忽略、现行 CS 文件可被跟踪。待提交文件由 266 减至 60，其余 58 项既有改动的 Git 状态一致。本地与 GitHub `main` 均为 `5b1133d`。

本条保留 open 状态，供用户审阅整理结果与后续提交范围。
