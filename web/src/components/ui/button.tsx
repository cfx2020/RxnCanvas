import type { ComponentProps } from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

export const buttonVariants = cva(
  "ui-control inline-flex shrink-0 items-center justify-center gap-2 rounded-control border border-solid border-transparent text-ui leading-tight font-medium whitespace-nowrap select-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground enabled:hover:bg-(--rxn-accent-strong) enabled:active:brightness-95",
        outline: "border-input bg-popover text-foreground enabled:hover:border-(--rxn-ink-faint) enabled:hover:bg-card enabled:active:bg-muted aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground",
        ghost: "bg-transparent text-muted-foreground enabled:hover:bg-muted enabled:hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground",
        tool: "bg-transparent text-foreground enabled:hover:bg-muted enabled:hover:text-(--rxn-ink-strong) aria-expanded:bg-muted aria-expanded:text-(--rxn-ink-strong) data-[state=open]:bg-muted data-[state=open]:text-(--rxn-ink-strong) aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-pressed:shadow-pressed",
        select: "border-border/80 bg-muted/55 text-(--rxn-ink-strong) enabled:hover:border-(--rxn-line-strong) enabled:hover:bg-popover enabled:hover:text-(--rxn-ink-strong) aria-expanded:border-primary/40 aria-expanded:bg-accent aria-expanded:text-accent-foreground aria-expanded:shadow-pressed data-[state=open]:border-primary/40 data-[state=open]:bg-accent data-[state=open]:text-accent-foreground data-[state=open]:shadow-pressed [&_[data-chevron]]:text-muted-foreground [&_[data-chevron]]:transition-transform [&_[data-chevron]]:duration-150 aria-expanded:[&_[data-chevron]]:rotate-180 aria-expanded:[&_[data-chevron]]:text-current data-[state=open]:[&_[data-chevron]]:rotate-180 data-[state=open]:[&_[data-chevron]]:text-current",
        soft: "bg-accent text-accent-foreground enabled:hover:border-(--rxn-line-strong)",
        destructive: "bg-(--rxn-danger-soft) text-destructive enabled:hover:border-destructive",
        row: "w-full justify-start bg-transparent text-left text-foreground enabled:hover:bg-muted aria-expanded:bg-muted aria-pressed:text-accent-foreground aria-[current=true]:text-accent-foreground",
        segment: "bg-transparent text-muted-foreground enabled:hover:text-(--rxn-ink-strong) aria-pressed:border-border/80 aria-pressed:bg-popover aria-pressed:text-accent-foreground aria-pressed:shadow-[0_1px_2px_rgba(16,37,53,0.08)]",
      },
      size: {
        default: "h-control px-3",
        sm: "h-compact px-2.5",
        icon: "size-control p-0",
        "icon-sm": "size-compact p-0",
        "icon-xs": "size-6 p-0",
        tool: "h-control min-w-control rounded-tool px-2",
        "tool-sm": "size-compact rounded-(--rxn-radius-sm) p-0",
        segment: "h-compact rounded-(--rxn-radius-sm) px-2.5",
        "segment-icon": "size-compact rounded-(--rxn-radius-sm) p-0",
        inline: "min-w-0 px-1 py-0.5",
        row: "min-w-0 gap-3 px-4 py-3 whitespace-normal",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
)

export function Button({ variant, size, className, type = "button", ...props }:
  ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return <button type={type} data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />
}
