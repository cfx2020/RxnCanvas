---
doc_type: dev-guide
slug: project-storage-performance
status: current
summary: SQLite 完整快照保存基准、此前 ZIP 测量及其不同验证边界
tags: [desktop, performance, persistence]
last_reviewed: 2026-11-26
---

# 单个大项目存储性能

## 当前实现：SQLite 完整快照

用户文档改为 SQLite，图谱与来源详情分表，原始文件/图片存入 `sqlar`。打开复制完整文档到本地应用目录；编辑不直接写 OneDrive。保存对本地库应用行差异，再用 `VACUUM INTO` 发布完整关闭快照，包含目标哈希核对、文件刷盘和同目录替换。原始日志不重复压缩，但每次保存仍有完整文档 I/O。

2026-11-26 本机存储核心验证：Ni-fxc 的 154 个来源、4 张画布、93 个节点往返一致；所有原始文件共 398,117,893 B 逐个哈希相同。一次完整打开约 311 ms，Save As 约 425 ms。来源加倍到 308 个后，完整打开约 680 ms，3 次普通保存为 987、939、869 ms；这组测量包括目标版本核对，不包括 renderer、后台原始文件校验、OneDrive 上传或占位文件下载。

原始报告在 `/tmp/opencode/rxncanvas-sqlite-implementation-20261126/real-project.json`、`real-project-benchmark.json` 和 `scaled-storage.json`。这些是本机实现验证，不是与此前 ZIP 的同轮对照，不据此声称端到端快多少倍。临时报告可能被系统清理；验收边界见 [SQLite 实施验证](sqlite-storage-verification.md)。

## 历史实现：2026-11-21 ZIP 压缩复用

桌面版仍将项目保存为可与浏览器互通的 `.rxncanvas` ZIP 文档。`ProjectDocuments` 为每个临时编辑会话保存归档复用信息；`project-archive.cjs` 使用 fflate 生成 ZIP 结构，用原生 zlib 压缩新增或变化的文件。

只有工作区源文件指纹和已验证归档指纹都未变化时，才流式复制已有的压缩 payload。指纹包含设备、inode、大小、mtime 和 ctime。项目状态和其他文件每次重新写入；移除的来源不进入归档。未变化的来源也仍需复制压缩字节，因此总归档 I/O 继续随文档大小增长。

导入解压时校验条目 CRC。保存先写同目录临时文件，再原子替换目标。输出流同步计算完整 ZIP 的 SHA-256；提交后仅在目标指纹前后稳定、且实际归档哈希与输出一致时，才采用新的复用信息。这可以防止提交后外部替换、或保留 mtime 的原地改写被误认为自己的输出。提交后的可选缓存验证失败只禁用复用，不把已经提交的保存报告为失败。

源文件哈希缓存仍有上限，容量与项目归档条目上限一致，避免超过 256 个来源后每次保存反复淘汰和读取未变化文件。缓存仅在本进程使用，不写入项目格式。

## 复现

在 `web/` 运行：

```bash
npm run perf:storage -- --project /absolute/path/Study.rxncanvas --samples 3 --scale 1 --output /absolute/path/storage-scale1.json
npm run perf:storage -- --project /absolute/path/Study.rxncanvas --samples 1 --scale 2 --output /absolute/path/storage-scale2.json
```

当前工具只接受 SQLite 文档，编辑临时副本，测量完整复制打开及普通小编辑的完整快照保存。结束后重开副本，逐文件核对来源大小与 SHA-256，并检查输入文档 SHA-256 未变化；临时会话随测试清理。旧 ZIP 需先用独立转换工具生成新文件。

`--scale 2` 复制来源文件及登记数据，不增加图谱节点。各阶段顺序执行；原始项目和真实来源文件不进入仓库。

## 2026-11-21 本机对照

环境：macOS、Node v26.12.1。基线为 `5ce6f48` 的存储实现，候选包含归档哈希核对；实际 Electron 自带 Node 的定向回归另行执行。

Ni-fxc 原始归档 94,904,012 B，154 个来源共 398,117,893 B，状态 JSON 约 10.5 MB，4 个画布合计 93 个节点。扩展样本有 308 个来源，共 796,235,786 B，状态 JSON 约 20.7 MB，图谱规模不变。

| 阶段 | 原规模基线 | 原规模优化后 | 双倍来源基线 | 双倍来源优化后 |
|---|---:|---:|---:|---:|
| 元数据保存 | 155 ms | 146 ms | 1,192 ms | 271 ms |
| 单独写归档 | 14,502 ms | 424 ms | 28,490 ms | 932 ms |
| 普通保存 | 14,878 ms | 657 ms | 30,671 ms | 1,427 ms |

