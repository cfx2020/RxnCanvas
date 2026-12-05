import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

const fieldClass = "ui-control box-border min-w-0 rounded-control border border-solid border-input bg-popover px-2.5 text-body font-normal text-foreground placeholder:text-muted-foreground enabled:hover:border-(--rxn-ink-faint)"

export function Input({ compact, className, ...props }: ComponentProps<"input"> & { compact?: boolean }) {
  return <input data-slot="input" className={cn(fieldClass, "w-full", compact ? "h-compact" : "h-control", className)} {...props} />
}

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return <select data-slot="native-select" className={cn(fieldClass, "h-compact", className)} {...props} />
}

export function Checkbox({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return <input {...props} type="checkbox" data-slot="checkbox" className={cn("ui-control m-0 size-4 shrink-0 accent-primary", className)} />
}
