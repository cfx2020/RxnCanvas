# RxnCanvas Indigo patch

The application uses a rebuilt Ketcher standalone package so the editor's inline
WASM runtime and the non-rendering WASM worker contain the same Indigo fixes.

- Indigo 1.43.0: `cef4a114566e1c0d1d9909768954c3d73f656319`.
- Ketcher 3.15.0: `c9ec64c2151ef36b2b10863e6a243b87cd1b7d12`.
- Emscripten 3.1.60, from the SDK revision pinned in `scripts/build-indigo.cjs`.

`indigo-1.43.0.patch` fixes the selected outline intersection and rejects edge
adjustments that would produce invalid coordinates or leave the edge unchanged.
`layout-outline.test.cpp` covers both intersection scan orders, zero-length
edges, stalled adjustments, and an ordinary adjustment.

`ketcher-3.15.0.patch` runs CommonJS conversion before Node polyfill injection.
Otherwise the injected ES imports hide the generated Indigo factory's CommonJS
default export from the inline-worker build.

Rebuild on macOS or Linux from `web/`:

```bash
npm run indigo:build
npm install --save-dev ./vendor/ketcher-standalone-3.15.0-rxncanvas.tgz
```

The build first runs the native core tests, then the upstream WASM package
tests, and rebuilds Ketcher. Source, SDK, and tool caches stay in the ignored
`.indigo-build/` directory. The resulting WASM package is platform-independent;
ordinary Web and Electron builds install the checked-in package without a native
toolchain.

`vendor/indigo-build.json` records revisions and SHA-256 hashes for both patches,
regression tests, archive, editor entry, and WASM assets. Keep it together with
the rebuilt archive and updated npm lockfile. Do not replace only an npm-cache
file or an installed application's WASM file.

The regular test command checks this provenance against the installed package.
If downloads require a proxy, supply standard proxy environment variables for
the build command; the script does not change system network settings.