原规模取 3 次中位数，双倍来源为 1 次样本。普通保存分别快约 22.6 和 21.5 倍，CPU 时间下降约 94.7% 和 94.1%。主要收益来自避免重复压缩，因此本轮保留 ZIP 格式；数据库是否有必要，仍应依据后续状态加载和内存剖析决定。

所有来源字节一致，原项目 SHA-256 前后均为 `21a7e311c34b3f3e53bb008d642f47b9c37b938ae28a09d23a84340b3908e564`。本机原始报告为 `/tmp/rxncanvas-large-project-20261121/` 下的 `baseline-scale1.json`、`baseline-scale2.json`、`candidate-scale1.json` 和 `candidate-scale2.json`；临时目录可能随系统清理，复现以命令为准。

## 验证边界

- 这是存储链路基准，不包含 renderer 序列化、化学解析、画布绘制或端到端保存按钮响应；没有据此声称这些环节提速。
- 没有清空系统文件缓存。元数据、归档和普通保存顺序运行；不是冷磁盘测试。
- 普通保存进程采样 RSS 峰值原规模约 577→607 MB，双倍约 876→994 MB；没有内存下降证据。双倍进程包含准备夹具留下的分配，5 ms 采样也可能漏过短峰值。
- 新建文档的首次保存，以及归档无法复用时，仍需压缩相应来源。大状态 JSON 的整体读写与解析也仍存在。
- Windows 共用存储实现及回归，但本次没有在实际 Windows 文件系统或安装包上复测；没有重新打包或替换用户已安装的应用。

此前 ZIP 模块与对应测试已退出产品。当前回归在 `web/electron/project-database.test.cjs`、`project-database-worker.test.cjs`、`project-publication.test.cjs`、`project-documents.test.cjs`、`project-format.test.cjs` 及 `web/scripts/perf-project-storage.test.cjs`。开发测试与桌面 smoke 命令见 [工作台验证](desktop-rebuild-verification.md)。

## 保存回执与状态数据

保存完成后，`useProjectSaving` 解析返回的项目内容，并将已解析的来源元数据交给 `App`；`App` 不再重复解析整份项目。保存期间的后续编辑仍按提交快照核对，迟到回执仍先检查项目生命周期，再回填到原项目。

同一 Ni-fxc 数据在本机 Node/Vite SSR 下，各做 5 次同步采样，比较调用两次 `parseProjectPackage` 与调用一次并共用结果的模型，中位数如下：

| 保存回执解析模型 | 两次解析 | 共用一次解析 |
|---|---:|---:|
| 原规模，154 个来源 | 82.8 ms | 42.0 ms |
| 双倍来源，308 个来源 | 169.8 ms | 93.1 ms |

模块初始化与显式 GC 不计入计时。模型不包含归档、IPC、元数据合并、脏状态计算、React 更新或画布绘制，不能据此推导端到端保存时间或应用总内存下降。双倍样本只复制来源登记数据，不增加图谱节点或原始文件字节。本机脚本与完整报告分别为 `/tmp/rxncanvas-large-project-20261121/profile-project-state.mjs` 和 `project-state-profile.json`，可用 `node --expose-gc /tmp/rxncanvas-large-project-20261121/profile-project-state.mjs` 重跑；脚本固定使用本机 Ni-fxc 路径，未加入仓库。

该样本的 154 个来源摘要坐标预览均与其唯一候选预览相同，单份序列化对象合计 4,957,149 B，约占状态 JSON 的 47%。保存回执优化这一步没有修改项目格式、候选对应关系或科学数据，也没有引入数据库；不能将本样本的唯一候选关系推广到多候选文件。

保存回执改动通过 132 项工作台与保存相关回归、TypeScript/Vite/bundle budget 构建及独立审查。Ego Lite 验证覆盖真实 Gaussian 夹具导入、保存下载、重开和再次编辑保存，并核对归档内原始来源字节；1440 × 900 与 390 × 844 下检查恢复后的画布。本轮未重新打包或替换已安装应用。

## 预览数据去重

摘要预览与候选预览在既有规范化和振动压缩后逐值相同时，保存为 `{ "candidateIndex": n }`，候选保留完整持久化预览；空摘要和独立摘要保持原样。引用使用实际匹配的数组位置，不按候选 ID、`objectIndex` 或默认第一个候选推断。加载后仍提供完整运行态数据，并复用候选预览对象；无效引用拒绝处理。具体契约见[引擎与项目持久化](../../.codestable/architecture/core-platform.md)。

