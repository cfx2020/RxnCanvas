# CodeStable Attention

- 本项目的 CodeStable 根目录是 `.codestable/`。
- 当前项目尚未发布正式版，不需要兼容旧版本、旧 UI、旧数据或旧设计；以用户最新表述为准，必要时可以做破坏性更改、删除旧实现或重构既有方案。
- Web 工作台预览必须从 `web/` 目录运行 `npm run dev`，再打开 `http://127.0.0.1:5173/`。
- 涉及前端视觉、画布交互、图谱编辑或报告预览的改动，必须用浏览器验证。
- Electron startup restore / recent project payload 是 one-shot；React 侧用稳定 effect + latest handler ref 处理，不要把恢复调用绑在会频繁重建的 callback dependency 上。

- 当前能力以 `.codestable/architecture/ARCHITECTURE.md`、`docs/dev/release-scope-boundary.md` 和代码为准；已完成 feature/issue 记录只证明当次变更，不能当作新需求或当前测试命令。
- 浏览器与 Electron 都通过 Python/cclib 解析完整文件；开发态运行 Python 源码，打包态使用 bundled engine。当前没有 TypeScript source parser。
- 新样式文件必须声明 @layer：用 `@layer components { ... }` 包住，或在导入处写 `layer(...)`，不写不分层的样式。层顺序是 `theme, base, workbench, components, utilities`；不分层的普通声明会压过所有分层规则（见 `compound/2026-12-01-learning-unlayered-important-css-effective-values.md`）。
