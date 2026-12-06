import type { ComponentProps, ReactNode } from "react"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { SectionLabel } from "./section-label"

export function Sidebar({ className, ...props }: ComponentProps<"aside">) {
  return <aside data-slot="sidebar" className={cn("min-h-0 bg-card font-sans text-foreground", className)} {...props} />
}

export function SidebarGroupLabel({ children, actions, className }: { children: ReactNode; actions?: ReactNode; className?: string }) {
  return <div data-slot="sidebar-group-label" className={cn("flex min-h-7 items-center justify-between gap-2 pl-1", className)}>
    <SectionLabel>{children}</SectionLabel>
    {actions ? <div className="flex items-center gap-px">{actions}</div> : null}
  </div>
}

// One navigable row: the item owns hover, current and open-menu states so the trailing action shares them.
export function SidebarMenuItem({ active, open, className, ...props }: ComponentProps<"div"> & { active?: boolean; open?: boolean }) {
  return <div data-slot="sidebar-menu-item" data-active={active || undefined} data-open={open || undefined}
    className={cn("group/menu-item relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center rounded-(--rxn-radius-sm) text-foreground transition-[background-color,color] duration-140 ease-out motion-reduce:transition-none not-data-active:hover:bg-muted not-data-active:focus-within:bg-muted not-data-active:data-open:bg-muted data-active:bg-accent data-active:text-accent-foreground [&_[data-slot=sidebar-menu-button]_svg]:text-muted-foreground data-active:[&_[data-slot=sidebar-menu-button]_svg]:text-current", className)} {...props} />
}

export function SidebarMenuButton({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button variant="row" size="sm" data-slot="sidebar-menu-button" className={cn("h-7 gap-2 rounded-[inherit] px-1.5 text-inherit enabled:hover:bg-transparent aria-expanded:bg-transparent aria-[current=true]:text-inherit aria-pressed:text-inherit [&>span:not([aria-hidden=true])]:min-w-0 [&>span:not([aria-hidden=true])]:truncate", className)} {...props} />
}

// Revealed on row hover, keyboard focus or while its menu is open; always shown for coarse pointers.
export function SidebarMenuAction({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button variant="ghost" data-slot="sidebar-menu-action" className={cn("mr-0.5 size-7 rounded-control p-0 opacity-0 transition-[opacity,background-color,color] duration-140 ease-out motion-reduce:transition-none focus-visible:opacity-100 group-hover/menu-item:opacity-100 group-focus-within/menu-item:opacity-100 group-data-open/menu-item:opacity-100 pointer-coarse:opacity-100", className)} {...props} />
}

export function SidebarMenuSub({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="sidebar-menu-sub" className={cn("my-0.5 ml-4 grid gap-0.5 border-0 border-l border-solid border-border pl-2 [&>[data-slot=sidebar-menu-item]:not([data-active])]:text-muted-foreground", className)} {...props} />
}