以 `3c02039` 为基线，使用同一 Ni-fxc 状态在本机 Node/Vite SSR 下各采样 7 次，取中位数：

| 阶段 | 154 来源基线 | 去重后 | 308 来源基线 | 去重后 |
|---|---:|---:|---:|---:|
| 状态 JSON | 10.532 MB | 5.578 MB | 20.742 MB | 10.834 MB |
| 读取与规范化 | 40.1 ms | 25.3 ms | 79.6 ms | 47.9 ms |
| 包构建与序列化 | 49.9 ms | 42.5 ms | 94.8 ms | 80.8 ms |
| 单独 JSON 编码 | 17.5 ms | 21.0 ms | 34.0 ms | 40.1 ms |

单独编码增加了相等比较成本，不能声称所有序列化环节都提速。读取与规范化保留对象的 GC 后堆增量从约 14.8 MB 降到 7.7 MB；这只是 Node 模型中的结果，不是 renderer 峰值、RSS 或整个应用内存。模块初始化和显式 GC 不计时；双倍样本只增加来源登记，不增加图谱节点或原始文件。测量不包含 ZIP、磁盘 I/O、IPC、React 或画布绘制。

真实归档经桌面 `ProjectDocuments` 打开、另存为和重新打开，154 个来源文件共 398,117,893 B 的 SHA-256 逐一相同，展开后的全部项目字段与基线深比较一致，Python 项目校验无 issue。完整 ZIP 从 94,904,012 B 降到 94,226,733 B；状态 JSON 约减半不等于原始文件占主导的整个项目减半。原文件 SHA-256 未变。

本机脚本为 `/tmp/rxncanvas-large-project-20261121/profile-preview-dedup.mjs`，运行 `node --expose-gc <脚本> baseline` 或 `candidate`；完整报告是同目录的 `preview-baseline-benchmark.json`、`preview-candidate-benchmark.json` 与 `preview-archive-verification.json`。脚本固定本机输入路径；baseline 必须在基线代码运行。临时证据可能随系统清理。

## 无变化保存回执

`sourceFilesWithSavedMetadata` 仍先按提交内容核对当前来源，防止迟到回执覆盖保存期间的编辑。确认来源未改后，先比较实际会回填的大小、预览文本、路径、校验值和有效 `parseChecksum`；这些字段都未变时直接保留当前来源，不再为这个判断规范化和编码回执中的整份解析结果。原有内容键和规范化等价判断保留，没有新增解析缓存或改变项目格式。

以 `1eeb159` 为基线，同一 Ni-fxc 紧凑状态在 Node/Vite SSR 下各采样 9 次，取中位数：

| 回执处理模型 | 154 来源基线 | 优化后 | 308 来源基线 | 优化后 |
|---|---:|---:|---:|---:|
| 来源元数据未变 | 21.97 ms | 0.26 ms | 41.93 ms | 0.40 ms |
| 所有来源路径变化（对照） | 40.78 ms | 38.79 ms | 77.04 ms | 72.12 ms |

模型包含 `useProjectSaving` 和 `App` 两次元数据合并及相应脏状态检查；提交内容键已缓存，回执是新解析的对象。回执解析、模块初始化、显式 GC、ZIP、I/O、IPC、React 与画布不计时。无变化回执减少了这一模型中约 10.3 MB / 20.4 MB 的额外保留堆，不能推导整个应用内存或端到端保存时间。首次脏状态计算仍需遍历完整解析数据；路径真正变化时仍按原流程处理，不能声称这些场景获得同等收益。双倍样本只复制来源登记，不增加图谱节点或源文件字节。

脚本为 `/tmp/rxncanvas-large-project-20261121/profile-dirty-state.mjs`，运行 `node --expose-gc <脚本> baseline` 或 `candidate`；基线必须在对应代码运行。报告是同目录的 `dirty-baseline-benchmark.json` 与 `dirty-candidate-benchmark.json`。原始归档只读且 SHA-256 前后相同。

## 归档复用验证

- 532 项 Vitest、28 项脚本测试、105 项 Electron 回归通过；Electron 自带 Node 下 61 项存储与基准定向测试通过。
- TypeScript/Vite/bundle budget、`desktop:smoke` 与本文 frontmatter 校验通过。没有为存储改动启动额外浏览器或替换已安装应用。
- 独立持久化审查通过；已机械覆盖源文件同尺寸修改、增删来源、外部归档变化、保存期间来源变化、另存为失败、损坏 CRC，以及提交后两种归档改写。独立注入磁盘写入失败和提交后校验读取失败，也确认原子提交与重试语义。
