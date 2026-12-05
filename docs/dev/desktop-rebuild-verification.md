---
doc_type: dev-guide
slug: desktop-rebuild-verification
status: current
summary: 当前测试、性能、浏览器和桌面发布验证入口
tags: [desktop, electron, qa, performance]
last_reviewed: 2026-11-26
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
- `desktop:smoke` 需要已构建 renderer 及可用 Python+cclib 环境，覆盖真实引擎、SQLite 快照、原始文件与 checksum 链路。开发环境准备方式见[Python 解析开发](python-parser.md)。

SQLite 文档的本机验证记录见 [SQLite 实施验证](sqlite-storage-verification.md)。`RXNCANVAS_DESKTOP_EXECUTABLE=/absolute/path/to/RxnCanvas npm run desktop:runtime:smoke` 可指定本次隔离构建，避免误测 `release/` 中较早的安装包。已保存只确认本机文件发布；本机回归与打包通过不能代替 OneDrive 双机同步或 Windows File Provider 验收。

## 性能入口

| 在 web/ 执行 | 检查 |
|---|---|
| `npm run perf:parser` | Gaussian/ORCA benchmark，分别检查 p95 ≤ 250 ms |
| `npm run perf:bundle` | 构建及静态首屏 ≤ 1.10 MiB raw，检查重依赖动态加载预算 |
| `npm run perf:e2e` | Chromium：renderer 打开 ≤ 2 s；拖动、平移和缩放 RAF p95 ≤ 33.4 ms、最大帧间隔 ≤ 100 ms、长帧 ≤ 2；输入到首次 RAF 回调、首次 DOM transform 更新各 ≤ 100 ms；侧栏 LayoutCount/RecalcStyleCount 各 ≤ 80 |
| `npm run perf:engine` | 打包解析器：新缓存 ready ≤ 5 s、复用缓存 ready ≤ 2 s；首次 Gaussian/ORCA 小文件解析各 ≤ 1 s |
| `npm run perf:desktop` | 已打包应用：隔离 profile 恢复 56 节点、148 来源文件的合成项目，新缓存到工作台就绪 ≤ 5 s、复用缓存 ≤ 3 s；检查项目恢复数量和 bundled engine 健康 |

`perf:e2e` 使用隔离的 Vite 5175 端口，需要已安装 Playwright Chromium。合成项目包含 56 个节点、55 条连线、5 个能垒和 148 个来源文件，来源数据约 10 MB；平移同时覆盖连续输入及 90 ms 间隔输入，缩放通过 Ctrl+wheel 输入。构建后可直接执行 `node scripts/perf-e2e.cjs --nodes 112`、`--nodes 224` 测量规模变化；`--project-state /path/to/.rxncanvas/project.json` 使用真实项目的解析结果和画布，但用空来源占位符，因此只衡量 renderer 打开与交互，不包含真实来源文件 I/O。两种夹具参数不能混用。

`perf:desktop` 需要先打包。`npm run perf:desktop -- /path/to/Study.rxncanvas /path/to/Other.rxncanvas` 恢复所给全部文档并激活第一个，计入实际来源解压、哈希、校验及 renderer 恢复；自定义数据仅报告耗时，不套用合成数据的固定预算。两次启动均重新解压文档，第二次复用同一 profile 的引擎缓存。测试不保存输入文档，退出后删除隔离 profile 和编辑会话。

加上 `--interactions` 可在每次恢复后测量拖动、连续/稀疏平移及缩放，例如 `npm run perf:desktop -- --interactions /path/to/Study.rxncanvas`。它与浏览器基准共用输入序列和帧预算，交互耗时不计入启动时间；测试产生的编辑直接丢弃，不保存到输入文档。

交互基准每轮先展开再测量收起侧栏，校验桌面两轮画布尺寸一致，并选择视口内未被控件遮挡的节点，不假设数组中的首节点可见。跨端对照应使用同一固定文档快照。需要定位偶发长帧时，可设置 `RXNCANVAS_PERF_TRACE_DIR=/absolute/local/trace-directory` 并加上 `--interactions`，保存新缓存和复用缓存两份 Chromium trace；采集本身会影响耗时，trace 仅保存在指定的本机目录。

交互采集先等待当前 2D 缩略图生成结束，最长等待 60 s，避免 Ketcher 的 SVG 测量开销混入侧栏和输入统计。`depictions.waitMs` 单列这段等待；浏览器夹具的 `depictions.readySinceOpenMs` 记录从打开到出图结束的时间。出图失败或没有坐标不会一直等待；节点 DOM 和两帧就绪时间仍单独记录，不代表缩略图已经完成。

