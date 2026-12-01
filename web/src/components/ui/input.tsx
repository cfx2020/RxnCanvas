import type { ComponentProps } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

const fieldClass = "ui-control box-border min-w-0 rounded-control border border-solid border-input bg-popover px-2.5 text-body font-normal text-foreground placeholder:text-muted-foreground enabled:hover:border-(--rxn-ink-faint)"

export function Input({ compact, className, ...props }: ComponentProps<"input"> & { compact?: boolean }) {
  return <input data-slot="input" className={cn(fieldClass, "w-full", compact ? "h-compact" : "h-control", className)} {...props} />
}

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return <select data-slot="native-select" className={cn(fieldClass, "h-compact", className)} {...props} />
}

// Compact choice inside a floating toolbar: a pill with its own chevron instead of the OS select chrome.
export function PillSelect({ className, ...props }: ComponentProps<"select">) {
  return <span data-slot="pill-select" className="relative inline-flex shrink-0 items-center rounded-full border border-solid border-border bg-muted/60 p-0.5 text-muted-foreground">
    <select className={cn("ui-control h-7 max-w-24 cursor-default appearance-none rounded-full border-0 bg-transparent py-0 pr-6 pl-2.5 text-small font-semibold text-foreground enabled:hover:bg-accent enabled:hover:text-accent-foreground", className)} {...props} />
    <ChevronDown aria-hidden="true" size={12} strokeWidth={2.25} className="pointer-events-none absolute right-2" />
  </span>
}

export function Checkbox({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return <input {...props} type="checkbox" data-slot="checkbox" className={cn("ui-control m-0 size-4 shrink-0 accent-primary", className)} />
}
