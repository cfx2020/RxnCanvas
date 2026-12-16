const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const { readFileSync } = require("node:fs")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")
const { ProjectDocuments } = require("./project-documents.cjs")
const { statIdentity } = require("./project-publication.cjs")
const { snapshotSource } = require("./source-snapshot.cjs")
const { initialChanges } = require("./test-fixtures/project.cjs")

const mainSource = readFileSync(path.join(__dirname, "main.cjs"), "utf8")

function mainFunction(name) {
  const source = mainSource.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}(?=\\n|$)`))?.[0]
  assert.ok(source, `${name} missing`)
  return source
}

async function setup(t, runEngineRequest) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-import-test-"))
  const documents = new ProjectDocuments(path.join(root, "sessions"))
  t.after(async () => { await documents.dispose(); await fs.rm(root, { recursive: true, force: true }) })
  const { projectDirectory } = await documents.create("study", initialChanges())
  const functions = [
    "importProjectSourceFiles", "parsedImportSourceFilePayloads", "registerSourceImportRequests",
    "isLatestSourceImportRequest", "supersededImportSourceFilePayload", "desktopImportParseRejection",
    "importSourceFilePayload", "importSourceFileRendererPayload",
    "invalidEngineInput", "isSafeProjectRelativePath",
  ].map(mainFunction).join("\n")
  const importHandler = mainSource.match(/ipcMain\.handle\("rxncanvas:import-source-files", \(_event, payload\) => \{[\s\S]*?\n\}\)/)[0]
  const forgetHandler = mainSource.match(/ipcMain\.handle\("rxncanvas:forget-project", async \(_event, payload\) => \{[\s\S]*?\n\}\)/)[0]
  const closedHandler = mainSource.match(/window\.on\("closed", \(\) => \{[\s\S]*?\n  \}\)/)[0]
  const rejectionCodes = mainSource.slice(mainSource.indexOf("const sourceParsePendingWarningCodes"), mainSource.indexOf("const latestSourceImportGenerationByKey"))
  const handlers = new Map()
  new Function("fs", "path", "snapshotSource", "projectDocuments", "runEngineRequest", "ipcMain", "window", `
    ${rejectionCodes}
    const latestSourceImportGenerationByKey = new Map()
    let sourceImportGeneration = 0
    const projectImportJobs = new Map()
    let currentProjectId = "study"
    const invalidateProjectLifecycle = () => {}
    const forgetRecentProject = async () => {}
    const documents = projectDocuments
    ${functions}
    ${importHandler}
    ${forgetHandler}
    ${closedHandler}
  `)(fs, path, snapshotSource, documents, runEngineRequest,
    { handle: (channel, handler) => handlers.set(channel, handler) },
    { on: (event, handler) => handlers.set(event, handler) })
  return {
    root, documents, projectDirectory,
    import: files => handlers.get("rxncanvas:import-source-files")(null, { projectId: "study", files }),
    forget: () => handlers.get("rxncanvas:forget-project")(null, { projectId: "study" }),
    close: () => handlers.get("closed")(),
    snapshots: async () => (await fs.readdir(projectDirectory)).filter(name => name.startsWith("import-")),
  }
}

function source(filePath, id = "source") {
  return { id, name: path.basename(filePath), sourcePath: filePath, size: 0, preview: "" }
}

function parsed(request) {
  return { ok: true, data: { files: request.files.map(file => ({ name: file.name, parse: { parsed: true, warnings: [] } })) } }
}

function afterSourceRead(t, sourcePath, mutate) {
  const open = fs.open
  t.mock.method(fs, "open", async (filePath, ...args) => {
    const handle = await open(filePath, ...args)
    if (filePath !== sourcePath) return handle
    return {
      stat: options => handle.stat(options),
      close: () => handle.close(),
      readFile: async () => {
        const bytes = await handle.readFile()
        await mutate()
        return bytes
      },
    }
  })
}

test("source snapshots accept metadata-only first-read changes and retain the original filename", async t => {
  const f = await setup(t, async () => { throw new Error("unused") })
  const sourcePath = path.join(f.root, "TS1-R.log")
  const target = path.join(f.projectDirectory, "frozen", "TS1-R.log")
  const bytes = Buffer.from("downloaded output\r\n\0", "utf8")
  await fs.writeFile(sourcePath, bytes, { mode: 0o600 })
  afterSourceRead(t, sourcePath, () => fs.chmod(sourcePath, 0o640))
  const frozen = await snapshotSource(sourcePath, target)
  assert.deepEqual(await fs.readFile(target), bytes)
  assert.equal(frozen.size, bytes.length)
  assert.equal(frozen.identity, statIdentity(await fs.stat(target, { bigint: true })))
})

test("source snapshots reject content changes during capture, including an equal-size atomic replacement", async t => {
  for (const mutation of ["overwrite", "replace", "grow", "verification"]) {
    await t.test(mutation, async t => {
      const f = await setup(t, async () => { throw new Error("unstable source must not reach parser") })
      const sourcePath = path.join(f.root, "TS1-R.log")
      await fs.writeFile(sourcePath, "before")
      if (mutation === "verification") {
        const readFile = fs.readFile
        t.mock.method(fs, "readFile", async (filePath, ...args) => {
          const bytes = await readFile(filePath, ...args)
          if (filePath === sourcePath) await fs.writeFile(sourcePath, "after!")
          return bytes
        })
      }
      afterSourceRead(t, sourcePath, async () => {
        if (mutation === "verification") {
          await fs.chmod(sourcePath, 0o640)
        } else if (mutation === "replace") {
          const replacement = path.join(f.root, "replacement.log")
          await fs.writeFile(replacement, "after!")
          await fs.rename(replacement, sourcePath)
        } else {
          await fs.writeFile(sourcePath, mutation === "grow" ? "more content" : "after!")
        }
      })
      const result = await f.import([source(sourcePath)])
      assert.equal(result.data.files[0].error.code, "source_materialize_failed")
      assert.match(result.data.files[0].error.message, /changed while importing/)
      assert.deepEqual(await f.snapshots(), [])
    })
  }
})

test("parser and database stage use one frozen version when the external original changes or disappears", async t => {
  for (const mutation of ["metadata", "overwrite", "replace", "delete"]) {
    await t.test(mutation, async t => {
      let sourcePath
      let parsedBytes
      let parsePath
      const f = await setup(t, async request => {
        const file = request.files[0]
        parsePath = file.sourcePath
        assert.equal(request.command, "import.preview")
        assert.equal(file.name, "TS1-R.log")
        assert.equal(path.basename(parsePath), "TS1-R.log")
        assert.notEqual(parsePath, sourcePath)
        if (mutation === "metadata") await fs.chmod(sourcePath, 0o640)
        if (mutation === "overwrite") await fs.writeFile(sourcePath, "different version")
        if (mutation === "replace") {
          const replacement = path.join(f.root, "replacement.log")
          await fs.writeFile(replacement, "replacement version")
          await fs.rename(replacement, sourcePath)
        }
        if (mutation === "delete") await fs.rm(sourcePath)
        parsedBytes = await fs.readFile(parsePath)
        return parsed(request)
      })
      sourcePath = path.join(f.root, "TS1-R.log")
      const original = Buffer.from([0, 255, 13, 10, 65, 66, 67])
      await fs.writeFile(sourcePath, original, { mode: 0o600 })
      const [file] = (await f.import([source(sourcePath)])).data.files
      assert.equal(file.error, undefined)
      assert.equal(file.size, original.length)
      assert.equal(file.checksum, `sha256:${crypto.createHash("sha256").update(original).digest("hex")}`)
      assert.equal(file.parseChecksum, file.checksum)
      assert.equal(typeof file.storageToken, "string")
      assert.deepEqual(parsedBytes, original)
      assert.equal(file.sourcePath, undefined)
      assert.equal(file.parseSourcePath, undefined)
      const stagePath = path.join(f.projectDirectory, `pending-${file.storageToken}`)
      assert.deepEqual(await fs.readFile(stagePath), original)
      await assert.rejects(fs.stat(parsePath), { code: "ENOENT" })
      assert.deepEqual(await f.snapshots(), [])
    })
  }
})

test("missing sources fail per file while duplicate basenames retain separate frozen bytes", async t => {
  let received
  const f = await setup(t, async request => {
    received = request.files
    assert.equal(received.length, 2)
    assert.notEqual(received[0].sourcePath, received[1].sourcePath)
    assert.deepEqual(await Promise.all(received.map(file => fs.readFile(file.sourcePath, "utf8"))), ["first", "second"])
    return parsed(request)
  })
  const first = path.join(f.root, "first", "TS1-R.log")
  const second = path.join(f.root, "second", "TS1-R.log")
  await fs.mkdir(path.dirname(first))
  await fs.mkdir(path.dirname(second))
  await fs.writeFile(first, "first")
  await fs.writeFile(second, "second")
  const results = (await f.import([
    source(path.join(f.root, "missing.log"), "missing"),
    source(first, "first"), source(second, "second"),
  ])).data.files
  assert.equal(results[0].error.code, "source_materialize_failed")
  assert.equal(results[1].error.code, "source_import_superseded")
  assert.equal(results[2].error, undefined)
  assert.equal(typeof results[2].storageToken, "string")
  assert.deepEqual(await fs.readFile(path.join(f.projectDirectory, `pending-${results[2].storageToken}`)), Buffer.from("second"))
  assert.ok(received.every(file => file.name === "TS1-R.log"))
  assert.deepEqual(await f.snapshots(), [])
})

test("parser failures, rejected calculations, and cancellation remove all import snapshots", async t => {
  for (const failure of ["warning", "calculation", "cancel"]) {
    await t.test(failure, async t => {
      const f = await setup(t, async request => {
        assert.equal((await f.snapshots()).length, 1)
        if (failure === "cancel") throw new Error("Engine request cancelled")
        if (failure === "warning") return { ok: false, error: { code: "engine_error", message: "Parser unavailable" } }
        return { ok: true, data: { files: [{ name: request.files[0].name, parse: { parsed: false, warnings: [{ code: "parse_failed", message: "Invalid output" }] } }] } }
      })
      const sourcePath = path.join(f.root, "source.log")
      await fs.writeFile(sourcePath, "source")
      if (failure === "cancel") {
        await assert.rejects(f.import([source(sourcePath)]), /cancelled/)
      } else {
        const result = await f.import([source(sourcePath)])
        assert.equal(result.data.files[0].storageToken, undefined)
        if (failure === "warning") assert.equal(result.warnings[0].code, "engine_error")
        if (failure === "calculation") assert.equal(result.data.files[0].error.code, "parse_failed")
      }
      assert.deepEqual(await f.snapshots(), [])
    })
  }
})

test("a superseded import discards its snapshot and only stages the newest frozen version", async t => {
  const started = Promise.withResolvers()
  const resume = Promise.withResolvers()
  let calls = 0
  const f = await setup(t, async request => {
    if (++calls === 1) {
      started.resolve()
      await resume.promise
    }
    return parsed(request)
  })
  const sourcePath = path.join(f.root, "source.log")
  await fs.writeFile(sourcePath, "first")
  const first = f.import([source(sourcePath)])
  await started.promise
  await fs.writeFile(sourcePath, "second")
  const latest = await f.import([source(sourcePath)])
  resume.resolve()
  const stale = await first
  assert.equal(stale.data.files[0].error.code, "source_import_superseded")
  assert.equal(stale.data.files[0].storageToken, undefined)
  assert.equal(latest.data.files[0].error, undefined)
  assert.deepEqual(await fs.readFile(path.join(f.projectDirectory, `pending-${latest.data.files[0].storageToken}`)), Buffer.from("second"))
  assert.deepEqual(await f.snapshots(), [])
})

test("project removal waits for imports to clean up and rejects imports once closing starts", async t => {
  const started = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const f = await setup(t, async request => {
    started.resolve()
    await resume.promise
    return parsed(request)
  })
  const sourcePath = path.join(f.root, "source.log")
  await fs.writeFile(sourcePath, "source")
  const importing = f.import([source(sourcePath)])
  await started.promise
  const forgetting = f.forget()
  assert.equal(f.documents.get("study").closing, true)
  const refused = await f.import([source(sourcePath, "later")])
  assert.equal(refused.error.code, "invalid_input")
  assert.equal((await f.snapshots()).length, 1)
  resume.resolve()
  const result = await importing
  assert.equal(result.data.files[0].error.code, "source_import_superseded")
  assert.equal((await forgetting).ok, true)
  assert.equal(f.documents.get("study"), undefined)
  await assert.rejects(fs.stat(f.projectDirectory), { code: "ENOENT" })
  assert.equal(await fs.readFile(sourcePath, "utf8"), "source")
})

test("window closure waits for snapshot cleanup before disposing its document workspace", async t => {
  const started = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const f = await setup(t, async request => {
    started.resolve()
    await resume.promise
    return parsed(request)
  })
  const dispose = f.documents.dispose.bind(f.documents)
  const disposed = Promise.withResolvers()
  t.mock.method(f.documents, "dispose", async () => {
    assert.deepEqual(await f.snapshots(), [])
    await dispose()
    disposed.resolve()
  }, { times: 1 })
  const sourcePath = path.join(f.root, "source.log")
  await fs.writeFile(sourcePath, "source")
  const importing = f.import([source(sourcePath)])
  await started.promise
  f.close()
  assert.equal(f.documents.disposed, false)
  assert.equal((await f.import([source(sourcePath, "later")])).error.code, "invalid_input")
  resume.resolve()
  assert.equal((await importing).data.files[0].error.code, "source_import_superseded")
  await disposed.promise
  assert.equal(f.documents.disposed, true)
  await assert.rejects(fs.stat(f.projectDirectory), { code: "ENOENT" })
  assert.equal(await fs.readFile(sourcePath, "utf8"), "source")
})
