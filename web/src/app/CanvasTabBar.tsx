import { useLayoutEffect, useRef, useState, type MouseEvent } from "react"
import { EyeOff, PencilLine, Plus, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/dialog"
import { PositionedMenu, PositionedMenuItem, PositionedMenuSeparator } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { CanvasTabState } from "./projectCanvasState"

export function CanvasTabBar({
  tabs,
  totalCanvasCount = tabs.length,
  projectLabel,
  activeTabId,
  dirtyTabIds,
  onSelectTab,
  onCreateTab,
  onRenameTab,
  onCloseTab,
  onDeleteTab,
}: {
  tabs: CanvasTabState[]
  totalCanvasCount?: number
  projectLabel?: string
  activeTabId: string
  dirtyTabIds: string[]
  onSelectTab: (tabId: string) => void
  onCreateTab: () => void
  onRenameTab: (tabId: string, label: string) => void
  onCloseTab: (tabId: string) => void
  onDeleteTab?: (tabId: string) => void
}) {
  const [editingTabId, setEditingTabId] = useState<string | null>(null)
  const [draftLabel, setDraftLabel] = useState("")
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; tabId: string } | null>(null)
  const [deleteConfirmTabId, setDeleteConfirmTabId] = useState<string | null>(null)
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

  const openTabContextMenu = (tab: CanvasTabState, event: MouseEvent<HTMLElement>) => {
    event.preventDefault()
    event.stopPropagation()
    setDeleteConfirmTabId(null)
    setContextMenu({ x: event.clientX, y: event.clientY, tabId: tab.id })
  }

  const canDeleteAnyCanvas = Boolean(onDeleteTab) && totalCanvasCount > 1

  return (
    <>
    <Tabs asChild value={activeTabId} onValueChange={onSelectTab}><nav className="canvas-tab-bar" aria-label="Canvas tabs">
      <TabsList ref={tabListRef} className="canvas-tab-list" aria-label="Project canvases">
        {tabs.map((tab) => {
          const editing = editingTabId === tab.id
          const dirty = dirtyTabIds.includes(tab.id)
          const active = tab.id === activeTabId
          const closable = tabs.length > 1
          return (
            <span
              key={tab.id}
              className={`canvas-tab-shell${active ? " is-active" : ""}${dirty ? " is-dirty" : ""}${closable ? " is-closable" : ""}${editing ? " is-editing" : ""}`}
              onContextMenu={(event) => openTabContextMenu(tab, event)}
            >
              {editing ? (
                <Input
                  compact
                  className="canvas-tab-input h-[22px] min-w-0 flex-1 rounded-[5px] border-primary bg-popover px-1.5 text-ui font-semibold text-(--rxn-ink-strong) enabled:hover:border-primary"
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
                <TabsTrigger
                  variant="canvas"
                  value={tab.id}
                  id={`canvas-tab-${tab.id}`}
                  aria-controls={active ? "current-canvas-panel" : undefined}
                  className={active ? "canvas-tab is-active" : "canvas-tab"}
                  onDoubleClick={() => beginRename(tab)}
                  title={`${tab.label} — Double-click to rename`}
                >
                  <span className="canvas-tab-label">{tab.label}</span>
                </TabsTrigger>
              )}
              {dirty ? (
                <span className="canvas-tab-unsaved" role="img" aria-label={`Unsaved changes in ${tab.label}`} title="Unsaved changes" />
              ) : null}
              {closable ? (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="canvas-tab-close size-5 shrink-0 rounded-[5px] border-0 p-0 text-inherit enabled:hover:bg-[color-mix(in_srgb,var(--rxn-ink)_10%,transparent)] enabled:hover:text-(--rxn-ink-strong)"
                  aria-label={`Close canvas tab ${tab.label}`}
                  title={`Close tab (keeps “${tab.label}” in sidebar)`}
                  onClick={(event) => {
                    event.stopPropagation()
                    onCloseTab(tab.id)
                  }}
                >
                  <X size={12.5} strokeWidth={2} aria-hidden="true" />
                </Button>
              ) : null}
            </span>
          )
        })}
      </TabsList>
      <Button variant="ghost" size="icon-sm" className="canvas-tab-add mr-1 enabled:hover:bg-(--rxn-canvas-tab-hover-bg) max-[760px]:mr-0" aria-label="New canvas" title="New canvas" onClick={() => onCreateTab()}>
        <Plus size={15} />
      </Button>
    </nav></Tabs>
    {contextMenu ? (() => {
      const targetTab = tabs.find((item) => item.id === contextMenu.tabId)
      if (!targetTab) return null
      const closable = tabs.length > 1
      return (
        <PositionedMenu
          x={contextMenu.x}
          y={contextMenu.y}
          label={`Tab actions for ${targetTab.label}`}
          onClose={() => setContextMenu(null)}
        >
          <PositionedMenuItem
            onSelect={() => {
              setContextMenu(null)
              beginRename(targetTab)
            }}
          >
            <PencilLine size={14} aria-hidden="true" />
            <span>Rename canvas</span>
          </PositionedMenuItem>
          {closable ? (
            <PositionedMenuItem
              onSelect={() => {
                setContextMenu(null)
                onCloseTab(targetTab.id)
              }}
            >
              <EyeOff size={14} aria-hidden="true" />
              <span>Close tab</span>
            </PositionedMenuItem>
          ) : null}
          {onDeleteTab ? (
            <>
              <PositionedMenuSeparator />
              <PositionedMenuItem
                destructive
                disabled={!canDeleteAnyCanvas}
                title={!canDeleteAnyCanvas ? "A project must keep at least one canvas" : undefined}
                onSelect={() => {
                  if (!canDeleteAnyCanvas) return
                  setContextMenu(null)
                  setDeleteConfirmTabId(targetTab.id)
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Delete canvas</span>
              </PositionedMenuItem>
            </>
          ) : null}
        </PositionedMenu>
      )
    })() : null}
    {deleteConfirmTabId ? (() => {
      const confirmTab = tabs.find((item) => item.id === deleteConfirmTabId)
      if (!confirmTab) return null
      return (
        <ConfirmDialog
          title={`Delete canvas “${confirmTab.label}”?`}
          description={`Permanently deletes this canvas and its graph layout from ${projectLabel ? `“${projectLabel}”` : "the current project"}.`}
          note="Imported source files in the project and saved files on disk are not deleted."
          confirmLabel="Delete canvas"
          returnFocusTo={document.getElementById(`canvas-tab-${confirmTab.id}`)}
          onCancel={() => setDeleteConfirmTabId(null)}
          onConfirm={() => {
            const id = confirmTab.id
            setDeleteConfirmTabId(null)
            onDeleteTab?.(id)
          }}
        />
      )
    })() : null}
    </>
  )
}
