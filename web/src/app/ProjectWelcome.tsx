import { useState, type FormEvent } from "react"
import { ChevronRight, Download, FileUp, FolderOpen, FolderPlus, GitBranch } from "lucide-react"
import "./projectWelcome.css"

export function ProjectWelcome({ onCreate, onOpen }: {
  onCreate: (label: string) => boolean | Promise<boolean>
  onOpen: () => Promise<void>
}) {
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState("")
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

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      await onCreate(name.trim())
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
          <form className="project-welcome-create" aria-label="Create your first project" onSubmit={(event) => void submit(event)}>
            <label htmlFor="welcome-project-name">Project name</label>
            <input id="welcome-project-name" value={name} onChange={(event) => setName(event.target.value)} autoFocus autoComplete="off" required disabled={busy} />
            <p>You can import calculation files after creating the project.</p>
            <div className="project-welcome-form-actions">
              <button type="button" className="project-welcome-button" disabled={busy} onClick={() => setCreating(false)}>Cancel</button>
              <button type="submit" className="project-welcome-button is-primary" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create project"}</button>
            </div>
          </form>
        ) : (
          <div className="project-welcome-actions">
            <button type="button" className="project-welcome-action" aria-label="New project" aria-describedby="welcome-create-description" disabled={busy} onClick={() => setCreating(true)}>
              <FolderPlus size={20} aria-hidden="true" />
              <span><strong>New project</strong><span id="welcome-create-description">Start with an empty canvas.</span></span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <button type="button" className="project-welcome-action" aria-label="Open project" aria-describedby="welcome-open-description" disabled={busy} onClick={() => void open()}>
              <FolderOpen size={20} aria-hidden="true" />
              <span><strong>Open project</strong><span id="welcome-open-description">Continue from a saved project.</span></span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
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
