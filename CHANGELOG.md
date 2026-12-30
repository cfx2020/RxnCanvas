# Changelog

All notable user-visible changes are recorded here.

## [Unreleased]

## [0.2.5] - 2026-12-30

- Simplify the welcome screen with New project and Open project buttons that adapt to the window width, and list the supported import formats.
- Explore the workbench on the bilingual product site with zoomable screenshots, light and dark themes, and an inline video.

## [0.2.4] - 2026-12-19

- Restore Command+A, Command+C, Command+X and Command+V when editing node titles and other text fields on macOS.

## [0.2.3] - 2026-12-17

- Parse and store the same source snapshot during desktop imports so metadata-only changes no longer interrupt the import.
- Unlink structure selections in Path Comparison to choose each structure independently. Relink to show the neighbors of the active structure.
- Maximize the comparison panel to view two or three structures side by side, with 2D drawings above their 3D models.
- Match exported PNG layouts to Path Comparison and link relative energies to absolute values with Excel formulas.

## [0.2.2] - 2026-12-15

- Align barrier arrows with transition state names in Path Comparison and keep barrier values clear of sloping reaction paths.
- Show consistent gas/solution file pairing indicators in the source list and on canvas nodes.
- Distinguish gas and solution free energies in node summaries and energy tables. Missing solution values stay blank, including on reference nodes.

## [0.2.1] - 2026-12-06

- Allow each disconnected reaction path to use its own energy zero while keeping a single zero within each connected path.
- Add project-list expand/collapse transitions, shared context menus and confirmation before removing projects or canvases.
- Show numeric barrier labels and use narrower default sidebars to leave more room for the canvas.
- Remove the unsupported trajectory-output parser and its dedicated UI, fixtures and documentation paths. Generic XYZ/extxyz import remains available.
- Move current specifications, reusable notes and YAML tools into the CodeStable Lite `codestable/` structure.

## [0.2.0] - 2026-12-06

- Save projects as single-file SQLite documents containing source files, images and structured graph data, with new documents defaulting to `Documents/rxncanvas`.
- Redesign the workbench, sidebars, canvas tabs, energy table, settings and welcome screen around shared controls.
- Share the floating toolbar between Canvas and Path Comparison, with workspace maximization and independent annotation editing histories.
- Updated vulnerable npm dependencies, including Electron and Vitest; release CI now audits the full dependency tree and runs Electron regression tests.
- Shared full-file Python parsing for browser development and Electron.
- Repeatable parser, bundle and browser performance budgets.
- Corrected canvas wheel pan direction.

## [0.1.0-beta.12] - 2026-09-19

- Published macOS arm64 DMG/ZIP and Windows x64 setup/portable artifacts with unified checksums and a release manifest.
- Passed macOS packaged runtime and Windows install/launch/uninstall CI checks.
- macOS artifacts use ad-hoc signing and are not notarized.

## Initial desktop baseline - 2026-07-10

This records the development baseline, not a stable release.

### Added

- Local workspace folders with project/source/export manifests and checksums.
- Multi-canvas reaction graph editing, annotations and project archive import/export.
- Gaussian, ORCA and XYZ/extxyz import paths.
- 2D editing, 3D structure inspection, primary vibration playback and PNG/CDXML/XLSX exports.
- Reproducible bundled Python/cclib engine dependency lock.

### Security

- Removed stored project SVG from the active schema so project content cannot inject executable SVG into the renderer.
- Added renderer CSP, navigation/new-window guards and packaged macOS network/privacy hardening.
- Added project, source, image and archive resource limits.

### Fixed

- Text and image canvas annotations now survive save, autosave, archive export and project restore.
- `.rxncanvas.zip` archives can be imported into a new workspace.
- Release version and artifact lookup no longer use `0.0.0` hard-coded paths.

### Packaging

- Reduced macOS application size by keeping renderer-only dependencies out of the Electron runtime dependency tree.
- Added production npm dependency audit (`--omit=dev`) and locked Python dependency audit to release CI.
