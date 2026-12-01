---
doc_type: architecture
slug: core-platform
status: current
last_reviewed: 2026-11-26
tags: [python, parser, ipc, persistence]
---

# 引擎与项目持久化

## Python 命令与运行方式

`rxncanvas/engine_ipc.py:36` 的 `handle_request()` 接收逐行 JSON，返回结构化结果。现有命令是 `engine.status`、`flow.demo`、`import.preview`、`import.register_selection`、`import.register_all`、`project.validate`、`project.open`、`project.save`。`import.full_file` 是状态返回的能力标记，不是独立命令。

`web/electron/engine-bridge.cjs` 管理最多 3 个可复用 Python 子进程，按行匹配请求和响应，处理超时、崩溃恢复与退出清理。开发模式执行 Python 源码模块；Vite/desktop:dev 通过 `web/scripts/dev-engine.cjs` 准备锁定依赖的环境。打包模式使用资源目录中的 PyInstaller 引擎；macOS 为 `engine/rxncanvas-engine.app`，Windows 为 `engine/rxncanvas-engine/rxncanvas-engine.exe`。macOS 保留完整 bundle 布局、符号链接和资源签名。

`web/electron/engine-runtime.cjs` 按运行时内容指纹在应用数据目录 `engine-runtimes/` 内发布完整副本并复用，不替换已发布目录。相同内容的文件通过对象缓存和硬链接复用，避免更新重复复制依赖，同时避免重建应用覆盖正在运行的解析器。macOS 缓存副本仍是 `.app` bundle，不能退回裸目录布局。

## 解析

`rxncanvas/engine.py:382` 的 `parse_source_file()` 是完整文件入口，512 MiB 为读取上限。缺少原文件、超限或 cclib 失败都返回明确失败信息。

- Gaussian/ORCA 的标准结构、SCF 能量、自由能、basis count 从 cclib 获取；SCF 的 eV 值转换为 Hartree。
- Python 文本解析补充 termination、CPU/elapsed、Gaussian route 和 opt+freq continuation 等应用元数据，并处理 XYZ、extxyz、MAPLE 文本。
- `parse_source_preview()` 是 Python 内部文本解析函数，不是浏览器替代解析器。浏览器通过 `web/scripts/browser-engine.cjs` 上传完整文件调用同一引擎。
- 解析结果包含 candidates、坐标、能量表、parser provenance 和 warnings。候选登记是无状态转换，返回节点所需对象摘要。
- 振动优先使用 cclib 数据，在可识别文本块中补充位移；位移须与同一候选 atomCount 匹配。字段契约在 `web/src/domain/sourceParseTypes.ts`，前端校验在 `web/src/domain/vibrations.ts`。

具体格式保证与限制见[支持格式](../../docs/user/supported-import-formats.md)。测试通过不等同于已验证所有程序版本。

## 项目文档与编辑会话

`.rxncanvas` 是 SQLite 单文件：图谱、来源摘要、候选、原子、振动模式/位移分别存表；`sqlar` 保留原始文件和图片。`project-schema.sql` 固定应用标识、schema 与外键，`project-rows.mjs` 负责领域映射，`project-database.cjs` 负责读写。运行时 `buildProjectPackage()`/`parseProjectPackage()` 的 JSON 是界面快照，不是用户文档内部的存储格式。

`project-documents.cjs` 管理每个窗口的会话与保存队列。打开先核对原路径的哈希和文件身份，复制完整文件到本地工作目录，再以只读连接检查 schema、结构及引用，通过后打开可写工作库。原路径不被长期 SQLite 连接占用，有旁路事务日志的文件拒绝打开。`local-workspace.cjs` 检查真实路径及已知同步根目录，避免工作库因符号链接落进 OneDrive/iCloud。

界面编辑保留在内存，保存冻结本次快照并计算行差异。worker 更新本地工作库后通过 `VACUUM INTO` 生成目标同目录候选；校验、关闭、刷盘并核对目标版本后才替换。只有完整发布成功才更新用户文档目标和已保存基线。本地事务已成功但发布失败时，保留本地修订号，界面仍为已修改，可以重试或另存。替换后刷盘/回执不能确认则明确报告不确定结果。

来源压缩一次，图谱保存不重写未加载详情。来源版本由 id 和 SHA-256 固定；删除后保留会话暂存版本供撤销。来源和图片只在当前保存快照引用时进入文档。后台逐文件检查长度和 SHA-256，并在请求之间让保存、详情和关闭操作先处理。文件损坏显示为项目问题；外部打开会重新校验，输出只读原始副本，不接收外部修改回写。

自动保存默认关闭，仅对已有目标生效，开启后也发布完整快照。“已保存”只表示本机目标已发布，不表示 OneDrive 云端已同步。保存检测到外部修改、删除或事务日志时拒绝覆盖；不提供跨设备合并或无竞态保证。单个桌面文档上限 2 GiB，来源文件上限 512 MiB。

产品不打开 ZIP 项目。`scripts/convert-project-sqlite.cjs` 是显式离线转换工具，校验 ZIP 路径、CRC、大小、来源哈希并生成新文件，拒绝覆盖原文件及已有输出。Python 的目录 JSON 命令仍用于独立引擎工具，产品文档不通过它们读写。

## 浏览器与按需详情

`scripts/browser-projects.cjs` 提供受同源/loopback 限制的创建、上传、详情、保存、下载和关闭接口；不接受用户提供的服务器路径。浏览器与 Electron 共用 SQLite worker、schema 和行映射。浏览器手动下载完整文档，不启用自动保存，上传/下载上限 512 MiB。

`src/app/projectStorage.ts` 保留本地行基线，打开只恢复图谱和摘要；当前画布按需获取坐标，结构对话框与报告导出获取所需坐标/振动位移，图片按需读取。未加载字段不会被图谱保存清空。图片和坐标补载不改变已修改状态；对象字段顺序也不影响保存状态比较。

## 相关验证

- `python3 -m unittest discover`
- 在 `web/`：`npm run test`、`node --test electron/*.test.cjs`、`npm run desktop:smoke`
- 打包后：`npm run desktop:runtime:smoke`

[验证指南](../../docs/dev/desktop-rebuild-verification.md) 区分这些入口及其环境要求。

## 更新记录

- 2026-10-02：同步共享 Python 解析、常驻进程池、source 完整性、ZIP 导入导出与振动保存差异。
