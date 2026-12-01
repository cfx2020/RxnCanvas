import { useRef, useState } from "react"
import { Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { SectionLabel } from "@/components/ui/section-label"

export type WorkbenchCommand = {
  id: string
  label: string
  group: "Tools" | "View" | "Project" | "Edit"
  shortcut?: string
  enabled?: boolean
  run: () => void
}

export function CommandPalette({ commands, onClose }: { commands: WorkbenchCommand[]; onClose: () => void }) {
  const [query, setQuery] = useState("")
  const chosen = useRef<WorkbenchCommand | null>(null)
  const search = query.trim().toLocaleLowerCase()
  const filtered = commands.filter(command => `${command.label} ${command.group}`.toLocaleLowerCase().includes(search))

  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent aria-describedby={undefined} className="top-[min(18vh,150px)] w-[min(35rem,calc(100vw-2rem))] max-h-[min(620px,70dvh)] translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-(--rxn-radius-lg) p-0" onCloseAutoFocus={() => chosen.current?.run()}>
      <DialogTitle className="sr-only">Command palette</DialogTitle>
      <label className="flex min-h-14 items-center gap-3 border-b border-solid border-border px-4.5 text-muted-foreground focus-within:shadow-[inset_0_0_0_2px_color-mix(in_srgb,var(--rxn-accent)_42%,transparent)]">
        <Search size={17} aria-hidden="true" />
        <Input type="search" aria-label="Search commands" name="command-search" autoComplete="off" spellCheck={false}
          className="h-auto border-0 bg-transparent px-0 text-subtitle text-(--rxn-ink-strong) focus-visible:outline-none"
          aria-controls="command-palette-results" placeholder="Search commands…" value={query} onChange={event => setQuery(event.target.value)} />
        <Kbd aria-hidden="true">Esc</Kbd>
      </label>
      <div id="command-palette-results" className="grid min-h-0 content-start gap-0.5 overflow-auto overscroll-contain p-2" role="group" aria-label="Commands">
        {filtered.map(command => <Button key={command.id} variant="row" size="sm" disabled={command.enabled === false}
          className="h-auto min-h-12 justify-between gap-4 rounded-menu px-3 py-1.5 text-body"
          onClick={() => { chosen.current = command; onClose() }}>
          <span className="grid gap-0.5"><SectionLabel className="text-caption">{command.group}</SectionLabel>{command.label}</span>
          {command.shortcut && <Kbd>{command.shortcut}</Kbd>}
        </Button>)}
        {!filtered.length && <p role="status" className="m-0 p-7 text-center text-muted-foreground">No matching commands</p>}
      </div>
    </DialogContent>
  </Dialog>
}
