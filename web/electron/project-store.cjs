const crypto = require("node:crypto")
const fsSync = require("node:fs")
const fs = require("node:fs/promises")
const path = require("node:path")
const { Transform } = require("node:stream")
const { pipeline } = require("node:stream/promises")
const { crc32 } = require("node:zlib")
const yauzl = require("yauzl")
const { archiveSourceEntries, fileFingerprint, verifiedArchiveFingerprint, writeWorkspaceArchive } = require("./project-archive.cjs")

const projectDirectoryExtension = ".rxncanvas"
const projectMetadataDirectory = ".rxncanvas"
const legacyProjectStateFile = "project.json"
const legacyProjectManifestFile = "manifest.json"
const projectStateFile = path.join(projectMetadataDirectory, "project.json")
const projectManifestFile = path.join(projectMetadataDirectory, "manifest.json")
const sourcesDirectory = "sources"
const exportsDirectory = "exports"
const exportManifestFile = path.join(exportsDirectory, "manifest.json")
const maxProjectStateBytes = 64 * 1024 * 1024
const maxProjectArchiveBytes = 2 * 1024 * 1024 * 1024
const maxArchiveEntryBytes = 1024 * 1024 * 1024
const maxArchiveExpandedBytes = 4 * 1024 * 1024 * 1024
const maxArchiveEntries = 20_000
const unixFileTypeMask = 0o170000
const unixRegularFileType = 0o100000
const unixDirectoryType = 0o040000
const maxFileHashCacheEntries = maxArchiveEntries
const maxFileHashAttempts = 3
const rejectedSourceParseWarningCodes = new Set([
  "unsupported_format",
  "parse_failed",
  "import_parse_failed",
  "cclib_parse_empty",
  "cclib_parse_failed",
  "cclib_unavailable",
  "full_file_read_failed",
  "source_file_too_large",
  "source_materialize_failed",
  "import_preview_missing",
  "import_preview_failed",
])
const fileHashCache = new Map()
const sourceMaterializationTails = new Map()
const projectSaveTails = new Map()
const archiveDestinationTails = new Map()

async function readProjectContent(projectPath) {
  const stats = await fs.stat(projectPath)
  if (stats.isDirectory()) {
    const projectDirectory = normalizeProjectDirectoryPath(projectPath)
    return withProjectSaveLock(projectDirectory, async () => {
      const statePath = await resolveProjectStatePath(projectDirectory)
      return readUtf8FileWithLimit(statePath, maxProjectStateBytes, "RxnCanvas project state")
    })
  }
  const projectFilePath = path.resolve(projectPath)
  return withProjectSaveLock(projectFilePath, () => (
    readUtf8FileWithLimit(projectFilePath, maxProjectStateBytes, "RxnCanvas project package")
  ))
}

async function readUtf8FileWithLimit(filePath, maxBytes, label) {
  const stats = await fs.stat(filePath)
  if (!stats.isFile()) throw new Error(`${label} is not a file: ${filePath}`)
  if (stats.size > maxBytes) {
    throw new Error(`${label} is too large (${stats.size} bytes; maximum ${maxBytes} bytes).`)
  }
  return fs.readFile(filePath, "utf8")
}

async function resolveProjectStatePath(projectDirectory) {
  const candidates = [
    path.join(projectDirectory, projectStateFile),
    path.join(projectDirectory, legacyProjectStateFile),
  ]
  for (const candidate of candidates) {
    try {
      const stats = await fs.stat(candidate)
      if (stats.isFile()) return candidate
    } catch {
      // Try the legacy state-file location next.
    }
  }
  return candidates[0]
}

async function saveProjectContent(targetPath, content, options = {}) {
  if (targetPath.toLowerCase().endsWith(".json")) {
    const projectFilePath = path.resolve(targetPath)
    return withProjectSaveLock(projectFilePath, async () => {
      const projectPackage = parseProjectPackageContent(content)
      const savedContent = `${JSON.stringify(slimProjectPackageForPersistence(projectPackage))}\n`
      await writeProjectFileAtomically(projectFilePath, savedContent)
      return { filePath: projectFilePath, projectDirectory: null, content: savedContent }
    })
  }

  return saveProjectDirectory(targetPath, content, options)
}

async function saveProjectDirectory(projectPath, content, options = {}) {
  const projectDirectory = normalizeProjectDirectoryPath(projectPath)
  return withProjectSaveLock(projectDirectory, () => saveProjectDirectoryUnlocked(projectDirectory, content, options))
}

