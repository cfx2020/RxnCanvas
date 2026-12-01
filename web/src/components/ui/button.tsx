import type { ComponentProps } from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "ui-control inline-flex shrink-0 items-center justify-center gap-2 rounded-control border border-solid border-transparent text-ui leading-tight font-medium whitespace-nowrap select-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground enabled:hover:bg-(--rxn-accent-strong) enabled:active:brightness-95",
        outline: "border-input bg-popover text-foreground enabled:hover:border-(--rxn-ink-faint) enabled:hover:bg-card enabled:active:bg-muted aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground",
        ghost: "bg-transparent text-muted-foreground enabled:hover:bg-muted enabled:hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
        tool: "bg-transparent text-foreground enabled:hover:bg-muted aria-expanded:bg-muted aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-pressed:shadow-pressed",
        soft: "bg-accent text-accent-foreground enabled:hover:border-(--rxn-line-strong)",
        destructive: "bg-(--rxn-danger-soft) text-destructive enabled:hover:border-destructive",
        row: "w-full justify-start bg-transparent text-left text-foreground enabled:hover:bg-muted aria-expanded:bg-muted aria-pressed:text-accent-foreground aria-[current=true]:text-accent-foreground",
        segment: "bg-transparent text-muted-foreground enabled:hover:text-foreground aria-pressed:border-border aria-pressed:bg-popover aria-pressed:text-foreground aria-pressed:shadow-(--rxn-shadow-sm)",
      },
      size: {
        default: "h-control px-3", sm: "h-compact px-2.5", icon: "size-control p-0", "icon-sm": "size-compact p-0", "icon-xs": "size-6 p-0",
        tool: "h-control min-w-9 rounded-tool px-2", "tool-sm": "size-compact rounded-menu p-0",
        inline: "min-w-0 px-1 py-0.5", row: "min-w-0 gap-3 px-4 py-3 whitespace-normal",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
)

export function Button({ variant, size, className, type = "button", ...props }:
  ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return <button type={type} data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />
}
