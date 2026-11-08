function buildImportIssueDialog(payload) {
  const entries = (Array.isArray(payload?.entries) ? payload.entries : [])
    .filter((entry) => entry && typeof entry === "object")
    .map((entry) => ({
      fileName: textOrDefault(entry.fileName, "Source file"),
      code: textOrDefault(entry.code, ""),
      message: textOrDefault(entry.message, "This source could not be imported."),
    }))
  if (entries.length === 0) return null

  const groups = new Map()
  for (const entry of entries) {
    const message = entry.code === "cclib_unavailable" || entry.code === "engine_dependency_unavailable"
      ? "The local parser could not load a required dependency. Restart RxnCanvas and try again."
      : compactText(entry.message, 160)
    const key = `${entry.code}\0${message}`
    if (!groups.has(key)) groups.set(key, { message, fileNames: new Set() })
    groups.get(key).fileNames.add(entry.fileName)
  }
  const visibleGroups = [...groups.values()].slice(0, 3)
  const detail = visibleGroups.map(({ message, fileNames }) => {
    const names = [...fileNames].slice(0, 2).map((name) => compactText(name, 60)).join(", ")
    const remaining = fileNames.size - 2
    return `${names}${remaining > 0 ? ` (+${remaining} more files)` : ""}\n${message}`
  })
  if (groups.size > visibleGroups.length) {
    detail.push(`${groups.size - visibleGroups.length} more errors. Use Copy details for the full report.`)
  }

  const hasUnsupported = entries.some((entry) => entry.code === "unsupported_format")
  const title = textOrDefault(payload?.title, hasUnsupported ? "Unsupported import format" : "Import failed")
  return {
    options: {
      type: hasUnsupported ? "warning" : "error",
      buttons: ["OK", "Copy details"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      message: compactText(title, 100),
      detail: detail.join("\n\n"),
    },
    fullDetail: [title, ...entries.map((entry) => (
      `${entry.fileName}${entry.code ? ` [${entry.code}]` : ""}\n${entry.message}`
    ))].join("\n\n"),
  }
}

function textOrDefault(value, fallback) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback
}

function compactText(value, limit) {
  const text = value.replace(/\s+/g, " ")
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

module.exports = { buildImportIssueDialog }
