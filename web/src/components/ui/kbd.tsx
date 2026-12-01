import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return <kbd {...props} className={cn("inline-flex min-h-5 min-w-5 items-center justify-center rounded-sm border border-solid border-border bg-card px-1 font-mono text-small leading-none font-normal whitespace-nowrap text-muted-foreground", className)} />
}
