const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const fsSync = require("node:fs")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")
const { performance } = require("node:perf_hooks")
const { parseArgs } = require("node:util")
const { ProjectDocuments } = require("../electron/project-documents.cjs")
const { exportProjectWorkspaceArchive, saveProjectContent } = require("../electron/project-store.cjs")

async function sha256(filePath) {
  const digest = crypto.createHash("sha256")
  for await (const chunk of fsSync.createReadStream(filePath)) digest.update(chunk)
  return digest.digest("hex")
}

async function sourceInventory(directory, project) {
  const sources = []
  for (const file of project.files) {
    assert.equal(typeof file.storedPath, "string", `No original source for ${file.name}`)
    const sourcePath = path.resolve(directory, file.storedPath)
    assert.ok(sourcePath.startsWith(`${path.resolve(directory)}${path.sep}`), "Unsafe benchmark source path")
    sources.push({ id: file.id, storedPath: file.storedPath, bytes: (await fs.stat(sourcePath)).size, sha256: await sha256(sourcePath) })
  }
  return sources.sort((left, right) => left.id.localeCompare(right.id))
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

async function scaleProjectSources(directory, content, scale) {
  const project = JSON.parse(content)
  const originalFiles = [...project.files]
  for (let copy = 2; copy <= scale; copy++) {
    for (const file of originalFiles) {
      const storedPath = `sources/perf-${copy}-${path.posix.basename(file.storedPath)}`
      await fs.copyFile(path.join(directory, file.storedPath), path.join(directory, storedPath))
      const { sourcePath: _sourcePath, ...original } = file
      project.files.push({ ...original, id: `${file.id}-perf-${copy}`, storedPath })
    }
  }
  return JSON.stringify(project)
}

function editedContent(content, suffix) {
  const project = JSON.parse(content)
  project.project.label = `${project.project.label} ${suffix}`
  return JSON.stringify(project)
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
    if (scale > 1) {
      const builder = new ProjectDocuments(path.join(root, "preparation"))
      try {
        const opened = await builder.open(fixturePath)
        const content = await scaleProjectSources(opened.projectDirectory, opened.content, scale)
        preparation = (await measure(() => builder.save(content))).metrics
      } finally {
        await builder.dispose()
      }
    }
    const opened = await measure(() => documents.open(fixturePath))
    let content = opened.value.content
    const projectDirectory = opened.value.projectDirectory
    const project = JSON.parse(content)
    const originalSources = await sourceInventory(projectDirectory, project)
    const runs = []
    for (let sample = 1; sample <= samples; sample++) {
      const nextContent = editedContent(content, `[storage sample ${sample}]`)
      const metadata = await measure(() => saveProjectContent(projectDirectory, nextContent))
      const archive = await measure(() => exportProjectWorkspaceArchive(projectDirectory, path.join(root, "archive-only.rxncanvas"), {
        archive: documents.get(project.project.id).archive, requireSources: true,
      }))
      const saved = await measure(() => documents.save(editedContent(metadata.value.content, "[ordinary save]")))
      content = saved.value.content
      runs.push({ sample, metadataSave: metadata.metrics, archiveWrite: archive.metrics, documentSave: saved.metrics })
    }
    const reader = new ProjectDocuments(path.join(root, "verification"))
    let verification
    try {
      const reopened = await reader.open(fixturePath)
      const savedProject = JSON.parse(reopened.content)
      assert.equal(savedProject.project.label, JSON.parse(content).project.label)
      const savedSources = await sourceInventory(reopened.projectDirectory, savedProject)
      assert.deepEqual(savedSources, originalSources, "Saving must preserve every original source byte")
      verification = { originalSourceCount: savedSources.length, sourceBytes: savedSources.reduce((sum, source) => sum + source.bytes, 0), exactSourceBytesPreserved: true }
    } finally {
      await reader.dispose()
    }
    const report = {
      benchmark: "project-storage", generatedAt: new Date().toISOString(), platform: process.platform, node: process.version,
      projectPath, samples, scale, inputArchiveBytes: (await fs.stat(projectPath)).size,
      fixtureArchiveBytes: (await fs.stat(fixturePath)).size, stateBytes: Buffer.byteLength(content),
      canvasCount: project.canvases?.length ?? 1, sourceCount: project.files.length,
      nodeCount: (project.canvases ?? [{ nodes: project.nodes }]).reduce((sum, canvas) => sum + (canvas.nodes?.length ?? 0), 0),
      open: opened.metrics, preparation, runs, verification,
      notes: ["Storage only: excludes renderer serialization, chemistry parsing, and drawing.", "Open uses a fresh editing session; filesystem caches are not flushed.", "Archive-only writes use the current production archive reuse descriptor.", "RSS is process-wide; sampled peaks can miss short synchronous spikes. CPU includes process work during each measured stage.", "Scaled runs include fixture preparation allocations in process memory and do not represent cold-start footprint.", "Metadata and archive stages precede each ordinary save; source fingerprints can be evicted when the production cache is full."],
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
    console.log("Measure isolated project opening, metadata persistence, ZIP writing, and ordinary saves.\nUsage: node scripts/perf-project-storage.cjs --project /path/to/Study.rxncanvas [--samples 3] [--scale 1|2] [--output /path/to/report.json]\nThe original project is never edited. Scale duplicates source files, not the chemical graph. All source bytes and the original document hash are verified after saving.")
    return
  }
  assert.ok(values.project, "--project is required")
  console.log(JSON.stringify(await runBenchmark({ projectPath: values.project, samples: Number(values.samples), scale: Number(values.scale), outputPath: values.output }), null, 2))
}

if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1 })

module.exports = { runBenchmark }
