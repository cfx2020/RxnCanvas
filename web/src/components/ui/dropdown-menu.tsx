import { useMemo, type ComponentProps, type ReactNode } from "react"
import * as Primitive from "@radix-ui/react-dropdown-menu"
import * as Menu from "@radix-ui/react-menu"
import { useOverlayFocus } from "./overlay-focus"
import { cn } from "@/lib/utils"

export const DropdownMenu = Primitive.Root
export const DropdownMenuTrigger = Primitive.Trigger
export const DropdownMenuGroup = Primitive.Group
export const DropdownMenuRadioGroup = Primitive.RadioGroup

const itemClass = "ui-menu-item flex min-h-8 cursor-default items-center gap-2 rounded-(--rxn-radius-sm) px-2.5 py-1.5 leading-snug font-medium outline-none select-none data-highlighted:bg-muted data-highlighted:text-(--rxn-ink-strong) focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--rxn-focus) data-disabled:opacity-45"
const contentClass = "ui-floating min-w-40 max-h-(--radix-popper-available-height) overflow-y-auto rounded-panel border border-solid border-border bg-popover p-1.5 font-sans text-ui text-foreground shadow-menu outline-none"

export function DropdownMenuContent({ className, sideOffset = 6, ...props }: ComponentProps<typeof Primitive.Content>) {
  return <Primitive.Portal><Primitive.Content data-slot="dropdown-menu" sideOffset={sideOffset} collisionPadding={8}
    className={cn(contentClass, className)} {...props} /></Primitive.Portal>
}

export function DropdownMenuItem({ destructive, className, ...props }: ComponentProps<typeof Primitive.Item> & { destructive?: boolean }) {
  return <Primitive.Item data-slot="dropdown-menu-item" className={cn(itemClass, destructive && "text-destructive", className)} {...props} />
}

export function DropdownMenuRadioItem({ className, ...props }: ComponentProps<typeof Primitive.RadioItem>) {
  return <Primitive.RadioItem data-slot="dropdown-menu-radio-item"
    className={cn(
      itemClass,
      "data-[state=checked]:bg-accent/60 data-[state=checked]:text-accent-foreground data-[state=checked]:data-highlighted:bg-accent data-[state=checked]:data-highlighted:text-accent-foreground",
      className,
    )}
    {...props} />
}

// Canvas context menus and commands can open at a point without a DOM trigger.
export function PositionedMenu({ x, y, label, align = "start", onClose, children }: {
  x: number; y: number; label: string; align?: "start" | "end"; onClose: () => void; children: ReactNode
}) {
  const anchor = useMemo(() => ({ current: { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) } }), [x, y])
  const focus = useOverlayFocus()
  return <Menu.Root open modal={false} onOpenChange={open => { if (!open) onClose() }}>
    <Menu.Anchor virtualRef={anchor} />
    <Menu.Portal><Menu.Content aria-label={label} align={align} collisionPadding={8} loop onCloseAutoFocus={focus.onCloseAutoFocus} className={contentClass}>
      <Menu.Group>{children}</Menu.Group>
    </Menu.Content></Menu.Portal>
  </Menu.Root>
}

export function PositionedMenuItem({ destructive, className, ...props }: ComponentProps<typeof Menu.Item> & { destructive?: boolean }) {
  return <Menu.Item className={cn(itemClass, destructive && "text-destructive", className)} {...props} />
}
