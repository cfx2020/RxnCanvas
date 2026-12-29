<h1 align="center">
  <img src="docs/assets/readme-hero.svg" alt="RxnCanvas — 计算化学反应路径工作台" width="100%">
</h1>

<p align="center">
  <strong>把计算化学结果整理成可编辑的反应路径图。</strong>
</p>

<p align="center">
  <a href="https://github.com/cfx2020/rxncanvas/releases"><img src="https://img.shields.io/badge/Release-Beta-377AD5?style=flat-square&amp;labelColor=25354A" alt="Beta 测试版"></a>
  <a href="#下载与安装"><img src="https://img.shields.io/badge/macOS-Apple_Silicon-377AD5?style=flat-square&amp;labelColor=25354A&amp;logo=apple&amp;logoColor=white" alt="macOS · Apple Silicon"></a>
  <a href="#下载与安装"><img src="https://img.shields.io/badge/Windows-x64-258985?style=flat-square&amp;labelColor=25354A&amp;logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0wIDBoMTF2MTFIMHpNMTMgMGgxMXYxMUgxM3pNMCAxM2gxMXYxMUgwek0xMyAxM2gxMXYxMUgxM3oiLz48L3N2Zz4%3D" alt="Windows · x64"></a>
</p>

<p align="center">
  <a href="https://github.com/cfx2020/rxncanvas/releases"><strong>下载测试版</strong></a> &nbsp;·&nbsp;
  <a href="docs/user/desktop-canvas-workbench.md">使用指南</a> &nbsp;·&nbsp;
  <a href="docs/user/supported-import-formats.md">支持的导入格式</a>
</p>

RxnCanvas 是面向计算化学研究者的本地桌面工作台。导入已有计算输出后，你可以检查分子结构与能量、组装反应路径、比较相对能量和能垒，再导出用于汇报、制图或进一步分析的文件。

RxnCanvas is a local-first computational chemistry reaction pathway editor for Gaussian, ORCA, XYZ, and related calculation outputs. It was formerly known as RxnFlow.

## 视频介绍

https://github.com/user-attachments/assets/c2f8d96a-6d27-4942-a773-6505cb70a2d3

## 下载与安装

当前桌面测试版为 [v0.2.2](https://github.com/cfx2020/RxnCanvas/releases/tag/v0.2.2)。桌面包内置解析引擎，导入、编辑和导出均可离线完成，无需另装 Python 或 Node.js。

| 平台 | 下载 | 安装 |
| --- | --- | --- |
| macOS · Apple Silicon | [DMG](https://github.com/cfx2020/RxnCanvas/releases/download/v0.2.2/RxnCanvas-0.2.2-arm64.dmg) · [ZIP](https://github.com/cfx2020/RxnCanvas/releases/download/v0.2.2/RxnCanvas-0.2.2-arm64-mac.zip) | 打开 DMG 或解压 ZIP，将 `RxnCanvas.app` 拖入「应用程序」。 |
| Windows · x64 | [安装程序](https://github.com/cfx2020/RxnCanvas/releases/download/v0.2.2/RxnCanvas-0.2.2-windows-x64-setup.exe) · [便携版](https://github.com/cfx2020/RxnCanvas/releases/download/v0.2.2/RxnCanvas-0.2.2-windows-x64-portable.exe) | 运行安装程序，或直接启动便携版。 |

macOS 测试版尚未经过 Apple 公证。首次启动如遇系统拦截，请参阅 [macOS 测试版安装说明](docs/user/macos-unsigned-beta.md)。历史版本见 [GitHub Releases](https://github.com/cfx2020/RxnCanvas/releases)。

## 快速上手

1. **建项目并导入。** 在欢迎页选 **New project**，点 **Import files** 导入计算文件。遇到多个候选结构时，核对结构和解析提示后再选用。
2. **连接反应路径。** 把文件或文件组拖到画布，连接反应物、中间体、过渡态与产物。用计量系数登记反应中加入或释放的物种，用 **Set zero** 设置能量零点。
3. **核对能量和结构。** 在 **Table view** 查看绝对或相对能量，用 **Path comparison** 对照反应步骤、能垒和相邻结构。选中节点可回看计算来源、编辑 2D 结构或打开 3D 结构。
4. **保存或导出。** 保存为 `.rxncanvas` 以继续编辑。导出 **PNG** 用于报告，**CDXML** 用于 ChemDraw 编辑，或 **XLSX** 用于整理能量和来源。

工作台可切换气相电子能与溶液相自由能。具体操作见[工作台使用指南](docs/user/desktop-canvas-workbench.md)。

## 文件支持与项目保存

- **计算输出**　实验性支持 Gaussian `.log` / `.out` 和 ORCA `.out`。请在用于研究或报告前核对原始输出的结构、能量、单位与热化学校正。
- **分子坐标**　支持 XYZ 和 ASE extxyz 的基础单帧与多帧坐标，以及可识别的能量信息。解析范围和限制见[支持的导入格式](docs/user/supported-import-formats.md)。
- **项目文件**　`.rxncanvas` 是单个 SQLite 文档，包含画布、解析数据、原始计算文件与图片。复制已保存的文档即可备份或换机继续编辑。分享前请检查随文档一并保存的原始数据。

## 开发与许可

- [从源码运行、调试与打包](docs/dev/desktop-rebuild-verification.md) · [Python 解析环境](docs/dev/python-parser.md) · [项目规格](codestable/spec/index.md)
- [隐私说明](PRIVACY.md) · [软件许可](LICENSE) · [第三方声明](web/legal/THIRD_PARTY_NOTICES.md)