两端均支持 `--idle-ms 300000 --drag-repeats 5`，比较停止输入 5 分钟后的第一次拖动与其后四次拖动。等待期间不发送鼠标输入，也不运行 RAF 采样循环；结果记录实际等待时间和输入时的窗口可见性、焦点。默认将指针停在未选中节点上，再等待；`--select-before-idle` 先选中该节点以区分选择初始化和久置开销。首次 DOM 更新时间从浏览器事件的 `timeStamp` 计起，仍不是屏幕呈现时间。`firstCallbackMs` 单独记录输入时间戳到第一次 RAF 回调实际执行的等待，预算为 100 ms；其后 RAF 时间戳间隔另计，避免首个回调之前的停顿消失在统计中。每个阶段还记录脚本、布局和样式耗时，以及浏览器支持时与输入窗口重叠的 Long Task / Long Animation Frame 条目，包括开始于输入之前、延续到输入之后的条目。CDP 使用 `timeTicks`，`durations` 是累计耗时差值，不能解释为纯 CPU 时间；旧诊断样本中的 `cpu` 字段也使用该时钟。为避免等待后提前唤醒 renderer，首轮累计差值包含等待期间的后台工作，并用 `dragDurationsIncludeIdle` 标明，分阶段归因应查 trace。重复拖动同样受帧预算约束。

`perf:desktop` 的 `--samples 3` 创建三组独立的新缓存/复用缓存配对；`--fresh-only` 只运行新缓存一轮，`--executable /absolute/path/to/executable` 固定被测构建。`--parse-source /absolute/path/to/real.log` 在工作区就绪后，通过该应用的 preload 和 bundled engine 解析完整原文件，校验解析成功及 full-file scope。结果中的 `timeline` 将 main 入口、app ready、运行时缓存准备、引擎 spawn/ready、文档打开/校验、工作区就绪和首次 log 解析放在同一次启动中；启用记录的隔离 profile 随测试删除。Playwright 启动包含调试连接开销，因此该结果是自动化启动基准。结果也记录 Electron/Chromium 版本和实际 GPU feature status；`--disable-features SkiaGraphite` 仅用于单变量诊断对照，不修改产品默认配置。

真实触控板采样使用单次隔离会话，不发送任何自动输入：

```bash
RXNCANVAS_PERF_TRACE_DIR=/absolute/local/trackpad-traces node scripts/perf-desktop.cjs --manual-ms 420000 --executable /absolute/path/to/executable /absolute/local/Study.rxncanvas
node scripts/perf-trace.cjs /absolute/local/trackpad-traces/fresh-cache.json
```

手工模式先将所给文档复制到测试临时目录，再打开副本；普通 Save 只写副本，结束后副本与隔离 profile 一起删除。终端提示 `Manual capture ready` 后，将测试窗口置于前台，停手 5 分钟，再进行连续拖动、触控板平移和缩放，并记录实际手势顺序。7 分钟到期后自动关闭隔离窗口并丢弃编辑。trace 的 `rxncanvas:manual` 段按输入类型汇总实际呈现反馈，不能仅凭输入类型认定设备来源；没有输入时计数为零，不能当作手势验证通过。该模式只启动一次新 profile，不与自动交互、重复样本或额外 log 解析混用。

React 归因使用独立的 production profiling 构建，不能将其耗时冒充普通生产构建：

```bash
VITE_PROFILE_REACT=1 npx vite build --outDir /absolute/local/profile-dist
RXNCANVAS_PERF_DIST=/absolute/local/profile-dist RXNCANVAS_PERF_TRACE_DIR=/absolute/local/traces node scripts/perf-e2e.cjs --project-state /absolute/local/project.json --idle-ms 300000 --drag-repeats 5
node scripts/perf-trace.cjs /absolute/local/traces/browser.json
```

该构建启用 React production profiling bundle 和根 Profiler，交互结果包含实际 render duration、base duration 和 commit time；回调不能单独给出完整 DOM commit 的耗时。普通构建移除记录逻辑，结果中的 `react: null` 表示没有启用 React 采集，不能解释为没有 React 更新。trace 汇总按操作分组报告 renderer 的 Layout、UpdateLayoutTree、Paint 和 Chromium `EventLatency`。同类嵌套 span 的总耗时去重，`totalMs` 为墙钟时间，`totalThreadMs` 为 trace 可用时的线程 CPU 时间，不能相互替代。只有带 presentation feedback 的输入才计入呈现延迟，无呈现及未闭合输入另计，并输出最慢输入的处理、提交和呈现阶段。它测量浏览器输入事件到 Chromium 报告的呈现，不测物理设备到屏幕发光的延迟。默认 headless Chromium 使用虚拟呈现反馈；加 `--headed` 可测可见浏览器窗口。浏览器和桌面采集的 trace 使用相同类别，可用同一命令汇总。

