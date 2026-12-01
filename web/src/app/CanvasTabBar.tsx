import { useLayoutEffect, useRef, useState } from "react"
import { Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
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
    <Tabs asChild value={activeTabId} onValueChange={onSelectTab}><nav className="canvas-tab-bar" aria-label="Canvas tabs">
      <TabsList ref={tabListRef} className="canvas-tab-list" aria-label="Project canvases">
        {tabs.map((tab) => {
          const editing = editingTabId === tab.id
          const dirty = dirtyTabIds.includes(tab.id)
          return (
            <span key={tab.id} className={`canvas-tab-shell${tab.id === activeTabId ? " is-active" : ""}${dirty ? " is-dirty" : ""}`}>
              {editing ? (
                <Input compact className={`canvas-tab-input ml-1.5 h-6.5 rounded-[5px] border-primary px-1.5 font-semibold text-(--rxn-ink-strong) enabled:hover:border-primary ${dirty ? "mr-10.75 w-[calc(100%-49px)]" : "mr-7 w-[calc(100%-34px)]"}`}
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
                <TabsTrigger value={tab.id} id={`canvas-tab-${tab.id}`} aria-controls={tab.id === activeTabId ? "current-canvas-panel" : undefined}
                  className={tab.id === activeTabId ? "canvas-tab is-active" : "canvas-tab"}
                  onDoubleClick={() => beginRename(tab)}
                  title={`${tab.label} — Double-click to rename`}
                >
                  {tab.label}
                </TabsTrigger>
              )}
              {dirty ? (
                <span className="canvas-tab-unsaved" role="img" aria-label={`Unsaved changes in ${tab.label}`} title="Unsaved changes" />
              ) : null}
              {tabs.length > 1 ? (
                <Button variant="ghost" size="icon-xs"
                  className="canvas-tab-close absolute top-1.25 right-1.25 size-5.5 rounded-[5px] border-0 text-inherit enabled:hover:bg-border enabled:hover:text-inherit"
                  aria-label={`Close canvas ${tab.label}`}
                  title={`Close ${tab.label}`}
                  onClick={(event) => {
                    event.stopPropagation()
                    onCloseTab(tab.id)
                  }}
                >
                  <X size={14} aria-hidden="true" />
                </Button>
              ) : null}
            </span>
          )
        })}
      </TabsList>
      <Button variant="ghost" size="icon-sm" className="canvas-tab-add mr-2 enabled:hover:bg-border max-[760px]:mr-0" aria-label="New canvas" title="New canvas" onClick={() => onCreateTab()}>
        <Plus size={15} />
      </Button>
    </nav></Tabs>
  )
}
