import { useEffect, useRef } from "react"
import "./projectSaving.css"

export function UnsavedChangesDialog({ label, onChoose }: {
  label: string
  onChoose: (choice: "save" | "discard" | "cancel") => void
}) {
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement
    dialog.current?.querySelector<HTMLButtonElement>("[data-save]")?.focus()
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus() }
  }, [])
  return (
    <div className="project-save-backdrop">
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="unsaved-project-title" className="project-save-dialog"
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.preventDefault(); onChoose("cancel") }
          if (event.key !== "Tab") return
          const buttons = Array.from(event.currentTarget.querySelectorAll("button"))
          const next = event.shiftKey ? buttons.at(-1) : buttons[0]
          if (document.activeElement === (event.shiftKey ? buttons[0] : buttons.at(-1))) { event.preventDefault(); next?.focus() }
        }}>
        <h2 id="unsaved-project-title">Save changes to “{label}”?</h2>
        <p>Your changes will be lost if you don’t save them.</p>
        <div className="project-save-actions">
          <button type="button" onClick={() => onChoose("discard")}>Don’t Save</button>
          <button type="button" onClick={() => onChoose("cancel")}>Cancel</button>
          <button type="button" data-save className="is-primary" onClick={() => onChoose("save")}>Save</button>
        </div>
      </div>
    </div>
  )
}