`perf:engine` 为每次测试创建独立缓存并在结束后删除。新缓存测试会复制运行时，它不等同于全新电脑、应用首次安装或重启电脑后的冷启动；复用缓存测试也不证明这些场景。系统安全校验的耗时应与缓存准备、引擎 ready、工作区就绪及实际文件解析分别记录。

RAF 和 DOM 更新时间不能替代实际呈现延迟；自动 wheel 输入也不能证明真实触控板的惯性和首次手势体验。这些入口是可重复的性能 smoke，真实工程仍需在目标端采集主线程、绘制与输入延迟。仓库没有 `test:e2e` npm script 或独立 Playwright 测试配置。

### 2026-11-12 本机复测

环境：Apple M1 Pro、16 GB、macOS 27.2；Electron 42.11.10、Playwright 1.60.0。两端交互视口均为 1440 × 900。真实数据仅在本机临时目录使用，未进入仓库。

- 固定 Ni-fxc 快照含 4 个画布、148 个来源文件、当前画布 52 个节点；完整文档约 93.1 MB，来源原文约 386 MB。统一侧栏后的浏览器空来源模式恢复就绪 613 ms，交互最差 p95 为 9.2 ms；224 节点合成画布 464 ms，拖动/平移/缩放最差 p95 为 25.9 ms。
- 最终同口径复测中，浏览器和桌面画布均为 1160 × 860。桌面 Ni-fxc 新缓存/复用缓存完整打开为 5.86/5.11 s，交互最差 p95 为 9.0 ms；56 节点合成项目打开为 2.64/1.69 s，交互最差 p95 为 25.8 ms，两轮最大帧均小于 100 ms。此前完整 Ni-fxc 打开随运行轮次变化，新缓存约 5.6–8.6 s，复用缓存约 4.9–6.9 s；不能据此宣称整体打开比先前基线稳定更快。
- 已打包引擎新缓存 ready 1.46 s，复用缓存 0.61 s，首次 Gaussian/ORCA 小文件解析均小于 4 ms。它们不等同于真实大文件解析或整机重启后的冷启动。
- 两次桌面交互运行分别出现单帧 341 ms、208 ms，触发原有 100 ms 最大帧预算；后续复测和 trace 未重现，trace 中 renderer 最长任务约 23 ms。保留失败样本，不视为偶发卡顿已根治或最大帧预算已稳定满足。
- 472 个 Vitest、17 个脚本测试、81 个 Electron 测试、51 个 Python 测试，以及构建、parser benchmark、desktop/runtime/release smoke 通过。浏览器 1440 × 900 和 390 × 844 的画布/表格、节点拖动与撤销、平移已验证。
- 此轮未验证真实触控板惯性与首次手势、画面呈现延迟、整机重启/新机器安全评估、Windows 设备手感。后续补充的 Chromium 呈现反馈见下一节；物理设备到屏幕发光的延迟仍未测量。上述不确定性不通过放宽性能预算处理。

### 久置与分阶段追踪

以下是 Scope Commit `7582951` 后的新增诊断，保留失败结果，不代表问题已修复。固定数据和原文件使用 `/tmp/rxncanvas-perf-20261112/`，并在本机 `/Users/linsay/Documents/Codex/2026-11-12/rxncanvas-performance/` 保留诊断证据副本，未加入仓库。