async function saveProjectDirectoryUnlocked(projectDirectory, content, options = {}) {
  const projectPackage = parseProjectPackageContent(content)
  const files = projectPackage.files.map(slimSourceFileForPersistence)
  let previousFiles = []
  try {
    const statePath = await resolveProjectStatePath(projectDirectory)
    const previousContent = await readUtf8FileWithLimit(statePath, maxProjectStateBytes, "RxnCanvas project state")
    previousFiles = parseProjectPackageContent(previousContent).files
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }

  await fs.mkdir(projectDirectory, { recursive: true })
  await fs.mkdir(path.join(projectDirectory, projectMetadataDirectory), { recursive: true })
  await fs.mkdir(path.join(projectDirectory, sourcesDirectory), { recursive: true })
  await fs.mkdir(path.join(projectDirectory, exportsDirectory), { recursive: true })

  const persistedFiles = []
  const usedStoredPaths = new Set()
  for (const [index, file] of files.entries()) {
    persistedFiles.push(await persistSourceFile(projectDirectory, file, index, {
      previousProjectDirectory: options.previousProjectDirectory,
      usedStoredPaths,
    }))
  }

  const savedPackage = stripSessionSourcePaths({
    ...projectPackage,
    files: persistedFiles,
  })
  const savedContent = `${JSON.stringify(savedPackage)}\n`

  await writeProjectManifest(projectDirectory, savedPackage)
  await ensureExportManifest(projectDirectory, savedPackage)
  await writeProjectFileAtomically(path.join(projectDirectory, projectStateFile), savedContent)
  await pruneRemovedSourceFiles(projectDirectory, previousFiles, savedPackage.files)

  return {
    filePath: projectDirectory,
    projectDirectory,
    content: savedContent,
  }
}

async function withProjectSaveLock(projectDirectory, operation) {
  return withOperationLock(projectSaveTails, projectDirectory, operation)
}

async function withArchiveDestinationLock(archivePath, operation) {
  return withOperationLock(archiveDestinationTails, archivePath, operation)
}

async function withOperationLock(tails, targetPath, operation) {
  const targetKey = path.resolve(targetPath)
  const previous = tails.get(targetKey) || Promise.resolve()
  let release
  const turn = new Promise((resolve) => {
    release = resolve
  })
  const tail = previous.then(() => turn)
  tails.set(targetKey, tail)

  await previous
  try {
    return await operation()
  } finally {
    release()
    if (tails.get(targetKey) === tail) {
      tails.delete(targetKey)
    }
  }
}

async function writeProjectFileAtomically(targetPath, content) {
  const targetDirectory = path.dirname(targetPath)
  const temporaryPath = path.join(
    targetDirectory,
    `.${path.basename(targetPath)}.rxncanvas-write-${process.pid}-${crypto.randomUUID()}.tmp`,
  )
  await fs.mkdir(targetDirectory, { recursive: true })
  try {
    await fs.writeFile(temporaryPath, content)
    await fs.rename(temporaryPath, targetPath)
  } finally {
    await fs.rm(temporaryPath, { force: true })
  }
}

async function saveProjectReportArtifact(projectDirectory, payload) {
  const workspaceDirectory = normalizeProjectDirectoryPath(projectDirectory)
  return withProjectSaveLock(workspaceDirectory, () => saveProjectReportArtifactUnlocked(workspaceDirectory, payload))
}

async function saveProjectReportArtifactUnlocked(projectDirectory, payload) {
  const fileName = safeFileName(payload?.defaultName || "rxncanvas-export")
  const encoding = payload?.encoding === "base64" ? "base64" : "utf8"
  const content = typeof payload?.content === "string" ? payload.content : ""
  const buffer = encoding === "base64" ? Buffer.from(content, "base64") : Buffer.from(content, "utf8")
  const artifactPath = path.join(exportsDirectory, fileName)
  const targetPath = path.join(projectDirectory, artifactPath)

  await writeProjectFileAtomically(targetPath, buffer)

  const record = {
    id: `artifact-${safeStem(fileName)}`,
    fileName,
    path: toProjectPath(artifactPath),
    mimeType: typeof payload?.mimeType === "string" && payload.mimeType ? payload.mimeType : "application/octet-stream",
    size: buffer.byteLength,
    checksum: `sha256:${crypto.createHash("sha256").update(buffer).digest("hex")}`,
    createdAt: new Date().toISOString(),
  }
  await upsertExportArtifactRecord(projectDirectory, record)

  return {
    canceled: false,
    filePath: targetPath,
    projectArtifactPath: record.path,
  }
}

async function exportProjectWorkspaceArchive(projectDirectory, targetArchivePath, options = {}) {
  const workspaceDirectory = normalizeProjectDirectoryPath(projectDirectory)
  return withProjectSaveLock(workspaceDirectory, async () => {
    if (typeof options.content === "string") {
      await saveProjectDirectoryUnlocked(workspaceDirectory, options.content, {
        previousProjectDirectory: options.previousProjectDirectory,
      })
    }
    if (options.requireSources) {
      const project = parseProjectPackageContent(await readUtf8FileWithLimit(
        path.join(workspaceDirectory, projectStateFile), maxProjectStateBytes, "RxnCanvas project state",
      ))
      for (const file of project.files) {
        if (!isSafeStoredSourcePath(file.storedPath)) throw new Error(`The original file ${file.name} is unavailable. Reimport it before saving.`)
        try {
          const stats = await fs.stat(path.join(workspaceDirectory, file.storedPath))
          if (!stats.isFile()) throw new Error("Not a file")
        } catch {
          throw new Error(`The original file ${file.name} is unavailable. Reimport it before saving.`)
        }
      }
    }

    const archivePath = normalizeProjectArchivePath(targetArchivePath)
    await writeProjectWorkspaceArchiveAtomically(workspaceDirectory, archivePath, options.archive)
    return {
      canceled: false,
      filePath: archivePath,
      projectDirectory: workspaceDirectory,
    }
  })
}

