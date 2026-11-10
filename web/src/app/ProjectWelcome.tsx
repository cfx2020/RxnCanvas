import { useState, type FormEvent } from "react"
import { FolderOpen, FolderPlus } from "lucide-react"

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
        <h1 id="welcome-title">Welcome to RxnCanvas</h1>
        <p>Create a project for your calculations, or open a project you already saved.</p>
        {creating ? (
          <form aria-label="Create your first project" onSubmit={(event) => void submit(event)}>
            <label htmlFor="welcome-project-name">Project name</label>
            <input id="welcome-project-name" value={name} onChange={(event) => setName(event.target.value)} autoFocus required disabled={busy} />
            <div className="project-welcome-actions">
              <button type="submit" className="is-primary" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create project"}</button>
              <button type="button" disabled={busy} onClick={() => setCreating(false)}>Cancel</button>
            </div>
          </form>
        ) : (
          <div className="project-welcome-actions">
            <button type="button" className="is-primary" disabled={busy} onClick={() => setCreating(true)}><FolderPlus size={18} />New project</button>
            <button type="button" disabled={busy} onClick={() => void open()}><FolderOpen size={18} />Open project</button>
          </div>
        )}
        <ol>
          <li><strong>Choose a project folder</strong><span>Your graph and imported files stay together.</span></li>
          <li><strong>Import calculation files</strong><span>Add Gaussian, ORCA, or other supported outputs.</span></li>
          <li><strong>Build your reaction path</strong><span>Drag files onto the canvas, connect states, and export your results.</span></li>
        </ol>
      </div>
    </section>
  )
}
