import { useId, useRef, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export function CreateProjectForm({ onCreate, onCancel, compact = false, autoFocus = true }: {
  onCreate: (name: string) => boolean | void | Promise<boolean | void>
  onCancel: () => void
  compact?: boolean
  autoFocus?: boolean
}) {
  const inputId = useId()
  const submitting = useRef(false)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting.current || !name.trim()) return
    submitting.current = true
    setBusy(true)
    try {
      if (await onCreate(name.trim()) !== false) onCancel()
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  return <form aria-label="Create project" className={`grid gap-2 rounded-panel border border-solid bg-card text-foreground ${compact ? "border-border p-2 text-ui" : "border-(--rxn-panel-border) p-4 text-body shadow-(--rxn-shadow-sm)"}`} onSubmit={submit}>
    <label className="font-medium" htmlFor={inputId}>Project name</label>
    <Input id={inputId} value={name} compact={compact} onChange={event => setName(event.target.value)} autoFocus={autoFocus} autoComplete="off" required disabled={busy} />
    <div className={`flex flex-wrap justify-end gap-2${compact ? "" : " mt-2"}`}>
      <Button variant="outline" size={compact ? "sm" : "default"} disabled={busy} onClick={onCancel}>Cancel</Button>
      <Button type="submit" size={compact ? "sm" : "default"} disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create project"}</Button>
    </div>
  </form>
}
