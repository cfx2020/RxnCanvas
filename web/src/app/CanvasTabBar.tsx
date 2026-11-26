import { useLayoutEffect, useRef, useState } from "react"
import { Plus, X } from "lucide-react"
import type { CanvasTabState } from "./projectCanvasState"

export function CanvasTabBar({
  tabs,
  activeTabId,
  dirtyTabIds,
  onSelectTab,
  onCreateTab,
  onRenameTab,
  onCloseTab,
}: {
  tabs: CanvasTabState[]
  activeTabId: string
  dirtyTabIds: string[]
  onSelectTab: (tabId: string) => void
  onCreateTab: () => void
  onRenameTab: (tabId: string, label: string) => void
  onCloseTab: (tabId: string) => void
}) {
  const [editingTabId, setEditingTabId] = useState<string | null>(null)
  const [draftLabel, setDraftLabel] = useState("")
  const tabListRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const list = tabListRef.current
    const active = list?.querySelector<HTMLElement>(".canvas-tab-shell.is-active")
    if (!list || !active) return
    const revealActiveTab = () => {
      if (active.offsetLeft < list.scrollLeft) {
        list.scrollLeft = active.offsetLeft
      } else if (active.offsetLeft + active.offsetWidth > list.scrollLeft + list.clientWidth) {
        list.scrollLeft = active.offsetLeft + active.offsetWidth - list.clientWidth
      }
    }
    revealActiveTab()
    const observer = new ResizeObserver(revealActiveTab)
    observer.observe(list)
    return () => observer.disconnect()
  }, [activeTabId, tabs.length])

  const beginRename = (tab: CanvasTabState) => {
    setEditingTabId(tab.id)
    setDraftLabel(tab.label)
  }
  const submitRename = (tab: CanvasTabState) => {
    const next = draftLabel.trim()
    if (next && next !== tab.label) onRenameTab(tab.id, next)
    setEditingTabId(null)
    setDraftLabel("")
  }

  return (
    <nav className="canvas-tab-bar" aria-label="Canvas tabs">
      <div ref={tabListRef} className="canvas-tab-list" role="tablist" aria-label="Project canvases">
        {tabs.map((tab) => {
          const editing = editingTabId === tab.id
          const dirty = dirtyTabIds.includes(tab.id)
          return (
            <span key={tab.id} className={`canvas-tab-shell${tab.id === activeTabId ? " is-active" : ""}${dirty ? " is-dirty" : ""}`}>
              {editing ? (
                <input
                  className="canvas-tab-input"
                  aria-label={`Rename canvas ${tab.label}`}
                  value={draftLabel}
                  onChange={(event) => setDraftLabel(event.currentTarget.value)}
                  onBlur={() => submitRename(tab)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur()
                    if (event.key === "Escape") {
                      setEditingTabId(null)
                      setDraftLabel("")
                    }
                  }}
                  autoFocus
                />
              ) : (
                <button
                  type="button"
                  role="tab"
                  className={tab.id === activeTabId ? "canvas-tab is-active" : "canvas-tab"}
                  aria-selected={tab.id === activeTabId}
                  onClick={() => onSelectTab(tab.id)}
                  onDoubleClick={() => beginRename(tab)}
                  title={`${tab.label} — Double-click to rename`}
                >
                  {tab.label}
                </button>
              )}
              {dirty ? (
                <span className="canvas-tab-unsaved" role="img" aria-label={`Unsaved changes in ${tab.label}`} title="Unsaved changes" />
              ) : null}
              {tabs.length > 1 ? (
                <button
                  type="button"
                  className="canvas-tab-close"
                  aria-label={`Close canvas ${tab.label}`}
                  title={`Close ${tab.label}`}
                  onClick={(event) => {
                    event.stopPropagation()
                    onCloseTab(tab.id)
                  }}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              ) : null}
            </span>
          )
        })}
      </div>
      <button type="button" className="canvas-tab-add" aria-label="New canvas" title="New canvas" onClick={() => onCreateTab()}>
        <Plus size={15} />
      </button>
    </nav>
  )
}