async function importProjectWorkspaceArchive(sourceArchivePath, targetProjectDirectory, options = {}) {
  const archivePath = path.resolve(sourceArchivePath)
  const fingerprint = await fileFingerprint(archivePath)
  const archiveStats = await fs.stat(archivePath)
  if (!archiveStats.isFile()) throw new Error(`RxnCanvas project archive is not a file: ${archivePath}`)
  if (archiveStats.size > maxProjectArchiveBytes) {
    throw new Error(`RxnCanvas project archive is too large (${archiveStats.size} bytes; maximum ${maxProjectArchiveBytes} bytes).`)
  }

  const projectDirectory = normalizeProjectDirectoryPath(targetProjectDirectory)
  const temporaryDirectory = `${projectDirectory}.import-${process.pid}-${Date.now()}`
  await fs.rm(temporaryDirectory, { recursive: true, force: true })
  await fs.mkdir(temporaryDirectory, { recursive: true })

  try {
    const entries = await extractProjectWorkspaceArchive(archivePath, temporaryDirectory)
    if (await fileFingerprint(archivePath) !== fingerprint) throw new Error("The project archive changed while opening. Try opening it again.")

    const statePath = await resolveProjectStatePath(temporaryDirectory)
    await readUtf8FileWithLimit(statePath, maxProjectStateBytes, "RxnCanvas imported project state")
    await fs.mkdir(path.dirname(projectDirectory), { recursive: true })
    await fs.rename(temporaryDirectory, projectDirectory)
    if (options.archive) Object.assign(options.archive, { path: archivePath, entries, fingerprint })
    return {
      filePath: archivePath,
      projectDirectory,
    }
  } catch (error) {
    await fs.rm(temporaryDirectory, { recursive: true, force: true })
    throw error
  }
}

async function extractProjectWorkspaceArchive(archivePath, destinationDirectory) {
  const zipFile = await yauzl.openPromise(archivePath, {
    autoClose: true,
    decodeStrings: true,
    strictFileNames: true,
    validateEntrySizes: true,
  })
  const extractedPaths = new Set()
  const sources = new Map()
  let entryCount = 0
  let expandedBytes = 0

  for await (const entry of zipFile.eachEntry()) {
    entryCount += 1
    const entryBytes = Number(entry.uncompressedSize) || 0
    expandedBytes += entryBytes
    if (entryCount > maxArchiveEntries) throw new Error(`RxnCanvas project archive has too many entries (maximum ${maxArchiveEntries}).`)
    if (entryBytes > maxArchiveEntryBytes) throw new Error(`RxnCanvas project archive entry is too large: ${entry.fileName}`)
    if (expandedBytes > maxArchiveExpandedBytes) throw new Error(`RxnCanvas project archive expands beyond ${maxArchiveExpandedBytes} bytes.`)

    const directory = entry.fileName.endsWith("/")
    assertSupportedArchiveEntryType(entry, directory)
    const targetPath = archiveEntryTargetPath(destinationDirectory, entry.fileName)
    const targetKey = archiveEntryPathKey(targetPath)
    if (extractedPaths.has(targetKey)) throw new Error(`RxnCanvas project archive contains a duplicate path: ${entry.fileName}`)
    extractedPaths.add(targetKey)

    if (directory) {
      await fs.mkdir(targetPath, { recursive: true })
      continue
    }
    if (!entry.canDecodeFileData()) throw new Error(`RxnCanvas project archive uses an unsupported or encrypted entry: ${entry.fileName}`)
    await fs.mkdir(path.dirname(targetPath), { recursive: true })
    const readStream = await zipFile.openReadStreamPromise(entry)
    const writeStream = fsSync.createWriteStream(targetPath, { flags: "wx", mode: 0o600 })
    let crc = 0
    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        crc = crc32(chunk, crc)
        callback(null, chunk)
      },
    })
    await pipeline(readStream, meter, writeStream)
    if (crc !== entry.crc32) throw new Error(`RxnCanvas project archive has a CRC mismatch: ${entry.fileName}`)
    if (entry.fileName.startsWith("sources/")) {
      sources.set(entry.fileName, { entry, fingerprint: await fileFingerprint(targetPath) })
    }
  }
  return sources
}

function assertSupportedArchiveEntryType(entry, directory) {
  const platform = entry.versionMadeBy >>> 8
  if (platform !== 3) return
  const unixMode = entry.externalFileAttributes >>> 16
  const fileType = unixMode & unixFileTypeMask
  if (fileType === 0) return
  const expectedType = directory ? unixDirectoryType : unixRegularFileType
  if (fileType !== expectedType) {
    throw new Error(`RxnCanvas project archive contains a symbolic link or unsupported file type: ${entry.fileName}`)
  }
}

