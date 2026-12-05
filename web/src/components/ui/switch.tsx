import type { ReactNode } from "react"
import { Button } from "./button"

export function Switch({ children, checked, disabled, onCheckedChange }: {
  children: ReactNode; checked: boolean; disabled?: boolean; onCheckedChange: (checked: boolean) => void
}) {
  return <Button variant="row" size="sm" role="switch" aria-checked={checked} disabled={disabled}
    className="h-8 rounded-(--rxn-radius-sm) px-2.5" onClick={() => onCheckedChange(!checked)}>
    <span className="min-w-0 flex-1 whitespace-normal">{children}</span>
    <span aria-hidden="true" data-checked={checked} className="flex h-4 w-7 shrink-0 items-center rounded-full bg-(--rxn-ink-faint) px-0.5 data-[checked=true]:justify-end data-[checked=true]:bg-primary">
      <span className="size-3 rounded-full bg-popover" />
    </span>
  </Button>
}
