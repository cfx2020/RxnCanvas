import { useState } from "react"
import { FolderOpen, FolderPlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CreateProjectForm } from "./CreateProjectForm"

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
          <img
            src="./favicon.svg"
            alt=""
            aria-hidden="true"
            width={80}
            height={80}
            draggable={false}
            className="project-welcome-icon"
          />
          <h1 id="welcome-title">Welcome to RxnCanvas</h1>
          <p>Start a reaction pathway or open a saved .rxncanvas file.</p>
        </header>

        {creating ? (
          <CreateProjectForm onCreate={onCreate} onCancel={() => setCreating(false)} />
        ) : (
          <div className="project-welcome-actions">
            <Button size="row" className="rounded-panel text-body" disabled={busy} onClick={() => setCreating(true)}>
              <FolderPlus size={18} aria-hidden="true" />
              New project
            </Button>
            <Button variant="outline" size="row" className="rounded-panel text-body" disabled={busy} onClick={() => void open()}>
              <FolderOpen size={18} aria-hidden="true" />
              Open project
            </Button>
          </div>
        )}

        <p className="project-welcome-formats">Import Gaussian, ORCA, XYZ and extxyz files</p>
      </div>
    </section>
  )
}
