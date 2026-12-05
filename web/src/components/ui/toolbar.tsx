import type { ComponentProps, CSSProperties, ReactNode, Ref } from "react"
import { cn } from "@/lib/utils"

export function FloatingToolbar({
  label,
  layout = "horizontal",
  docked,
  className,
  toolbarRef,
  style,
  inert,
  children,
}: {
  label: string
  layout?: "horizontal" | "vertical"
  docked?: "left" | "right"
  className?: string
  toolbarRef?: Ref<HTMLDivElement>
  style?: CSSProperties
  inert?: boolean
  children: ReactNode
}) {
  return (
    <div
      ref={toolbarRef}
      data-slot="floating-toolbar"
      className={cn(
        "floating-toolbar",
        `layout-${layout}`,
        docked && `is-docked dock-${docked}`,
        className,
      )}
      data-layout={layout}
      data-placement={docked ?? "floating"}
      style={style}
      role="toolbar"
      aria-label={label}
      inert={inert}
    >
      {children}
    </div>
  )
}

export function ToolbarDivider({ className, ...props }: ComponentProps<"span">) {
  return <span data-slot="toolbar-divider" className={cn("toolbar-divider", className)} aria-hidden="true" {...props} />
}
