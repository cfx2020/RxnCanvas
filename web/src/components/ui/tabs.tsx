import type { ComponentProps } from "react"
import * as Primitive from "@radix-ui/react-tabs"
import { cn } from "@/lib/utils"

export const Tabs = Primitive.Root
export const TabsList = Primitive.List

// Radix focuses the trigger from script on mousedown, which Chromium treats as :focus-visible.
// Mark pointer-originated focus so only keyboard focus draws the ring.
export function TabsTrigger({ className, onPointerDown, onKeyDown, onBlur, ...props }: ComponentProps<typeof Primitive.Trigger>) {
  return <Primitive.Trigger data-slot="tabs-trigger"
    className={cn("ui-control cursor-default rounded-[inherit] border-0 bg-transparent text-body font-semibold text-inherit data-pointer-focus:focus-visible:outline-none", className)}
    onPointerDown={(event) => { event.currentTarget.dataset.pointerFocus = ""; onPointerDown?.(event) }}
    onKeyDown={(event) => { delete event.currentTarget.dataset.pointerFocus; onKeyDown?.(event) }}
    onBlur={(event) => { delete event.currentTarget.dataset.pointerFocus; onBlur?.(event) }}
    {...props} />
}
