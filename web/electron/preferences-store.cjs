const fs = require("node:fs/promises")
const path = require("node:path")
const crypto = require("node:crypto")

const preferencesFileName = "rxncanvas-preferences.json"
const pendingPatches = new Map()

const defaultPreferences = {
  schemaVersion: 1,
  appearance: "system",
  energyOutputUnit: "kcal/mol",
  energyDecimalPlaces: null,
  abbreviateGroups: true,
  autosaveEnabled: false,
  sourceOpeners: {},
}

function preferencesStorePath(userDataDirectory) {
  return path.join(userDataDirectory, preferencesFileName)
}

async function loadPreferences(userDataDirectory) {
  try {
    const content = await fs.readFile(preferencesStorePath(userDataDirectory), "utf8")
    return normalizePreferences(JSON.parse(content))
  } catch {
    return normalizePreferences(null)
  }
}

async function savePreferences(userDataDirectory, preferences) {
  const normalized = normalizePreferences(preferences)
  await fs.mkdir(userDataDirectory, { recursive: true })
  const target = preferencesStorePath(userDataDirectory)
  const temporary = `${target}.${crypto.randomUUID()}.tmp`
  try {
    await fs.writeFile(temporary, `${JSON.stringify(normalized, null, 2)}\n`, "utf8")
    await fs.rename(temporary, target)
  } finally { await fs.rm(temporary, { force: true }) }
  return normalized
}

async function patchPreferences(userDataDirectory, patch) {
  const key = path.resolve(userDataDirectory)
  const previous = pendingPatches.get(key) ?? Promise.resolve()
  const operation = previous.catch(() => {}).then(async () => {
    const current = await loadPreferences(key)
    return savePreferences(key, mergePreferences(current, patch))
  })
  pendingPatches.set(key, operation)
  try { return await operation }
  finally { if (pendingPatches.get(key) === operation) pendingPatches.delete(key) }
}

function mergePreferences(current, patch) {
  const nextOpeners = {
    ...(current.sourceOpeners || {}),
    ...(patch && typeof patch === "object" && patch.sourceOpeners && typeof patch.sourceOpeners === "object" ? patch.sourceOpeners : {}),
  }
  return normalizePreferences({
    ...current,
    ...(patch && typeof patch === "object" ? patch : {}),
    sourceOpeners: nextOpeners,
  })
}

function normalizePreferences(value) {
  const source = value && typeof value === "object" ? value : {}
  return {
    schemaVersion: 1,
    autosaveEnabled: source.autosaveEnabled === true,
    appearance: ["system", "dark", "light"].includes(source.appearance) ? source.appearance : defaultPreferences.appearance,
    energyOutputUnit: ["hartree", "kcal/mol", "kj/mol"].includes(source.energyOutputUnit) ? source.energyOutputUnit : defaultPreferences.energyOutputUnit,
    energyDecimalPlaces: Number.isInteger(source.energyDecimalPlaces) && source.energyDecimalPlaces >= 0 && source.energyDecimalPlaces <= 6 ? source.energyDecimalPlaces : null,
    abbreviateGroups: source.abbreviateGroups !== false,
    sourceOpeners: {
      ...openerEntry("gaussian", source.sourceOpeners),
      ...openerEntry("text", source.sourceOpeners),
    },
  }
}

function openerEntry(profile, sourceOpeners) {
  const value = sourceOpeners && typeof sourceOpeners === "object" ? sourceOpeners[profile] : null
  if (!value || typeof value !== "object") return {}
  const appPath = typeof value.appPath === "string" && value.appPath.length > 0 ? value.appPath : null
  const label = typeof value.label === "string" && value.label.length > 0 ? value.label : null
  if (!appPath && !label) return {}
  return { [profile]: { appPath, label } }
}

module.exports = {
  defaultPreferences,
  loadPreferences,
  normalizePreferences,
  patchPreferences,
  preferencesStorePath,
}
