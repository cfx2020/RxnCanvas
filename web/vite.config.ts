import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import { normalizePath, type Plugin } from "vite"
import { defineConfig } from "vitest/config"

const require = createRequire(import.meta.url)
const threeDMolEntry = normalizePath(require.resolve("3dmol/build/3Dmol.es6.js"))

function functionOnly3DMol(): Plugin {
  const printer = ts.createPrinter({ removeComments: true })
  const expected = ts.createSourceFile("3dmol-callback.js",
    'if (callback && typeof callback === "string") { callback = eval("(" + callback + ")"); }',
    ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  const expectedBranch = printer.printNode(ts.EmitHint.Unspecified, expected.statements[0], expected)

  return {
    name: "rxncanvas-3dmol-function-callbacks",
    enforce: "pre",
    transform(code, id) {
      if (id.split("?")[0] !== threeDMolEntry) return
      const source = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
      const findStringCallbacks = (node: ts.Node): ts.IfStatement | undefined => {
        if (ts.isFunctionDeclaration(node) && node.name?.text === "makeFunction") {
          const first = node.body?.statements[0]
          if (!first || !ts.isIfStatement(first)
            || printer.printNode(ts.EmitHint.Unspecified, first, source) !== expectedBranch) {
            this.error("Unrecognized 3Dmol string callback implementation")
          }
          return first
        }
        return ts.forEachChild(node, findStringCallbacks)
      }
      const branch = findStringCallbacks(source)
      if (!branch) this.error("3Dmol callback implementation not found")
      // Python's serialized callbacks are outside the workbench's function-only API.
      return { code: code.slice(0, branch.getFullStart()) + code.slice(branch.end), map: null }
    },
  }
}

function browserEngine(): Plugin {
  const { createBrowserEngineMiddleware } = require("./scripts/browser-engine.cjs")
  const { createBrowserProjectMiddleware } = require("./scripts/browser-projects.cjs")
  const { prepareDevEngine } = require("./scripts/dev-engine.cjs")
  const { shutdownEngineWorkers } = require("./electron/engine-bridge.cjs")
  return {
    name: "rxncanvas-python-engine",
    configureServer(server) {
      prepareDevEngine()
      server.middlewares.use(createBrowserEngineMiddleware())
      const projects = createBrowserProjectMiddleware()
      server.middlewares.use(projects)
      server.httpServer?.once("close", () => { void projects.dispose() })
      server.httpServer?.once("close", () => void shutdownEngineWorkers())
    },
    configurePreviewServer(server) {
      prepareDevEngine()
      server.middlewares.use(createBrowserEngineMiddleware())
      const projects = createBrowserProjectMiddleware()
      server.middlewares.use(projects)
      server.httpServer?.once("close", () => { void projects.dispose() })
      server.httpServer.once("close", () => void shutdownEngineWorkers())
    },
  }
}

export default defineConfig(({ mode }) => {
  const nodeEnv = mode === "production" ? "production" : "development"
  const profiling = process.env.VITE_PROFILE_REACT === "1"

  return {
    base: "./",
    plugins: [react(), tailwindcss(), functionOnly3DMol(), ...(mode === "test" ? [] : [browserEngine()])],
    resolve: {
      alias: [
        { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
        { find: /^3dmol$/, replacement: threeDMolEntry },
        ...(profiling ? [{ find: "react-dom/client", replacement: "react-dom/profiling" }] : []),
      ],
    },
    optimizeDeps: { exclude: ["3dmol"] },
    define: {
      global: "globalThis",
      "process.env.NODE_ENV": JSON.stringify(nodeEnv),
      "process.env": JSON.stringify({ NODE_ENV: nodeEnv }),
    },
    build: {
      manifest: true,
      chunkSizeWarningLimit: 17_000,
      modulePreload: {
        resolveDependencies(filename, deps) {
          if (filename.startsWith("KetcherEditorHost-")) return deps
          return deps.filter((dep) => !dep.includes("ketcher-vendor"))
        },
      },
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("/node_modules/lodash/")) return "lodash-vendor"
          },
        },
      },
    },
    test: {
      environment: "jsdom",
      exclude: [
        "**/node_modules/**",
        "**/.indigo-build/**",
        "**/dist/**",
        "**/e2e/**",
        "**/electron/**/*.test.cjs",
        "**/scripts/**/*.test.cjs",
      ],
      globals: true,
      setupFiles: ["./src/test/setup.ts"],
    },
  }
})
