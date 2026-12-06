import { useRef, type ComponentProps, type ReactNode } from "react"
import * as Primitive from "@radix-ui/react-dialog"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { useOverlayFocus } from "./overlay-focus"

export const Dialog = Primitive.Root
export const DialogDescription = Primitive.Description

export function DialogTitle({ className, ...props }: ComponentProps<typeof Primitive.Title>) {
  return <Primitive.Title className={cn("m-0 text-subtitle leading-tight font-semibold wrap-anywhere text-(--rxn-ink-strong)", className)} {...props} />
}

export function DialogFooter({ className, ...props }: ComponentProps<"footer">) {
  return <footer className={cn("flex flex-wrap items-center justify-end gap-2 pt-2", className)} {...props} />
}

export function DialogContent({ className, returnFocusTo, onCloseAutoFocus, onOpenAutoFocus, ...props }: ComponentProps<typeof Primitive.Content> & { returnFocusTo?: HTMLElement | null }) {
  const focus = useOverlayFocus(returnFocusTo)
  return <Primitive.Portal>
    <Primitive.Overlay data-slot="dialog-overlay" className="ui-floating fixed inset-0 bg-black/25" />
    <Primitive.Content data-slot="dialog-content" aria-modal="true" onEscapeKeyDown={event => event.stopPropagation()} onOpenAutoFocus={event => {
      focus.onOpenAutoFocus(event)
      onOpenAutoFocus?.(event)
    }} onCloseAutoFocus={event => {
      focus.onCloseAutoFocus(event)
      onCloseAutoFocus?.(event)
    }} className={cn("ui-floating fixed left-1/2 top-1/2 grid max-h-[calc(100dvh-2rem)] w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 gap-3 overflow-auto rounded-panel border border-solid border-border bg-popover p-5 font-sans text-body text-foreground shadow-dialog outline-none", className)} {...props} />
  </Primitive.Portal>
}

export function ConfirmDialog({
  title,
  description,
  note,
  confirmLabel,
  returnFocusTo,
  onCancel,
  onConfirm,
}: {
  title: ReactNode
  description: ReactNode
  note?: ReactNode
  confirmLabel: string
  returnFocusTo?: HTMLElement | null
  onCancel: () => void
  onConfirm: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open onOpenChange={nextOpen => { if (!nextOpen) onCancel() }}>
      <DialogContent
        role="alertdialog"
        returnFocusTo={returnFocusTo}
        onOpenAutoFocus={event => {
          event.preventDefault()
          cancelRef.current?.focus()
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="m-0 text-body leading-normal text-muted-foreground">
          {description}
        </DialogDescription>
        {note ? (
          <p className="m-0 rounded-(--rxn-radius-sm) border border-solid border-border bg-card px-3 py-2 text-ui leading-snug text-muted-foreground">
            {note}
          </p>
        ) : null}
        <DialogFooter>
          <Button ref={cancelRef} variant="outline" onClick={onCancel}>Cancel</Button>
          <Button variant="destructive" onClick={onConfirm}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