function archiveEntryTargetPath(destinationDirectory, entryName) {
  if (typeof entryName !== "string" || !entryName || entryName.includes("\0")) {
    throw new Error("RxnCanvas project archive contains an invalid entry path.")
  }
  const destinationRoot = path.resolve(destinationDirectory)
  const targetPath = path.resolve(destinationRoot, ...entryName.split("/"))
  if (targetPath === destinationRoot || !targetPath.startsWith(`${destinationRoot}${path.sep}`)) {
    throw new Error(`RxnCanvas project archive entry escapes the destination directory: ${entryName}`)
  }
  return targetPath
}

function archiveEntryPathKey(entryPath) {
  const normalized = path.normalize(entryPath)
  return process.platform === "win32" || process.platform === "darwin" ? normalized.toLowerCase() : normalized
}

function isProjectDirectoryPath(projectPath) {
  return path.extname(projectPath).toLowerCase() === projectDirectoryExtension
}

function normalizeProjectDirectoryPath(projectPath) {
  return path.resolve(projectPath)
}

function normalizeProjectArchivePath(archivePath) {
  return path.resolve(archivePath)
}

function parseProjectPackageContent(content) {
  let value
  try {
    value = JSON.parse(content)
  } catch (error) {
    throw new Error(`Invalid RxnCanvas project JSON: ${error instanceof Error ? error.message : String(error)}`)
  }

  if ((value?.schemaVersion !== 1 && value?.schemaVersion !== 2) || value?.packageKind !== "rxncanvas-project") {
    throw new Error("Invalid RxnCanvas project package envelope")
  }
  if (!value.project || !Array.isArray(value.files) || (!Array.isArray(value.canvases) && (!Array.isArray(value.nodes) || !Array.isArray(value.edges)))) {
    throw new Error("Invalid RxnCanvas project package content")
  }
  return value
}

async function persistSourceFile(projectDirectory, file, index, options) {
  const storedPath = sourceStoredPathForFile(file, index, options.usedStoredPaths)
  const targetPath = path.join(projectDirectory, storedPath)
  if (!sourceFileRequiresStoredContent(file)) {
    const { sourcePath: _sourcePath, storedPath: _computedStoredPath, checksum: _checksum, ...rest } = file
    if (typeof file?.storedPath === "string" && isSafeStoredSourcePath(file.storedPath)) {
      const existingPath = path.join(projectDirectory, toProjectPath(file.storedPath))
      try {
        const hashedFile = await sha256File(existingPath)
        options.usedStoredPaths?.add(sourceStoredPathKey(file.storedPath))
        return {
          ...rest,
          size: hashedFile.size,
          checksum: `sha256:${hashedFile.digest}`,
          storedPath: toProjectPath(file.storedPath),
        }
      } catch {
        // A failed new import has no source to preserve.
      }
    }
    return rest
  }
  options.usedStoredPaths?.add(sourceStoredPathKey(storedPath))
  const sourcePath = await resolveSourcePath(projectDirectory, file, options.previousProjectDirectory)

  await fs.mkdir(path.dirname(targetPath), { recursive: true })
  if (sourcePath && path.resolve(sourcePath) !== path.resolve(targetPath)) {
    await fs.copyFile(sourcePath, targetPath)
    invalidateFileHash(targetPath)
  } else if (!sourcePath) {
    const { sourcePath: _sourcePath, storedPath: _computedStoredPath, checksum: _checksum, ...rest } = file
    return {
      ...rest,
      ...(sourceFileRequiresStoredContent(file)
        ? typeof file?.storedPath === "string" && isSafeStoredSourcePath(file.storedPath)
          ? { storedPath: toProjectPath(file.storedPath) }
          : { storedPath }
        : {}),
    }
  }

  const hashedFile = await sha256File(targetPath)
  const { sourcePath: _sourcePath, ...rest } = file
  const checksum = `sha256:${hashedFile.digest}`
  const parseChecksum = file?.parse
    ? typeof file.parseChecksum === "string"
      ? file.parseChecksum
      : typeof file.checksum === "string"
        ? file.checksum
        : checksum
    : undefined
  return {
    ...rest,
    size: hashedFile.size,
    checksum,
    ...(parseChecksum ? { parseChecksum } : {}),
    storedPath,
  }
}

async function materializeImportSourceFile(projectDirectory, file, index, options = {}) {
  const workspaceDirectory = normalizeProjectDirectoryPath(projectDirectory)
  return withProjectSaveLock(workspaceDirectory, () => materializeImportSourceFileUnlocked(workspaceDirectory, file, index, options))
}

