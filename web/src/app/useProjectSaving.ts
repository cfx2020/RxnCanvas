import { useCallback, useEffect, useRef, useState } from "react"
import { parseProjectPackage, type SourceFile } from "../domain/projectPackages"
import { autosaveProjectPackageToRuntime, saveProjectPackageToRuntime, type ProjectPackageSaveResult } from "./appRuntimeEffects"
import { forgetStorageSession } from "./projectStorage"
import { projectDocumentState, sameProjectDocumentState, sourceFilesWithSavedMetadata, unsavedCanvasIds, type ProjectDocumentState } from "./projectDocumentState"
import type { ProjectPackageSerializationInput, ProjectValidationPayload } from "./projectPackageWorkflow"

export type ProjectSaveInput = ProjectPackageSerializationInput & { lifecycleGeneration: number }
type SaveChoice = "save" | "discard" | "cancel"
type SaveOptions = { saveAs?: boolean; automatic?: boolean; fromClose?: boolean }

export function useProjectSaving(options: {
  inputs: ProjectSaveInput[]
  autosaveEnabled: boolean
  imports: Map<string, number>
  onSaved: (input: ProjectSaveInput, result: ProjectPackageSaveResult, savedFiles: SourceFile[] | null) => void
  onValidation: (projectId: string, validation: ProjectValidationPayload | null) => void
}) {
  const latest = useRef(options)
  latest.current = options
  const savedStates = useRef(new Map<string, ProjectDocumentState>())
  const destinations = useRef(new Map<string, string | null>())
  const pending = useRef(new Map<string, Promise<boolean>>())
  const failedAutosaves = useRef(new Set<string>())
  const closingIds = useRef(new Set<string>())
  const guarding = useRef(false)
  const promptResolve = useRef<((choice: SaveChoice) => void) | null>(null)
  const [confirmation, setConfirmation] = useState<{ label: string } | null>(null)
  const [revision, setRevision] = useState(0)

  const inputFor = useCallback((id: string) => latest.current.inputs.find((input) => input.project.id === id), [])
  const isDirty = useCallback((id: string) => {
    const input = inputFor(id)
    return Boolean(input && !sameProjectDocumentState(projectDocumentState(input), savedStates.current.get(id)))
  }, [inputFor])
  const markOpened = useCallback((input: ProjectSaveInput, filePath?: string | null) => {
    failedAutosaves.current.delete(input.project.id)
    closingIds.current.delete(input.project.id)
    savedStates.current.set(input.project.id, projectDocumentState(input))
    destinations.current.set(input.project.id, filePath ?? null)
    setRevision((value) => value + 1)
  }, [])
  const forget = useCallback((id: string) => {
    failedAutosaves.current.delete(id)
    closingIds.current.delete(id)
    savedStates.current.delete(id)
    destinations.current.delete(id)
    forgetStorageSession(id)
    setRevision((value) => value + 1)
  }, [])

  const save = useCallback(async function save(id: string, saveOptions: SaveOptions = {}): Promise<boolean> {
    if (closingIds.current.has(id) || (guarding.current && !saveOptions.fromClose)) return false
    const existing = pending.current.get(id)
    if (existing) {
      if (saveOptions.automatic) return false
      if (!await existing) return false
      if (!saveOptions.saveAs && !isDirty(id)) return true
    }
    if (closingIds.current.has(id) || (guarding.current && !saveOptions.fromClose)) return false
    const input = inputFor(id)
    if (!input) return false
    if (saveOptions.automatic && (guarding.current || !latest.current.autosaveEnabled
      || failedAutosaves.current.has(id) || !destinations.current.get(id) || !isDirty(id))) return false
    let retryAs = false
    const operation = (async () => {
      await Promise.resolve()
      try {
        if (latest.current.imports.has(id) || input.files.some((file) => file.parse?.warnings.some((warning) => ["parse_deferred", "parse_queued", "parse_running"].includes(warning.code)))) {
          if (saveOptions.automatic) return false
          throw new Error("Wait for the calculation files to finish importing, then save again.")
        }
        const persist = saveOptions.automatic ? autosaveProjectPackageToRuntime : saveProjectPackageToRuntime
        const result = await persist({
          ...input,
          desktopApi: window.rxncanvasDesktop,
          saveAs: saveOptions.saveAs,
          setProjectValidation: (validation) => latest.current.onValidation(id, validation),
        })
        if (!result || result.canceled) return false
        const current = inputFor(id)
        if (!current || current.lifecycleGeneration !== input.lifecycleGeneration) return false
        const saved = result.content ? parseProjectPackage(result.content) : null
        const persistedInput = saved ? { ...input, files: sourceFilesWithSavedMetadata(input.files, saved.files, input.files) } : input
        savedStates.current.set(id, projectDocumentState(persistedInput))
        destinations.current.set(id, result.filePath ?? destinations.current.get(id) ?? null)
        failedAutosaves.current.delete(id)
        latest.current.onSaved(input, result, saved?.files ?? null)
        setRevision((value) => value + 1)
        return true
      } catch (error) {
        if (inputFor(id)?.lifecycleGeneration === input.lifecycleGeneration) {
          const title = `Could not save ${input.project.label}`
          const code = error && typeof error === "object" && "code" in error ? error.code : undefined
          const allowSaveAs = code === "document_conflict" || code === "publish_uncertain"
          if (saveOptions.automatic || allowSaveAs) failedAutosaves.current.add(id)
          const message = (error instanceof Error ? error.message : String(error))
            + (failedAutosaves.current.has(id) ? "\n\nAutomatic saving is paused for this project. Save manually to retry." : "")
          if (window.rxncanvasDesktop?.showProjectNotice) {
            try {
              const choice = await window.rxncanvasDesktop.showProjectNotice({ title, message, allowSaveAs })
              retryAs = allowSaveAs && choice.action === "saveAs"
              return false
            } catch { /* Keep the error visible if the native dialog is unavailable. */ }
          }
          latest.current.onValidation(id, {
            title, valid: false, summary: {}, issues: [{
              severity: "error", code: "project_save_failed",
              message,
            }],
          })
        }
        return false
      } finally {
        pending.current.delete(id)
      }
    })()
    pending.current.set(id, operation)
    const saved = await operation
    if (retryAs && inputFor(id)?.lifecycleGeneration === input.lifecycleGeneration) {
      return save(id, { ...saveOptions, saveAs: true, automatic: false, fromClose: saveOptions.fromClose || guarding.current })
    }
    return saved
  }, [inputFor, isDirty])

  const guardProjects = useCallback(async (ids?: string[]): Promise<boolean> => {
    if (guarding.current) return false
    guarding.current = true
    try {
      while (pending.current.size) await Promise.allSettled(pending.current.values())
      const discarded = new Set<string>()
      while (true) {
        const input = latest.current.inputs.find((item) => (!ids || ids.includes(item.project.id))
          && !discarded.has(item.project.id) && isDirty(item.project.id))
        if (!input) {
          for (const item of latest.current.inputs) {
            if (!ids || ids.includes(item.project.id)) closingIds.current.add(item.project.id)
          }
          return true
        }
        const choice = await new Promise<SaveChoice>((resolve) => {
          promptResolve.current = resolve
          setConfirmation({ label: input.project.label })
        })
        if (choice === "cancel") return false
        if (choice === "discard") { discarded.add(input.project.id); continue }
        if (!await save(input.project.id, { fromClose: true })) return false
      }
    } finally {
      guarding.current = false
      setRevision((value) => value + 1)
    }
  }, [isDirty, save])

  const cancelClose = useCallback((id: string) => {
    closingIds.current.delete(id)
    setRevision((value) => value + 1)
  }, [])

  const choose = useCallback((choice: SaveChoice) => {
    const resolve = promptResolve.current
    promptResolve.current = null
    setConfirmation(null)
    resolve?.(choice)
  }, [])

  const dirtyIds: string[] = []
  const dirtyCanvasIds = new Map<string, string[]>()
  for (const input of options.inputs) {
    const current = projectDocumentState(input)
    const saved = savedStates.current.get(input.project.id)
    if (!sameProjectDocumentState(current, saved)) dirtyIds.push(input.project.id)
    dirtyCanvasIds.set(input.project.id, unsavedCanvasIds(current, saved))
  }

  useEffect(() => {
    if (!options.autosaveEnabled || !window.rxncanvasDesktop?.autosaveProjectPackage) return
    const timer = window.setTimeout(() => {
      for (const input of latest.current.inputs) void save(input.project.id, { automatic: true })
    }, 900)
    return () => window.clearTimeout(timer)
  }, [options.autosaveEnabled, options.inputs, revision, save])

  useEffect(() => {
    window.rxncanvasDesktop?.setDocumentEdited?.(dirtyIds.length > 0)
    document.title = `${dirtyIds.length ? "• " : ""}RxnCanvas`
  }, [dirtyIds.join("|")])

  useEffect(() => window.rxncanvasDesktop?.onRequestClose?.(() => {
    void guardProjects().then((approved) => window.rxncanvasDesktop?.confirmClose?.(approved))
  }), [guardProjects])

  useEffect(() => {
    if (window.rxncanvasDesktop) return
    const warn = (event: BeforeUnloadEvent) => {
      if (!latest.current.inputs.some((input) => isDirty(input.project.id))) return
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [isDirty])

  useEffect(() => () => {
    promptResolve.current?.("cancel")
    for (const input of latest.current.inputs) forgetStorageSession(input.project.id)
  }, [])

  return { save, isDirty, dirtyCanvasIds, markOpened, forget, guardProjects, cancelClose, confirmation, choose }
}
