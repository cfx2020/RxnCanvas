const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const fsSync = require("node:fs")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")
const { performance } = require("node:perf_hooks")
const { parseArgs } = require("node:util")
const { ProjectDocuments } = require("../electron/project-documents.cjs")
const { decodeOverview, sourceRows } = require("../shared/project-rows.mjs")

async function sha256(filePath) {
  const digest = crypto.createHash("sha256")
  for await (const chunk of fsSync.createReadStream(filePath)) digest.update(chunk)
  return digest.digest("hex")
}

async function sourceInventory(documents, opened) {
  const sources = []
  for (const source of opened.overview.sources) {
    const original = await documents.request(opened.projectId, "materialize", { sourceId: source.id, sha256: source.sha256 })
    assert.equal(await sha256(original.filePath), source.sha256)
    sources.push({ id: source.id, bytes: source.byte_size, sha256: source.sha256 })
  }
  return sources.sort((a, b) => a.id.localeCompare(b.id))
}

async function measure(operation) {
  const before = process.memoryUsage()
  let sampledPeakRssBytes = before.rss
  const sampler = setInterval(() => { sampledPeakRssBytes = Math.max(sampledPeakRssBytes, process.memoryUsage().rss) }, 5)
  const cpu = process.cpuUsage()
  const started = performance.now()
  try {
    const value = await operation()
    const elapsedMs = performance.now() - started
    const cpuUsed = process.cpuUsage(cpu)
    const after = process.memoryUsage()
    return { value, metrics: {
      elapsedMs, cpuUserMs: cpuUsed.user / 1000, cpuSystemMs: cpuUsed.system / 1000,
      rssStartBytes: before.rss, rssEndBytes: after.rss,
      sampledPeakRssBytes: Math.max(sampledPeakRssBytes, after.rss),
      heapUsedStartBytes: before.heapUsed, heapUsedEndBytes: after.heapUsed,
    } }
  } finally {
    clearInterval(sampler)
  }
}

async function assertSeparateOutput(projectPath, outputPath) {
  if (!outputPath) return
  const source = await fs.stat(projectPath)
  const output = await fs.stat(outputPath).catch((error) => {
    if (error.code !== "ENOENT") throw error
    return null
  })
  assert.ok(path.resolve(projectPath) !== path.resolve(outputPath)
    && !(output && output.dev === source.dev && output.ino === source.ino), "The report must not overwrite the input project")
}

async function runBenchmark({ projectPath, samples = 3, scale = 1, outputPath }) {
  assert.ok(Number.isInteger(samples) && samples >= 1 && samples <= 10, "samples must be 1..10")
  assert.ok(Number.isInteger(scale) && scale >= 1 && scale <= 4, "scale must be 1..4")
  projectPath = path.resolve(projectPath)
  await assertSeparateOutput(projectPath, outputPath)
  const originalSha256 = await sha256(projectPath)
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-perf-storage-"))
  const documents = new ProjectDocuments(path.join(root, "session"))
  let preparation
  try {
    const fixturePath = path.join(root, "fixture.rxncanvas")
    await fs.copyFile(projectPath, fixturePath)
    let opened = await measure(() => documents.open(fixturePath))
    let current = opened.value
    let revision = 0
    let sources = current.overview.sources.map(s => ({ id: s.id, sha256: s.sha256, position: s.position }))
    if (scale > 1) {
      const prepared = await measure(async () => {
        const details = await documents.request(current.projectId, "details", { sources, parts: ["atoms", "modes", "displacements"] })
        const project = decodeOverview(current.overview, current.projectId, details)
        for (let copy = 2; copy <= scale; copy++) for (const file of project.files) {
          const original = await documents.request(current.projectId, "materialize", { sourceId: file.id, sha256: file.checksum.slice(7) })
          const pending = await documents.request(current.projectId, "stageBytes", { filePath: original.filePath })
          const duplicate = { ...file, id: file.id + "-perf-" + copy }
          await documents.request(current.projectId, "stageRows", { token: pending.token, rows: sourceRows(duplicate).rows })
          sources.push({ id: duplicate.id, sha256: pending.checksum.slice(7), position: sources.length })
        }
        const result = await documents.save(current.projectId, { tables: {}, sources, images: [] }, revision)
        assert.equal(result.error, undefined)
        await documents.forget(current.projectId)
      })
      preparation = prepared.metrics
      opened = await measure(() => documents.open(fixturePath))
      current = opened.value
      revision = 0
    }
    const originalSources = await sourceInventory(documents, current)
    const runs = []
    for (let sample = 1; sample <= samples; sample++) {
      const row = { ...current.overview.project, label: current.overview.project.label + " [sample " + sample + "]" }
      const saved = await measure(() => documents.save(current.projectId, { tables: { project: { upsert: [row], delete: [] } }, sources, images: [] }, revision))
      assert.equal(saved.value.error, undefined)
      revision = saved.value.revision
      current.overview.project = row
      runs.push({ sample, documentSave: saved.metrics })
    }
    await documents.forget(current.projectId)
    const reopened = await documents.open(fixturePath)
    assert.deepEqual(reopened.overview, current.overview)
    const savedSources = await sourceInventory(documents, reopened)
    assert.deepEqual(savedSources, originalSources)
    const report = {
      benchmark: "sqlite-project-storage", generatedAt: new Date().toISOString(), platform: process.platform, node: process.version,
      projectPath, samples, scale, inputDocumentBytes: (await fs.stat(projectPath)).size,
      fixtureDocumentBytes: (await fs.stat(fixturePath)).size, overviewBytes: Buffer.byteLength(JSON.stringify(current.overview)),
      canvasCount: current.overview.canvases.length, sourceCount: sources.length, nodeCount: current.overview.nodes.length,
      open: opened.metrics, preparation, runs,
      verification: { originalSourceCount: savedSources.length, sourceBytes: savedSources.reduce((sum, source) => sum + source.bytes, 0), exactSourceBytesPreserved: true },
      notes: ["Complete local copy and complete snapshot publication, including target version hashing.", "Storage only; renderer, OneDrive upload and cloud-only hydration are excluded.", "Filesystem caches are not flushed. RSS is sampled and includes this process and its worker."],
    }
    const afterSha256 = await sha256(projectPath)
    assert.equal(afterSha256, originalSha256, "The original input document changed")
    report.verification.originalDocumentSha256 = originalSha256
    report.verification.originalDocumentUnchanged = true
    if (outputPath) {
      await assertSeparateOutput(projectPath, outputPath)
      await fs.mkdir(path.dirname(path.resolve(outputPath)), { recursive: true })
      await fs.writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`)
    }
    return report
  } finally {
    await documents.dispose()
    await fs.rm(root, { recursive: true, force: true })
    assert.equal(await sha256(projectPath), originalSha256, "The original input document changed")
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    project: { type: "string" }, samples: { type: "string", default: "3" }, scale: { type: "string", default: "1" },
    output: { type: "string" }, help: { type: "boolean" },
  } })
  if (values.help) {
    console.log("Measure isolated SQLite copying, complete snapshot saves and original-byte preservation.\nUsage: node scripts/perf-project-storage.cjs --project /path/to/Study.rxncanvas [--samples 3] [--scale 1|2] [--output /path/to/report.json]\nThe original project is never edited. Scale duplicates source files, not the chemical graph. All source bytes and the original document hash are verified after saving.")
    return
  }
  assert.ok(values.project, "--project is required")
  console.log(JSON.stringify(await runBenchmark({ projectPath: values.project, samples: Number(values.samples), scale: Number(values.scale), outputPath: values.output }), null, 2))
}

if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1 })

module.exports = { runBenchmark }