async function materializeImportSourceFileUnlocked(projectDirectory, file, index, options = {}) {
  const reservation = await reserveImportStoredPath(projectDirectory, file, index)
  const { storedPath } = reservation
  const targetPath = path.join(projectDirectory, storedPath)
  let committed = false
  try {
    const materialized = await withSourceMaterializationLock(targetPath, async () => {
      const sourcePath = typeof file?.sourcePath === "string" && path.isAbsolute(file.sourcePath)
        ? file.sourcePath
        : null

      await fs.mkdir(path.dirname(targetPath), { recursive: true })
      if (sourcePath && path.resolve(sourcePath) !== path.resolve(targetPath)) {
        const temporaryPath = path.join(
          path.dirname(targetPath),
          `.rxncanvas-import-${crypto.randomUUID()}${path.extname(targetPath) || ".tmp"}`,
        )
        try {
          await fs.copyFile(sourcePath, temporaryPath)
          const hashedFile = await sha256File(temporaryPath)
          if (options.shouldCommit && !options.shouldCommit()) {
            throw sourceImportSupersededError()
          }
          await fs.rename(temporaryPath, targetPath)
          committed = true
          invalidateFileHash(temporaryPath)
          invalidateFileHash(targetPath)
          try {
            await cacheKnownFileHash(targetPath, hashedFile)
          } catch {
            // The committed source remains valid even if the optional hash cache cannot be refreshed.
          }
          return materializedSourceFile(file, index, storedPath, targetPath, hashedFile)
        } finally {
          await fs.rm(temporaryPath, { force: true })
        }
      }
      if (sourcePath && path.resolve(sourcePath) === path.resolve(targetPath)) {
        if (options.shouldCommit && !options.shouldCommit()) {
          throw sourceImportSupersededError()
        }
        const hashedFile = await sha256File(targetPath)
        return materializedSourceFile(file, index, storedPath, targetPath, hashedFile)
      }
      throw new Error("Could not copy source file because the import payload did not include a readable native file path.")
    })
    committed = true
    return materialized
  } finally {
    if (reservation.createdPlaceholder && !committed) {
      await fs.rm(targetPath, { force: true })
    }
  }
}

function sourceImportSupersededError() {
  const error = new Error("A newer import of the same source file replaced this request.")
  error.code = "source_import_superseded"
  return error
}

async function cacheKnownFileHash(filePath, result) {
  const fingerprint = await statFileFingerprint(path.resolve(filePath))
  if (Number(fingerprint.size) !== result.size) return
  cacheFileHash(fingerprint.key, path.resolve(filePath), result)
}

function materializedSourceFile(file, index, storedPath, targetPath, hashedFile) {
  return {
    id: typeof file?.id === "string" ? file.id : undefined,
    name: typeof file?.name === "string" && file.name ? file.name : safeSourceFileName(file, index),
    preview: typeof file?.preview === "string" ? file.preview : "",
    size: hashedFile.size,
    checksum: `sha256:${hashedFile.digest}`,
    storedPath,
    sourcePath: targetPath,
  }
}

async function withSourceMaterializationLock(targetPath, operation) {
  const targetKey = path.resolve(targetPath)
  const previous = sourceMaterializationTails.get(targetKey) || Promise.resolve()
  let release
  const turn = new Promise((resolve) => {
    release = resolve
  })
  const tail = previous.then(() => turn)
  sourceMaterializationTails.set(targetKey, tail)

  await previous
  try {
    return await operation()
  } finally {
    release()
    if (sourceMaterializationTails.get(targetKey) === tail) {
      sourceMaterializationTails.delete(targetKey)
    }
  }
}

async function reserveImportStoredPath(projectDirectory, file, index) {
  if (typeof file?.storedPath === "string" && isSafeStoredSourcePath(file.storedPath)) {
    return { storedPath: toProjectPath(file.storedPath), createdPlaceholder: false }
  }
  const projectStoredPath = projectStoredPathForSourcePath(projectDirectory, file?.sourcePath)
  if (projectStoredPath) {
    return { storedPath: projectStoredPath, createdPlaceholder: false }
  }

  const sourceRoot = path.join(projectDirectory, sourcesDirectory)
  await fs.mkdir(sourceRoot, { recursive: true })
  const baseName = path.basename(defaultImportStoredPathForFile(file, index))
  let suffix = 1
  while (true) {
    const candidateName = suffix === 1 ? baseName : withFileNameSuffix(baseName, suffix)
    const storedPath = toProjectPath(path.join(sourcesDirectory, candidateName))
    const targetPath = path.join(projectDirectory, storedPath)
    try {
      const handle = await fs.open(targetPath, "wx")
      await handle.close()
      return { storedPath, createdPlaceholder: true }
    } catch (error) {
      if (error?.code !== "EEXIST") throw error
      suffix += 1
    }
  }
}

function projectStoredPathForSourcePath(projectDirectory, sourcePath) {
  if (typeof sourcePath !== "string" || !path.isAbsolute(sourcePath)) return null
  const projectRoot = path.resolve(projectDirectory)
  const absoluteSourcePath = path.resolve(sourcePath)
  const relativePath = path.relative(projectRoot, absoluteSourcePath)
  if (!isSafeStoredSourcePath(relativePath)) return null
  const storedPath = toProjectPath(relativePath)
  return path.resolve(projectRoot, storedPath) === absoluteSourcePath ? storedPath : null
}

function defaultImportStoredPathForFile(file, index) {
  return toProjectPath(path.join(sourcesDirectory, safeSourceFileName(file, index)))
}

