---
doc_type: dev-guide
slug: desktop-rebuild-verification
status: current
summary: 当前测试、性能、浏览器和桌面发布验证入口
tags: [desktop, electron, qa, performance]
last_reviewed: 2026-11-12
---

# 工作台验证

命令来自 `web/package.json`、`web/vite.config.ts`、`.github/workflows/desktop-release.yml`。检查当前代码、构建产物和发布 tag 时应记录各自 commit，不能用较早安装包的通过结果替代当前构建。

## 开发验证

在仓库根目录运行：

```bash
python3 -m unittest discover
```

系统 Python 未安装 cclib 时，使用工作台已经准备的锁定环境运行同一套测试：`web/.engine-build/dev-venv/bin/python -m unittest discover`。打包应用使用自己的引擎，不依赖系统 Python。

以下命令均在 `web/` 目录分别运行：

```bash
npm ci
npm run test
node --test electron/*.test.cjs
npm run build
npm run desktop:smoke
```

- `npm run test` 运行 Vitest 和 bundle-budget/browser-engine 的 Node 测试。
- `electron/*.test.cjs` 被 Vitest 排除，需要单独运行；release workflow 在 renderer 测试后调用这组测试。它覆盖项目保存、源文件替换、近期项目、启动恢复和引擎进程池等行为。
- `npm run build` 执行 TypeScript、Vite 和 bundle budget 检查。
- `desktop:smoke` 需要已构建 renderer 及可用 Python+cclib 环境，覆盖真实引擎、项目目录、source/checksum 和 ZIP 等链路。开发环境准备方式见[Python 解析开发](python-parser.md)。

## 性能入口

| 在 web/ 执行 | 检查 |
|---|---|
| `npm run perf:parser` | Gaussian/ORCA benchmark，分别检查 p95 ≤ 250 ms |
| `npm run perf:bundle` | 构建及静态首屏 ≤ 1.10 MiB raw，检查重依赖动态加载预算 |
| `npm run perf:e2e` | Chromium：renderer 打开 ≤ 2 s；拖动、平移和缩放 RAF p95 ≤ 33.4 ms、最大帧间隔 ≤ 100 ms、长帧 ≤ 2；首次 DOM transform 更新 ≤ 100 ms；侧栏 LayoutCount/RecalcStyleCount 各 ≤ 80 |
| `npm run perf:engine` | 打包解析器：新缓存 ready ≤ 5 s、复用缓存 ready ≤ 2 s；首次 Gaussian/ORCA 小文件解析各 ≤ 1 s |
| `npm run perf:desktop` | 已打包应用：隔离 profile 恢复 56 节点、148 来源文件的合成项目，新缓存到工作台就绪 ≤ 5 s、复用缓存 ≤ 3 s；检查项目恢复数量和 bundled engine 健康 |

`perf:e2e` 使用隔离的 Vite 5175 端口，需要已安装 Playwright Chromium。合成项目包含 56 个节点、55 条连线、5 个能垒和 148 个来源文件，来源数据约 10 MB；平移同时覆盖连续输入及 90 ms 间隔输入，缩放通过 Ctrl+wheel 输入。构建后可直接执行 `node scripts/perf-e2e.cjs --nodes 112`、`--nodes 224` 测量规模变化；`--project-state /path/to/.rxncanvas/project.json` 使用真实项目的解析结果和画布，但用空来源占位符，因此只衡量 renderer 打开与交互，不包含真实来源文件 I/O。两种夹具参数不能混用。

`perf:desktop` 需要先打包。`npm run perf:desktop -- /path/to/Study.rxncanvas /path/to/Other.rxncanvas` 恢复所给全部文档并激活第一个，计入实际来源解压、哈希、校验及 renderer 恢复；自定义数据仅报告耗时，不套用合成数据的固定预算。两次启动均重新解压文档，第二次复用同一 profile 的引擎缓存。测试不保存输入文档，退出后删除隔离 profile 和编辑会话。

加上 `--interactions` 可在每次恢复后测量拖动、连续/稀疏平移及缩放，例如 `npm run perf:desktop -- --interactions /path/to/Study.rxncanvas`。它与浏览器基准共用输入序列和帧预算，交互耗时不计入启动时间；测试产生的编辑直接丢弃，不保存到输入文档。

交互基准每轮先展开再测量收起侧栏，校验桌面两轮画布尺寸一致，并选择视口内未被控件遮挡的节点，不假设数组中的首节点可见。跨端对照应使用同一固定文档快照。需要定位偶发长帧时，可设置 `RXNCANVAS_PERF_TRACE_DIR=/absolute/local/trace-directory` 并加上 `--interactions`，保存新缓存和复用缓存两份 Chromium trace；采集本身会影响耗时，trace 仅保存在指定的本机目录。

`perf:engine` 为每次测试创建独立缓存并在结束后删除。新缓存测试会复制运行时，它不等同于全新电脑、应用首次安装或重启电脑后的冷启动；复用缓存测试也不证明这些场景。系统安全校验的耗时应与缓存准备、引擎 ready、工作区就绪及实际文件解析分别记录。

RAF 和 DOM 更新时间不能替代实际呈现延迟；自动 wheel 输入也不能证明真实触控板的惯性和首次手势体验。这些入口是可重复的性能 smoke，真实工程仍需在目标端采集主线程、绘制与输入延迟。仓库没有 `test:e2e` npm script 或独立 Playwright 测试配置。

### 2026-11-12 本机复测

环境：Apple M1 Pro、16 GB、macOS 27.2；Electron 42.11.10、Playwright 1.60.0。两端交互视口均为 1440 × 900。真实数据仅在本机临时目录使用，未进入仓库。

