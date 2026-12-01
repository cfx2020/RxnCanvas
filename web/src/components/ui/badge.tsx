import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

const tones = {
  neutral: "bg-muted text-muted-foreground",
  success: "bg-accent text-accent-foreground",
  warning: "bg-(--rxn-warning-soft) text-(--rxn-warning)",
  danger: "bg-(--rxn-danger-soft) text-destructive",
}

export function Badge({ tone = "neutral", className, ...props }: ComponentProps<"span"> & { tone?: keyof typeof tones }) {
  return <span {...props} data-slot="badge" className={cn("inline-flex h-6 w-fit max-w-full min-w-14 shrink-0 items-center justify-center rounded-menu px-2 text-caption leading-none font-semibold tracking-label uppercase", tones[tone], className)} />
}