- 打包应用停止输入 5 分钟后，两次无 trace 的首次拖动 DOM 更新约 159/241 ms，后续拖动约 10–17 ms；首轮出现 108 ms 帧间隔。此处旧样本从事件监听器执行计时，后续脚本改为从输入事件时间戳计时，不能将两种口径直接作提速比较。
- 同场景的打包应用 trace 再次失败：首次 DOM 更新 343/378 ms，新缓存样本首次按下到 Chromium 呈现约 339 ms，首个拖动输入约 793 ms。按下阶段 renderer main 处理约 168 ms，含一次 33 ms 样式更新；首个拖动输入 main 处理约 1.8 ms，但提交后到呈现约 579 ms，GPU 线程包含约 337 ms 的 Dawn 工作等待。该样本证明主线程和合成/绘制阶段均可贡献延迟，没有证明单一根因。
- 实际关闭 Skia Graphite 后仍有约 258 ms 首次 DOM 更新和 466 ms 帧间隔，该开关不是已验证修复，产品默认配置未改。
- Headless React profiling 构建等待 5 分钟后的首次 DOM 更新约 314 ms，一次长任务约 206 ms；该次拖动 React render 合计约 37 ms，其中按下约 29 ms。提前选中同一节点后再等 5 分钟，首次 DOM 更新仍约 164 ms，后续约 14–23 ms。选择初始化会增加开销，但无法完整解释久置延迟；profiling 构建和 trace 均有测量开销。
- 可见浏览器窗口的普通生产构建同样复现：首次 DOM 更新约 352 ms，后续四次约 15–18 ms，最大帧间隔约 318 ms；首次按下/拖动到 Chromium 呈现约 365/530 ms。首次按下主线程任务约 141 ms，线程 CPU 时间约 59 ms；绘制到 swap 约 153 ms。因此 Electron 壳本身不能完整解释该症状，主线程耗时也不能全部当作应用代码的 CPU 开销。
- 3 组独立启动配对中，新缓存工作区就绪中位数 4.08 s（3.97–5.01 s），复用缓存 3.91 s（3.89–4.25 s）。缓存准备中位数约 340/73 ms，文档打开中位数约 2.67/2.73 s，后续引擎校验约 403/435 ms；首次完整解析 2.74 MB、63 原子的真实 Gaussian log 约 528–542 ms。此组是当前构建的重复基线，没有相同协议的旧构建对照，因此不宣称完整启动提速。
- 随后核查时，主机 16 GB RAM 中约 6.1 GB 被压缩器占用，swap 已用约 16.1 GB。这是后续现场快照，不是上述 trace 时刻的同步记录；系统内存压力是尚待区分的环境因素，不能仅凭该快照宣称换页是根因。
- 随后的可见浏览器同步采样再次超预算：首次 DOM 更新约 182 ms，后续约 12–16 ms。一个 renderer/GPU 进程在等待期间的 resident 从约 370 MiB 降到 50 MiB、compressed 升到 218 MiB；首次输入所在的约 2 秒采样窗中，compressed 降到 164 MiB、增加 8039 次解压、871 个 pageins 和约 16 MiB 磁盘读取。该时间窗包含首次拖动的后续输入，不能将全部计数都分配给首个事件；它支持内存回收参与延迟的假设，仍需在低内存压力环境下按同协议对照。
- 同机可见 Chromium 的最小对照仅含一个 DOM 矩形与原生 JavaScript RAF 拖动，不使用 React 或 Electron。单次等待 5 分钟后的首次 DOM 更新为 91 ms，后两次约 8.8/8.9 ms；目标 renderer 的 compressed 在等待期间从 0 升到约 25.5 MiB，首轮拖动后约 15.4 MiB，同时增加 939 个 pageins 和约 18.5 MiB 读取。该对照支持运行时或系统的久置恢复开销参与症状，但不能证明它是唯一原因，也不能从应用延迟中减去对照延迟来估算 React 开销。
- 上述旧样本的 RAF 间隔不包含输入到首个回调之间的停顿，长任务统计也可能漏掉跨越输入时刻的条目；DOM 更新时间及 trace 呈现反馈为独立记录。新增回归已覆盖这两个统计边界及 raw trace ID 的分组，后续结果使用修正后的采集器。
- 修正采集器后的可见浏览器、普通生产构建复测仍然失败：实际静置 300.006 s 后，首次 DOM 更新 304 ms、首次 RAF 回调等待 249.7 ms，后续四次拖动 DOM 更新约 14.4–16.2 ms、首回调约 9.6–10.9 ms。首轮记录到 216 ms 长任务，但后续最大 RAF 间隔仅 90.5 ms；首次回调预算确实捕获了帧间隔统计遗漏的停顿。本轮未启用 trace，不把该长任务直接归因为某段 React 代码。
- 采集器修正后，472 个 Vitest、23 个脚本测试和 81 个 Electron 测试通过。隔离手工会话中实际拖动并点击 Save 后，仅临时副本的 SHA-256 改变，来源夹具哈希保持一致，临时 profile 和副本已删除。这验证普通保存的隔离，不代表真实触控板手势已经验证。
- 新增采集能力的浏览器 QA 在 `http://127.0.0.1:5173/` 覆盖 1440 × 900 与 390 × 844 的画布、Inspector 和能量表格，以及拖动、画布聚焦后的撤销、滚轮平移；页面非空、无 Vite 错误层、无应用 console error、无页面横向溢出。