async function sha256File(filePath) {
  const absolutePath = path.resolve(filePath)
  for (let attempt = 1; attempt <= maxFileHashAttempts; attempt += 1) {
    const before = await statFileFingerprint(absolutePath)
    const cached = takeCachedFileHash(before.key)
    if (cached) return cached

    const digest = await streamSha256(absolutePath)
    const after = await statFileFingerprint(absolutePath)
    if (before.key === after.key) {
      const result = { digest, size: Number(after.size) }
      cacheFileHash(after.key, absolutePath, result)
      return result
    }
  }
  throw new Error(`Source file changed while computing its checksum: ${absolutePath}`)
}

async function sourceFileDiskMetadata(filePath) {
  const hashedFile = await sha256File(filePath)
  return {
    size: hashedFile.size,
    checksum: `sha256:${hashedFile.digest}`,
  }
}

async function statFileFingerprint(absolutePath) {
  const stats = await fs.stat(absolutePath, { bigint: true })
  if (!stats.isFile()) throw new Error(`Source path is not a file: ${absolutePath}`)
  return {
    key: [
      absolutePath,
      stats.dev,
      stats.ino,
      stats.size,
      stats.mtimeNs,
      stats.ctimeNs,
    ].join("\0"),
    size: stats.size,
  }
}

async function streamSha256(filePath) {
  const hash = crypto.createHash("sha256")
  for await (const chunk of fsSync.createReadStream(filePath)) {
    hash.update(chunk)
  }
  return hash.digest("hex")
}

function takeCachedFileHash(fingerprint) {
  const cached = fileHashCache.get(fingerprint)
  if (!cached) return null
  fileHashCache.delete(fingerprint)
  fileHashCache.set(fingerprint, cached)
  return cached.result
}

function cacheFileHash(fingerprint, absolutePath, result) {
  fileHashCache.delete(fingerprint)
  fileHashCache.set(fingerprint, { absolutePath, result })
  while (fileHashCache.size > maxFileHashCacheEntries) {
    fileHashCache.delete(fileHashCache.keys().next().value)
  }
}

function invalidateFileHash(filePath) {
  const absolutePath = path.resolve(filePath)
  for (const [fingerprint, cached] of fileHashCache) {
    if (cached.absolutePath === absolutePath) fileHashCache.delete(fingerprint)
  }
}

function sourceFileRequiresStoredContent(file) {
  const parse = file?.parse
  if (parse && typeof parse === "object") {
    if (parse.terminationStatus === "error" || parse.terminationStatus === "running") return false
    if (Array.isArray(parse.warnings) && parse.warnings.some((warning) => rejectedSourceParseWarningCodes.has(warning?.code))) return false
  }
  return file?.status === "ready" || file?.status === "parsed" || file?.parse?.parsed === true
}

function sourceStoredPathForFile(file, index, usedStoredPaths) {
  if (typeof file?.storedPath === "string" && isSafeStoredSourcePath(file.storedPath)) {
    const storedPath = toProjectPath(file.storedPath)
    if (!usedStoredPaths?.has(sourceStoredPathKey(storedPath))) return storedPath
  }

  const baseName = safeSourceFileName(file, index)
  let storedPath = toProjectPath(path.join(sourcesDirectory, baseName))
  let suffix = 2
  while (usedStoredPaths?.has(sourceStoredPathKey(storedPath))) {
    storedPath = toProjectPath(path.join(sourcesDirectory, withFileNameSuffix(baseName, suffix)))
    suffix += 1
  }
  return storedPath
}

function sourceStoredPathKey(storedPath) {
  const normalized = toProjectPath(storedPath)
  return process.platform === "win32" || process.platform === "darwin" ? normalized.toLowerCase() : normalized
}

async function pruneRemovedSourceFiles(projectDirectory, previousFiles, files) {
  const referenced = new Set(
    (Array.isArray(files) ? files : [])
      .map((file) => file?.storedPath)
      .filter(isSafeStoredSourcePath)
      .map(sourceStoredPathKey),
  )
  const removed = new Set(previousFiles
    .map((file) => file?.storedPath)
    .filter(isSafeStoredSourcePath)
    .map(sourceStoredPathKey)
    .filter((storedPath) => !referenced.has(storedPath)))
  if (removed.size === 0) return
  const sourceRoot = path.join(projectDirectory, sourcesDirectory)
  let dirents
  try {
    dirents = await fs.readdir(sourceRoot, { withFileTypes: true })
  } catch {
    return
  }

  await Promise.all(dirents.map(async (dirent) => {
    if (!dirent.isFile()) return
    const storedPath = toProjectPath(path.join(sourcesDirectory, dirent.name))
    // A copied import may not have reached the renderer's first saved snapshot yet.
    if (!removed.has(sourceStoredPathKey(storedPath))) return
    const sourcePath = path.join(sourceRoot, dirent.name)
    await fs.unlink(sourcePath).then(
      () => invalidateFileHash(sourcePath),
      () => undefined,
    )
  }))
}

async function resolveSourcePath(projectDirectory, file, previousProjectDirectory) {
  const candidates = []
  if (typeof file?.storedPath === "string" && isSafeProjectPath(file.storedPath)) {
    if (previousProjectDirectory) candidates.push(path.join(previousProjectDirectory, file.storedPath))
    candidates.push(path.join(projectDirectory, file.storedPath))
  }
  if (typeof file?.sourcePath === "string" && file.sourcePath) {
    candidates.push(file.sourcePath)
  }

  for (const candidate of candidates) {
    try {
      const stats = await fs.stat(candidate)
      if (stats.isFile()) return candidate
    } catch {
      // Try the next complete source file.
    }
  }
  return null
}


