import type { ReactNode } from "react"
import type { LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"

export function EmptyState({ icon: Icon, title, description, className }: {
  icon: LucideIcon; title: string; description?: ReactNode; className?: string
}) {
  return <div data-slot="empty" className={cn("grid min-w-0 justify-items-center gap-1.5 px-3 py-5 text-center font-sans", className)}>
    <Icon aria-hidden="true" size={22} strokeWidth={1.5} className="mb-1 text-muted-foreground" />
    <strong className="text-body font-medium text-foreground">{title}</strong>
    {description && <span className="text-ui leading-normal text-muted-foreground">{description}</span>}
  </div>
}
