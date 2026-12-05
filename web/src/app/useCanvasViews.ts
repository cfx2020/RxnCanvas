import { useCallback, useRef, useState, type RefObject } from "react"
import type { ComparisonPresentation } from "./pathComparison/PathComparison"
import type { WorkbenchViewMode } from "./projectWorkspace"

type CanvasView = {
  projectId: string
  mode: WorkbenchViewMode
  structuresOpen: boolean
}

export function useCanvasViews(projectId: string, canvasId: string) {
  const [views, setViews] = useState<ReadonlyMap<string, CanvasView>>(() => new Map())
  // Presentation refs are stable per project/canvas and addressable before that canvas renders,
  // so a background comparison append can seed its own undo history.
  const presentations = useRef(new Map<string, RefObject<ComparisonPresentation>>())
  const key = JSON.stringify([projectId, canvasId])
  const current = views.get(key)

  const comparisonFor = useCallback((project: string, canvas: string): RefObject<ComparisonPresentation> => {
    const presentationKey = JSON.stringify([project, canvas])
    const existing = presentations.current.get(presentationKey)
    if (existing) return existing
    const created = { current: {} }
    presentations.current.set(presentationKey, created)
    return created
  }, [])

  const update = useCallback((patch: Partial<Pick<CanvasView, "mode" | "structuresOpen">>) => {
    setViews(previous => {
      const view = previous.get(key) ?? { projectId, mode: "canvas", structuresOpen: true }
      return new Map(previous).set(key, { ...view, ...patch })
    })
  }, [key, projectId])
  const setViewMode = useCallback((mode: WorkbenchViewMode) => update({ mode }), [update])
  const forgetViews = useCallback((project: string, canvas?: string) => {
    for (const presentationKey of presentations.current.keys()) {
      const [presentationProject, presentationCanvas] = JSON.parse(presentationKey) as [string, string]
      if (presentationProject !== project) continue
      if (canvas !== undefined && presentationCanvas !== canvas) continue
      presentations.current.delete(presentationKey)
    }
    setViews(previous => {
      const next = new Map(previous)
      if (canvas !== undefined) next.delete(JSON.stringify([project, canvas]))
      else for (const [id, view] of next) if (view.projectId === project) next.delete(id)
      return next
    })
  }, [])

  return {
    key, viewMode: current?.mode ?? "canvas", setViewMode, comparison: comparisonFor(projectId, canvasId), comparisonFor,
    structuresOpen: current?.structuresOpen ?? true, setStructuresOpen: (open: boolean) => update({ structuresOpen: open }), forgetViews,
  }
}