- 固定 Ni-fxc 快照含 4 个画布、148 个来源文件、当前画布 52 个节点；完整文档约 93.1 MB，来源原文约 386 MB。统一侧栏后的浏览器空来源模式恢复就绪 613 ms，交互最差 p95 为 9.2 ms；224 节点合成画布 464 ms，拖动/平移/缩放最差 p95 为 25.9 ms。
- 最终同口径复测中，浏览器和桌面画布均为 1160 × 860。桌面 Ni-fxc 新缓存/复用缓存完整打开为 5.86/5.11 s，交互最差 p95 为 9.0 ms；56 节点合成项目打开为 2.64/1.69 s，交互最差 p95 为 25.8 ms，两轮最大帧均小于 100 ms。此前完整 Ni-fxc 打开随运行轮次变化，新缓存约 5.6–8.6 s，复用缓存约 4.9–6.9 s；不能据此宣称整体打开比先前基线稳定更快。
- 已打包引擎新缓存 ready 1.46 s，复用缓存 0.61 s，首次 Gaussian/ORCA 小文件解析均小于 4 ms。它们不等同于真实大文件解析或整机重启后的冷启动。
- 两次桌面交互运行分别出现单帧 341 ms、208 ms，触发原有 100 ms 最大帧预算；后续复测和 trace 未重现，trace 中 renderer 最长任务约 23 ms。保留失败样本，不视为偶发卡顿已根治或最大帧预算已稳定满足。
- 472 个 Vitest、17 个脚本测试、81 个 Electron 测试、51 个 Python 测试，以及构建、parser benchmark、desktop/runtime/release smoke 通过。浏览器 1440 × 900 和 390 × 844 的画布/表格、节点拖动与撤销、平移已验证。
- 未验证：真实触控板惯性与首次手势、实际画面呈现延迟、整机重启/新机器安全评估、Windows 设备手感。上述不确定性不通过放宽性能预算处理。

## 浏览器和桌面交互

在 `web/` 运行 `npm run dev`，打开 `http://127.0.0.1:5173/`。桌面热更新用 `npm run desktop:dev`。不得用 file URL 打开 Vite 源码入口。

按修改范围检查下列真实流程，并覆盖桌面与窄屏布局：

1. 创建/打开工作区，导入计算文件，检查候选、失败提示、gas/sol 分组、搜索筛选及文件拖入画布。
2. 多画布切换、重命名和关闭/重开，确认文件共享、画布图元/视口独立；退出重开后恢复保存内容。
3. 节点拖动、框选、连接锚点、能垒、文字/图片、复制粘贴、撤销重做。普通 wheel 向下滚时内容向上移动，Ctrl/Meta wheel 以指针缩放。
4. 通过节点上下文菜单设置系数和零点；工具条切换 ΔEgas/ΔGsol，Settings 切换输出单位。对照 Inspector 表达式、Absolute/Relative 表格与原始数据。
5. 打开结构对话框，编辑/重置 2D，检查 3D 原子选择、几何量测和振动播放；无可用位移时不能伪造动画。
6. 导出 PNG/CDXML/XLSX，检查长标签、结构、能量和导出路径；需要验证格式互操作时用目标应用打开产物。
7. 新建未保存文档、Save / Save As 与跨目录重新打开 `.rxncanvas`；核对原始 source 字节和图片随文档保存、自动保存默认关闭，以及关闭/移除时 Save、Don’t Save、Cancel 和失败留存行为。
8. 检查侧栏、工具条、表格、Inspector、对话框的滚动和焦点，确认菜单/输入框不会误触发画布快捷键。

## 打包验证

以下命令在 `web/` 运行。`desktop:pack` 明确构建 macOS unpacked app，Windows 使用独立命令。

| 环境 | 命令顺序 |
|---|---|
| macOS | `npm run desktop:pack` → `npm run desktop:runtime:smoke` → `npm run desktop:release:smoke` |
| Windows | `npm run desktop:pack:win` → `npm run desktop:runtime:smoke` → `npm run desktop:dist:win` → `npm run desktop:installer:smoke:win` → `npm run desktop:release:smoke` |

`desktop:runtime:smoke` 启动当前平台已打包的应用，验证 renderer、preload、bundled engine 和恢复流程。Windows installer smoke 在 Windows 上执行隔离目录安装/启动/卸载，在其他系统仅跳过。release smoke 检查配置、图标及已有产物结构；它不证明签名、公证或真实用户机器兼容性。

## CI 与发布证据

当前 workflow 包含 Python/renderer/Electron 回归测试、parser/bundle/browser 性能检查、Electron smoke、macOS runtime、Windows runtime/installer。CI 和本地均用 `npm audit` 检查完整依赖树，包括 devDependencies：Electron、React、Ketcher 等实际随应用分发的组件列在其中，不能用 `--omit=dev` 排除。Python lock 审计按 workflow 的 pip-audit 命令执行。

2026-09-19（北京时间）发布的 [beta.12 CI](https://github.com/cfx2020/rxncanvas/actions/runs/35374384687) 已通过 Windows 安装/启动/卸载及 macOS Beta 运行，Apple 签名公证 job 当次跳过。该 run 基于 `5cc635e`，不能证明后续提交或后来新增的 CI 步骤已通过。

Beta tag 工作流合并两端 EXE/DMG/ZIP，生成 SHA-256 与 release manifest，发布 GitHub Pre-release。手动 `notarize_macos` job 使用 Apple 凭证构建、notarize、staple 并检查 Gatekeeper；自动正式版 tag 发布尚未配置。详见[发布范围](release-scope-boundary.md)与[macOS Beta 安装](../user/macos-unsigned-beta.md)。

## 文档校验

Markdown frontmatter：`python3 .codestable/tools/validate-yaml.py --file <document.md>`。
纯 YAML 文件：同一命令加 `--yaml-only`；不要把这个参数用于 Markdown。