function slimProjectPackageForPersistence(projectPackage) {
  const stripped = stripSessionSourcePaths(projectPackage)
  return {
    ...stripped,
    files: Array.isArray(stripped.files) ? stripped.files.map(slimSourceFileForPersistence) : [],
  }
}

function slimSourceFileForPersistence(file) {
  if (!file || typeof file !== "object") return file
  return {
    ...file,
    parse: slimParseForPersistence(file.parse),
  }
}

function slimParseForPersistence(parse) {
  if (!parse || typeof parse !== "object") return parse
  const preview = parse.coordinatePreview
  const candidates = Array.isArray(parse.candidates) ? parse.candidates : []
  const isReference = preview && typeof preview === "object" && Object.hasOwn(preview, "candidateIndex")
  if (isReference) {
    const index = preview.candidateIndex
    const target = candidates[index]?.coordinatePreview
    if (Array.isArray(preview) || Object.keys(preview).length !== 1
      || !Number.isSafeInteger(index) || index < 0 || index >= candidates.length
      || !target || typeof target !== "object" || Array.isArray(target)
      || Object.hasOwn(target, "candidateIndex") || !Number.isFinite(target.atomCount)) {
      throw new Error("Invalid coordinate preview candidate reference")
    }
  }
  const slimmedCandidates = candidates.map((candidate) => ({
    ...candidate,
    coordinatePreview: slimCoordinatePreviewForPersistence(candidate?.coordinatePreview),
  }))
  let coordinatePreview = isReference ? preview : slimCoordinatePreviewForPersistence(preview)
  if (!isReference && coordinatePreview && typeof coordinatePreview === "object"
    && !Array.isArray(coordinatePreview) && Number.isFinite(coordinatePreview.atomCount)) {
    const serializedPreview = JSON.stringify(coordinatePreview)
    const candidateIndex = slimmedCandidates.findIndex((candidate) => JSON.stringify(candidate.coordinatePreview) === serializedPreview)
    if (candidateIndex >= 0) coordinatePreview = { candidateIndex }
  }
  return {
    ...parse,
    coordinatePreview,
    candidates: slimmedCandidates,
  }
}

function slimCoordinatePreviewForPersistence(preview) {
  if (!preview || typeof preview !== "object") return preview ?? null
  const modes = Array.isArray(preview.vibrationModes)
    ? preview.vibrationModes.map((mode, index) => slimVibrationModeForPersistence(mode, index === 0)).filter(Boolean)
    : []
  return {
    ...preview,
    ...(modes.length > 0 ? { vibrationModes: modes } : { vibrationModes: undefined }),
  }
}

function slimVibrationModeForPersistence(mode, retainDisplacements) {
  if (!mode || typeof mode !== "object") return null
  const {
    displacements,
    ...rest
  } = mode
  return {
    ...rest,
    displacements: retainDisplacements && Array.isArray(displacements) ? displacements : [],
  }
}

function stripSessionSourcePaths(projectPackage) {
  return {
    ...projectPackage,
    files: Array.isArray(projectPackage.files)
      ? projectPackage.files.map((file) => {
          const { sourcePath: _sourcePath, ...rest } = file
          return rest
        })
      : [],
  }
}

async function writeProjectManifest(projectDirectory, projectPackage) {
  const manifest = {
    schemaVersion: 1,
    packageKind: "rxncanvas-project-workspace",
    project: projectPackage.project,
    savedAt: projectPackage.savedAt,
    stateFile: projectStateFile,
    metadataDirectory: projectMetadataDirectory,
    sourcesDirectory,
    exportsDirectory,
    sources: projectPackage.files.map((file) => ({
      id: file.id,
      name: file.name,
      kind: file.kind,
      size: file.size,
      checksum: file.checksum,
      status: file.status,
      storedPath: file.storedPath,
    })),
  }
  await fs.mkdir(path.join(projectDirectory, projectMetadataDirectory), { recursive: true })
  await writeProjectFileAtomically(path.join(projectDirectory, projectManifestFile), `${JSON.stringify(manifest)}\n`)
}

async function ensureExportManifest(projectDirectory, projectPackage) {
  const manifestPath = path.join(projectDirectory, exportManifestFile)
  const existingArtifacts = await readExportArtifactRecords(projectDirectory)
  const manifest = {
    schemaVersion: 1,
    packageKind: "rxncanvas-export-artifacts",
    project: projectPackage.project,
    artifacts: existingArtifacts,
  }
  await fs.mkdir(path.dirname(manifestPath), { recursive: true })
  await writeProjectFileAtomically(manifestPath, `${JSON.stringify(manifest)}\n`)
}