### 2026-11-14 画布预览职责整理

- DOM 节点与 SVG 连线保持原有实现；`useCanvasPreview.ts` 统一实时视口、节点预览缓存及关联图元更新。移除重复的尺寸预览缓存与未使用字段，最终状态提交和编辑历史继续使用现有动作。
- 回归测试复现并修复了未完成尺寸调整跨画布继续生效的问题：切走再切回后，旧指针事件不再修改节点。另一项回归覆盖取消尺寸调整后恢复节点和连线几何；势垒连线的 `pointercancel` 仅清除草稿，不再创建能垒或历史记录，正常松开仍创建能垒。
- 475 项 Vitest、23 项脚本测试、81 项 Electron 测试及生产构建通过。启动分阶段日志、可选 React profiling、久置采样和 trace 汇总继续保留，用于尚未关闭的性能问题；普通生产构建不包含 React 采集标记。
- 同一 Ni-fxc 52 节点快照、普通生产构建、headless Chromium、默认 1.5 s 等待、三次拖动及连续/稀疏平移和缩放的单次前后对照均满足原有预算。各阶段最差 RAF p95 为 9.2/9.1 ms，最大帧间隔为 16.7/17.5 ms；首次 DOM 更新为 27.3/30.3 ms，拖动均读取画布边界两次。结果用于回归核对，不证明提速或五分钟久置后的首次响应改善。
- 本轮浏览器夹具仅保留真实项目 metadata 和解析结果，source 使用空占位，不覆盖真实原文件读取和完整桌面启动。原始前后结果保存在本机 `/Users/linsay/Documents/Codex/2026-11-14/rxncanvas-preview-refactor/`，真实数据和采样产物未加入仓库。
- 开发服务 `127.0.0.1:5173` 的 Playwright 验收覆盖真实指针拖动、尺寸调整、撤销重做、节点改名、wheel 平移/缩放、键盘连线、多画布切换和保存重开；1440 × 900 与 390 × 844 的画布及表格截图已保存，DOM 检查均无页面横向溢出和 Vite 错误层。原始快照 SHA-256 保持不变。PNG、XLSX 及另一真实 7 节点画布的 CDXML 下载和文件结构检查通过；未使用 ChemDraw 验证互操作。
- 原快照的 ArBr 画布有一个节点的 `manualStructureCdxml` 实际以 `-INDIGO-` 开头，内容为 V3000 Molfile，原样导出 CDXML 被预检拒绝。本轮未修改该字段或导出实现；失败状态及 console error 单独留存，不记作 CDXML 导出成功。其余验收流程没有未解释的 page/console error。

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

当前 workflow 包含 Python/renderer/Electron 回归测试、parser/bundle/browser 性能检查、Electron smoke、macOS runtime、Windows runtime/installer。CI 和本地均用 `npm audit --audit-level=high` 检查完整依赖树，包括 devDependencies：Electron、React、Ketcher 等实际随应用分发的组件列在其中，不能用 `--omit=dev` 排除。当前 Squirrel.Windows 依赖链中的 glob 7 中等级告警仍会报告；发布使用 NSIS 和 portable，未使用 Squirrel。Python lock 审计按 workflow 的 pip-audit 命令执行。

2026-09-19（北京时间）发布的 [beta.12 CI](https://github.com/cfx2020/rxncanvas/actions/runs/35374384687) 已通过 Windows 安装/启动/卸载及 macOS Beta 运行，Apple 签名公证 job 当次跳过。该 run 基于 `5cc635e`，不能证明后续提交或后来新增的 CI 步骤已通过。

`v*` tag 工作流合并两端 EXE/DMG/ZIP，生成 SHA-256 与 release manifest，发布 GitHub Pre-release，包括 `v0.2.0` 这样的版本 tag。手动 `notarize_macos` job 使用 Apple 凭证构建、notarize、staple 并检查 Gatekeeper；自动 tag 发布保持 Pre-release 状态。详见[发布范围](release-scope-boundary.md)与[macOS Beta 安装](../user/macos-unsigned-beta.md)。

## 文档校验

Markdown frontmatter：`python3 .codestable/tools/validate-yaml.py --file <document.md>`。
纯 YAML 文件：同一命令加 `--yaml-only`；不要把这个参数用于 Markdown。
