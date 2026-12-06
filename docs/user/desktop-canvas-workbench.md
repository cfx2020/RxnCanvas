---
doc_type: user-guide
slug: desktop-canvas-workbench
status: current
summary: 当前桌面工作台的项目、导入、图谱编辑和导出操作
tags: [desktop, canvas, local-first]
last_reviewed: 2026-12-06
---

# 使用 RxnCanvas 工作台

RxnCanvas 用于把已有计算输出整理成反应图谱和报告。

## 项目与文件

新建项目先在当前窗口创建未保存文档。使用 Open Project 打开 `.rxncanvas` 文件即可继续编辑；最近项目和启动恢复会重新打开这些文档。Delete project 经确认后移除当前工作台中的项目，保留磁盘上的已保存文档。

通过导入入口、项目菜单或文件拖放导入 Gaussian、ORCA、XYZ/extxyz 文件。完整原文件交给 Python 解析，原始字节随项目保存在 SQLite 文档中；导入中显示进度，多个候选结构需要选择后登记。解析失败会显示问题。格式边界见[支持格式](supported-import-formats.md)。

Files 区支持搜索、筛选、排序、单选、多选和范围选择。匹配的 gas/sol 文件成组显示；把文件组拖到画布可在落点创建节点。读取内嵌原文件时检查完整性，Source 面板可显示其解析信息。

## 多画布与编辑

同一项目可以创建多个画布，支持切换、重命名、关闭/重新打开和删除。文件列表由项目共享，图谱、标注、视口和选择属于各自画布。

使用选择工具框选节点，平移工具或普通滚轮移动画布。向下滚时画布内容向上移动；Ctrl/Meta 滚轮或触控板缩放手势以指针为中心缩放。右下角缩放与复位控件用于定位图谱，100% 时隐藏小地图。工具条的 Maximize workspace 收起两侧面板，再次点击恢复布局。

节点可拖动、复制粘贴和通过上下文菜单改名、设置零点及系数。使用连接锚点表达路径、加入和释放物种；能垒连接用于显示能量差。文字工具和图片插入可添加画布标注。

撤销/重做支持常见编辑。删除选择使用上下文菜单或 Delete/Backspace；在输入框里按快捷键不会删除画布内容。`Cmd/Ctrl+K` 打开命令面板，可搜索已有工具、视图和项目动作。

## 能量、结构与设置

工具条在 ΔEgas 与 ΔGsol 之间切换；Settings 中选择输出单位和系统/浅色/深色外观。零点、系数以及显式反应步骤共同决定相对能量，Node 面板显示相应表达式。彼此独立的路径可分别设置零点，同一相连路径保留一个零点。

Table view 提供 Absolute/Relative 表格，包含可用的 Egas、Ggas、Ggas+1M、Esol、Gsol、basis count 等；没有解析结果的字段显示缺失值。

选择节点后用 `Open structure` 检查结构。2D 可用 Ketcher 编辑或重置；3D 支持旋转查看、原子编号、键长/键角/二面角量测，以及有位移数据时播放默认振动模式。过渡态应核对所播放模式与原始计算结果一致。

Settings 可指定 Gaussian 文件与其他文本 source 的外部打开应用。路径保存在本机，不随项目分享。

## 保存、分享与报告

`.rxncanvas` 是单个 SQLite 项目文件，保存全部画布、解析数据，以及原始计算文件和图片。将保存完成的文件复制到另一台电脑并用 RxnCanvas 打开，即可继续编辑。旧 ZIP 项目需先用[独立转换工具](../dev/sqlite-storage-verification.md)生成新文档。

`Cmd/Ctrl+S` 保存当前文档；新文档首次保存时选择 `.rxncanvas` 路径。`Cmd/Ctrl+Shift+S` 执行 Save As，写出完整项目并将后续编辑切换到新文件。Settings → Saving 中的自动保存默认关闭；开启后仅在文档首次保存到文件后生效。关闭窗口或从侧栏移除有未保存改动的项目时，可选择 Save、Don’t Save 或 Cancel。

报告仍通过 PNG、CDXML 和 XLSX 导出。PNG/CDXML 表达反应能量图；XLSX 包含绝对/相对能量表、导入文件和元数据。CDXML 可在 ChemDraw 中继续编辑。

## 浏览器开发预览

在仓库 `web/` 运行 `npm run dev`，打开 `http://127.0.0.1:5173/`。浏览器将完整 File bytes 交给本机 Python 服务解析；手动 Save 会下载完整 `.rxncanvas` 文档，重新打开时选择该文件。浏览器模式不提供自动保存，也不能按本地绝对路径重新打开原文件。首次准备 Python 依赖需要网络，详见[开发指南](../dev/python-parser.md)。
