import type { ComponentProps } from "react"
import * as Primitive from "@radix-ui/react-popover"
import { cn } from "@/lib/utils"

export const Popover = Primitive.Root
export const PopoverAnchor = Primitive.Anchor
export const PopoverTrigger = Primitive.Trigger

export function PopoverContent({ className, sideOffset = 6, ...props }: ComponentProps<typeof Primitive.Content>) {
  return <Primitive.Portal><Primitive.Content data-slot="popover" sideOffset={sideOffset} collisionPadding={8}
    className={cn("ui-floating max-w-[calc(100vw-1rem)] rounded-panel border border-solid border-border bg-popover p-1.5 text-ui text-foreground shadow-menu outline-none", className)} {...props} /></Primitive.Portal>
}
