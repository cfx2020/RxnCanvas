import type { ComponentProps } from "react"
import * as Primitive from "@radix-ui/react-tabs"
import { cn } from "@/lib/utils"

export const Tabs = Primitive.Root

export function TabsList({
  variant = "default",
  className,
  ...props
}: ComponentProps<typeof Primitive.List> & { variant?: "default" | "sidebar" }) {
  return (
    <Primitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(
        variant === "sidebar" &&
          "relative inline-flex h-[30px] max-w-full items-center gap-0.5 rounded-[9px] bg-(--rxn-tab-track) p-[2px]",
        className,
      )}
      {...props}
    />
  )
}

// Radix focuses the trigger from script on mousedown, which Chromium treats as :focus-visible.
// Mark pointer-originated focus so only keyboard focus draws the ring.
export function TabsTrigger({
  variant = "default",
  className,
  onPointerDown,
  onKeyDown,
  onBlur,
  ...props
}: ComponentProps<typeof Primitive.Trigger> & { variant?: "default" | "sidebar" | "canvas" }) {
  return <Primitive.Trigger data-slot="tabs-trigger" data-variant={variant}
    className={cn(
      variant === "sidebar"
        ? "ui-control relative z-[1] inline-flex h-[26px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] border border-transparent bg-transparent px-2 text-ui font-medium whitespace-nowrap text-muted-foreground transition-[background-color,color,border-color,box-shadow,transform] duration-150 ease-out hover:bg-[color-mix(in_srgb,var(--rxn-ink)_6%,transparent)] hover:text-foreground active:scale-[0.97] data-[state=active]:border-(--rxn-tab-active-border) data-[state=active]:bg-(--rxn-tab-active-bg) data-[state=active]:font-semibold data-[state=active]:text-(--rxn-ink-strong) data-[state=active]:shadow-(--rxn-tab-active-shadow) data-[state=active]:hover:bg-(--rxn-tab-active-bg) data-[state=active]:[&>svg]:text-primary data-pointer-focus:focus-visible:outline-none motion-reduce:transition-none motion-reduce:active:scale-100"
        : variant === "canvas"
          ? "ui-control inline-flex h-full min-w-0 flex-1 cursor-pointer items-center border-0 bg-transparent p-0 text-left text-ui font-medium text-inherit focus-visible:outline-none data-[state=active]:font-semibold"
          : "ui-control cursor-default rounded-[inherit] border-0 bg-transparent text-body font-semibold text-inherit data-pointer-focus:focus-visible:outline-none",
      className,
    )}
    onPointerDown={(event) => { event.currentTarget.dataset.pointerFocus = ""; onPointerDown?.(event) }}
    onKeyDown={(event) => { delete event.currentTarget.dataset.pointerFocus; onKeyDown?.(event) }}
    onBlur={(event) => { delete event.currentTarget.dataset.pointerFocus; onBlur?.(event) }}
    {...props} />
}
