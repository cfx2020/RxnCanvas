import { Button } from "@/components/ui/button"
import { useState } from "react"
import { CreateProjectForm } from "./CreateProjectForm"
import { ChevronRight, Download, FileUp, FolderOpen, FolderPlus, GitBranch } from "lucide-react"

// The second action draws the divider; the base Button border stays transparent elsewhere.
const welcomeAction = "project-welcome-action min-h-[78px] gap-4 rounded-none px-5 py-4 [&+&]:border-t-border"

export function ProjectWelcome({ onCreate, onOpen }: {
  onCreate: (label: string) => boolean | Promise<boolean>
  onOpen: () => Promise<void>
}) {
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)

  const open = async () => {
    if (busy) return
    setBusy(true)
    try {
      await onOpen()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="project-welcome" aria-labelledby="welcome-title">
      <div className="project-welcome-content">
        <header className="project-welcome-heading">
          <svg className="project-welcome-diagram" viewBox="0 0 156 56" fill="none" aria-hidden="true">
            <path d="M33 39C48 39 48 15 62 15M94 15C109 15 109 39 123 39" />
            <rect x="1" y="28" width="32" height="22" rx="5" />
            <rect x="62" y="4" width="32" height="22" rx="5" className="project-welcome-diagram-state" />
            <rect x="123" y="28" width="32" height="22" rx="5" />
            <path d="M10 39H24M71 15H85M132 39H146" />
          </svg>
          <h1 id="welcome-title">Welcome to RxnCanvas</h1>
          <p>Bring your calculations together on a reaction canvas.</p>
        </header>
        {creating ? (
          <CreateProjectForm onCreate={onCreate} onCancel={() => setCreating(false)} />
        ) : (
          <div className="project-welcome-actions">
            <Button variant="row" size="row" className={welcomeAction} aria-label="New project" aria-describedby="welcome-create-description" disabled={busy} onClick={() => setCreating(true)}>
              <FolderPlus size={20} aria-hidden="true" />
              <span><strong>New project</strong><span id="welcome-create-description">Start with an empty canvas.</span></span>
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
            <Button variant="row" size="row" className={welcomeAction} aria-label="Open project" aria-describedby="welcome-open-description" disabled={busy} onClick={() => void open()}>
              <FolderOpen size={20} aria-hidden="true" />
              <span><strong>Open project</strong><span id="welcome-open-description">Continue from a saved project.</span></span>
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
        )}
        <ol className="project-welcome-guide" aria-label="Getting started">
          <li><FileUp size={16} aria-hidden="true" /><div><strong>Import calculations</strong><span>Add Gaussian, ORCA or other supported outputs.</span></div></li>
          <li><GitBranch size={16} aria-hidden="true" /><div><strong>Connect states</strong><span>Drag files onto the canvas and build your reaction path.</span></div></li>
          <li><Download size={16} aria-hidden="true" /><div><strong>Export results</strong><span>Save your graph, structures and energy tables.</span></div></li>
        </ol>
      </div>
    </section>
  )
}
