---
doc_type: dev-guide
slug: project-storage-performance
status: current
summary: 单个大项目的存储基准、压缩数据复用与验证边界
tags: [desktop, performance, persistence]
last_reviewed: 2026-11-21
---

# 单个大项目存储性能

## 当前实现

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

工具只编辑临时副本，分别测量打开、状态与源文件元数据保存、单独写归档和普通小编辑保存。结束后重新打开副本，逐文件核对来源大小与 SHA-256，并检查输入文档 SHA-256 未变化；临时会话随测试清理。

`--scale 2` 复制来源文件及登记数据，不增加图谱节点。各阶段顺序执行；单独写归档使用与当前文档相同的复用信息。原始项目和真实来源文件不进入仓库。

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

相关回归在 `web/electron/project-archive.test.cjs`、`project-documents.test.cjs`、`project-store.test.cjs` 及 `web/scripts/perf-project-storage.test.cjs`。开发测试与桌面 smoke 命令见 [工作台验证](desktop-rebuild-verification.md)。

## 保存回执与状态数据

保存完成后，`useProjectSaving` 解析返回的项目内容，并将已解析的来源元数据交给 `App`；`App` 不再重复解析整份项目。保存期间的后续编辑仍按提交快照核对，迟到回执仍先检查项目生命周期，再回填到原项目。

同一 Ni-fxc 数据在本机 Node/Vite SSR 下，各做 5 次同步采样，比较调用两次 `parseProjectPackage` 与调用一次并共用结果的模型，中位数如下：

| 保存回执解析模型 | 两次解析 | 共用一次解析 |
|---|---:|---:|
| 原规模，154 个来源 | 82.8 ms | 42.0 ms |
| 双倍来源，308 个来源 | 169.8 ms | 93.1 ms |

模块初始化与显式 GC 不计入计时。模型不包含归档、IPC、元数据合并、脏状态计算、React 更新或画布绘制，不能据此推导端到端保存时间或应用总内存下降。双倍样本只复制来源登记数据，不增加图谱节点或原始文件字节。本机脚本与完整报告分别为 `/tmp/rxncanvas-large-project-20261121/profile-project-state.mjs` 和 `project-state-profile.json`，可用 `node --expose-gc /tmp/rxncanvas-large-project-20261121/profile-project-state.mjs` 重跑；脚本固定使用本机 Ni-fxc 路径，未加入仓库。

该样本的 154 个来源摘要坐标预览均与其唯一候选预览相同，单份序列化对象合计 4,957,149 B，约占状态 JSON 的 47%。这只是后续去重的测量依据，本轮没有修改项目格式、候选对应关系或科学数据，也没有引入数据库；不能将本样本的唯一候选关系推广到多候选文件。

保存回执改动通过 132 项工作台与保存相关回归、TypeScript/Vite/bundle budget 构建及独立审查。Ego Lite 验证覆盖真实 Gaussian 夹具导入、保存下载、重开和再次编辑保存，并核对归档内原始来源字节；1440 × 900 与 390 × 844 下检查恢复后的画布。本轮未重新打包或替换已安装应用。

## 归档复用验证

- 532 项 Vitest、28 项脚本测试、105 项 Electron 回归通过；Electron 自带 Node 下 61 项存储与基准定向测试通过。
- TypeScript/Vite/bundle budget、`desktop:smoke` 与本文 frontmatter 校验通过。没有为存储改动启动额外浏览器或替换已安装应用。
- 独立持久化审查通过；已机械覆盖源文件同尺寸修改、增删来源、外部归档变化、保存期间来源变化、另存为失败、损坏 CRC，以及提交后两种归档改写。独立注入磁盘写入失败和提交后校验读取失败，也确认原子提交与重试语义。
