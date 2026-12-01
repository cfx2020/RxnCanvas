import { useRef } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"

export function UnsavedChangesDialog({ label, onChoose }: {
  label: string
  onChoose: (choice: "save" | "discard" | "cancel") => void
}) {
  const save = useRef<HTMLButtonElement>(null)
  return <Dialog open onOpenChange={open => { if (!open) onChoose("cancel") }}>
    <DialogContent onPointerDownOutside={event => event.preventDefault()} onOpenAutoFocus={event => { event.preventDefault(); save.current?.focus() }}>
      <DialogTitle>Save changes to “{label}”?</DialogTitle>
      <DialogDescription className="m-0 mb-1 text-body leading-normal text-muted-foreground">Your changes will be lost if you don’t save them.</DialogDescription>
      <DialogFooter>
        <Button variant="ghost" className="mr-auto" onClick={() => onChoose("discard")}>Don’t Save</Button>
        <Button variant="outline" onClick={() => onChoose("cancel")}>Cancel</Button>
        <Button ref={save} onClick={() => onChoose("save")}>Save</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