async function upsertExportArtifactRecord(projectDirectory, record) {
  const manifestPath = path.join(projectDirectory, exportManifestFile)
  const artifacts = await readExportArtifactRecords(projectDirectory)
  const nextArtifacts = [
    record,
    ...artifacts.filter((artifact) => artifact?.path !== record.path),
  ]
  const manifest = {
    schemaVersion: 1,
    packageKind: "rxncanvas-export-artifacts",
    artifacts: nextArtifacts,
  }
  await fs.mkdir(path.dirname(manifestPath), { recursive: true })
  await writeProjectFileAtomically(manifestPath, `${JSON.stringify(manifest)}\n`)
}

async function readExportArtifactRecords(projectDirectory) {
  try {
    const raw = await fs.readFile(path.join(projectDirectory, exportManifestFile), "utf8")
    const value = JSON.parse(raw)
    return Array.isArray(value?.artifacts) ? value.artifacts : []
  } catch {
    return []
  }
}

async function writeProjectWorkspaceArchiveAtomically(projectDirectory, archivePath, archive) {
  return withArchiveDestinationLock(archivePath, () => (
    writeProjectWorkspaceArchiveAtomicallyUnlocked(projectDirectory, archivePath, archive)
  ))
}

async function writeProjectWorkspaceArchiveAtomicallyUnlocked(projectDirectory, archivePath, archive) {
  const targetDirectory = path.dirname(archivePath)
  const temporaryPath = path.join(
    targetDirectory,
    `.${path.basename(archivePath)}.rxncanvas-write-${process.pid}-${crypto.randomUUID()}.tmp`,
  )
  await fs.mkdir(targetDirectory, { recursive: true })
  try {
    const project = parseProjectPackageContent(await fs.readFile(await resolveProjectStatePath(projectDirectory), "utf8"))
    const sources = new Map(project.files.filter((file) => file.storedPath).map((file) => [file.storedPath, file]))
    const { fingerprints, checksum } = await writeWorkspaceArchive(projectDirectory, temporaryPath, new Set([temporaryPath, archivePath]), sources, archive)
    const entries = new Map()
    if (archive) {
      for (const [name, entry] of await archiveSourceEntries(temporaryPath)) {
        entries.set(name, { entry, fingerprint: fingerprints.get(name) })
      }
    }
    await fs.rename(temporaryPath, archivePath)
    if (archive) {
      try {
        // Only bind entry offsets to the exact bytes we wrote, including after external in-place edits.
        const fingerprint = await verifiedArchiveFingerprint(archivePath, checksum)
        if (fingerprint) Object.assign(archive, { path: archivePath, entries, fingerprint })
        else archive.path = null
      }
      catch { archive.path = null }
    }
  } finally {
    await fs.rm(temporaryPath, { force: true })
  }
}

function safeSourceFileName(file, index) {
  const originalName = typeof file?.name === "string" && file.name ? file.name : `source-${index + 1}.txt`
  const baseName = originalName.split(/[\\/]/).pop() ?? ""
  const safeName = baseName.replace(/[\0<>:"|?*]/g, "-")
  return safeName && safeName !== "." && safeName !== ".." ? safeName : `source-${index + 1}.txt`
}

function withFileNameSuffix(fileName, suffix) {
  const extension = path.extname(fileName)
  const baseName = path.basename(fileName, extension)
  return `${baseName}-${suffix}${extension || ".txt"}`
}

function safeFileName(fileName) {
  const extension = safeExtension(path.extname(fileName))
  const baseName = safeStem(path.basename(fileName, path.extname(fileName))) || "rxncanvas-export"
  return `${baseName}${extension}`
}

function safeStem(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function safeExtension(extension) {
  const safe = extension.toLowerCase().replace(/[^.a-z0-9]/g, "")
  return safe && safe !== "." ? safe.slice(0, 18) : ".txt"
}

function isSafeProjectPath(projectPath) {
  if (typeof projectPath !== "string" || !projectPath) return false
  if (path.isAbsolute(projectPath)) return false
  return !projectPath.split(/[\\/]+/).includes("..")
}

function isSafeStoredSourcePath(projectPath) {
  if (!isSafeProjectPath(projectPath)) return false
  const parts = toProjectPath(projectPath).split("/")
  return parts[0] === sourcesDirectory && parts.length > 1 && parts.every(Boolean)
}

function toProjectPath(projectPath) {
  return String(projectPath).split(/[\\/]+/).join("/")
}

module.exports = {
  defaultImportStoredPathForFile,
  exportManifestFile,
  exportProjectWorkspaceArchive,
  exportsDirectory,
  isProjectDirectoryPath,
  importProjectWorkspaceArchive,
  legacyProjectManifestFile,
  legacyProjectStateFile,
  materializeImportSourceFile,
  projectDirectoryExtension,
  projectManifestFile,
  projectMetadataDirectory,
  projectStoredPathForSourcePath,
  projectStateFile,
  readProjectContent,
  resolveProjectStatePath,
  saveProjectContent,
  saveProjectDirectory,
  saveProjectReportArtifact,
  slimProjectPackageForPersistence,
  sourceFileDiskMetadata,
  sourcesDirectory,
  withArchiveDestinationLock,
  withProjectSaveLock,
  writeProjectFileAtomically,
  writeProjectWorkspaceArchiveAtomically,
}
