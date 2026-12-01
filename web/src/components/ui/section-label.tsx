import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

export function SectionLabel({ className, ...props }: ComponentProps<"span">) {
  return <span data-slot="section-label" className={cn("text-small leading-none font-semibold tracking-label text-muted-foreground uppercase", className)} {...props} />
}
