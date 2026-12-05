import { useState } from "react"
import { ArrowUpRight, FolderOpen, FolderPlus } from "lucide-react"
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
            width={52}
            height={52}
            draggable={false}
            className="project-welcome-icon"
          />
          <h1 id="welcome-title">Welcome to RxnCanvas</h1>
          <p>Create a workspace or open a saved .rxncanvas file.</p>
        </header>

        {creating ? (
          <CreateProjectForm onCreate={onCreate} onCancel={() => setCreating(false)} />
        ) : (
          <div className="project-welcome-actions">
            <Button
              variant="ghost"
              size="row"
              className="project-welcome-card is-primary"
              aria-label="New project"
              aria-describedby="welcome-create-description"
              disabled={busy}
              onClick={() => setCreating(true)}
            >
              <span className="project-welcome-card-top">
                <span className="project-welcome-card-badge is-accent" aria-hidden="true">
                  <FolderPlus size={18} />
                </span>
                <ArrowUpRight size={15} className="project-welcome-card-arrow" aria-hidden="true" />
              </span>
              <span className="project-welcome-card-copy">
                <strong>New project</strong>
                <span id="welcome-create-description">Empty reaction canvas</span>
              </span>
            </Button>

            <Button
              variant="ghost"
              size="row"
              className="project-welcome-card"
              aria-label="Open project"
              aria-describedby="welcome-open-description"
              disabled={busy}
              onClick={() => void open()}
            >
              <span className="project-welcome-card-top">
                <span className="project-welcome-card-badge" aria-hidden="true">
                  <FolderOpen size={18} />
                </span>
                <ArrowUpRight size={15} className="project-welcome-card-arrow" aria-hidden="true" />
              </span>
              <span className="project-welcome-card-copy">
                <strong>Open project</strong>
                <span id="welcome-open-description">Continue from .rxncanvas</span>
              </span>
            </Button>
          </div>
        )}

        <p className="project-welcome-formats">Gaussian · ORCA · MAPLE · .rxncanvas</p>
      </div>
    </section>
  )
}
