import { useMemo, type ComponentProps, type ReactNode } from "react"
import * as Primitive from "@radix-ui/react-dropdown-menu"
import * as Menu from "@radix-ui/react-menu"
import { useOverlayFocus } from "./overlay-focus"
import { cn } from "@/lib/utils"

export const DropdownMenu = Primitive.Root
export const DropdownMenuTrigger = Primitive.Trigger
export const DropdownMenuGroup = Primitive.Group
export const DropdownMenuRadioGroup = Primitive.RadioGroup

const itemClass = "ui-menu-item flex min-h-8 cursor-default items-center gap-2 rounded-(--rxn-radius-sm) px-2.5 py-1.5 leading-snug font-medium outline-none select-none [&_svg]:shrink-0 [&_svg]:text-muted-foreground data-highlighted:bg-muted data-highlighted:text-(--rxn-ink-strong) data-highlighted:[&_svg]:text-current focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--rxn-focus) data-disabled:opacity-45"
const destructiveItemClass = "text-destructive [&_svg]:text-destructive data-highlighted:bg-(--rxn-danger-soft) data-highlighted:text-destructive data-highlighted:[&_svg]:text-destructive"
const separatorClass = "-mx-1 my-1 h-px bg-border"
const contentClass = "ui-floating min-w-44 max-h-(--radix-popper-available-height) overflow-y-auto rounded-panel border border-solid border-border bg-popover p-1 font-sans text-ui text-foreground shadow-menu outline-none"

export function DropdownMenuContent({ className, sideOffset = 6, ...props }: ComponentProps<typeof Primitive.Content>) {
  return <Primitive.Portal><Primitive.Content data-slot="dropdown-menu" sideOffset={sideOffset} collisionPadding={8}
    className={cn(contentClass, className)} {...props} /></Primitive.Portal>
}

export function DropdownMenuItem({ destructive, className, ...props }: ComponentProps<typeof Primitive.Item> & { destructive?: boolean }) {
  return <Primitive.Item data-slot="dropdown-menu-item" data-destructive={destructive || undefined}
    className={cn(itemClass, destructive && destructiveItemClass, className)} {...props} />
}

export function DropdownMenuSeparator({ className, ...props }: ComponentProps<typeof Primitive.Separator>) {
  return <Primitive.Separator data-slot="dropdown-menu-separator" className={cn(separatorClass, className)} {...props} />
}

export function DropdownMenuRadioItem({ className, ...props }: ComponentProps<typeof Primitive.RadioItem>) {
  return <Primitive.RadioItem data-slot="dropdown-menu-radio-item"
    className={cn(
      itemClass,
      "data-[state=checked]:bg-accent/60 data-[state=checked]:text-accent-foreground data-[state=checked]:[&_svg]:text-current data-[state=checked]:data-highlighted:bg-accent data-[state=checked]:data-highlighted:text-accent-foreground",
      className,
    )}
    {...props} />
}

export function MenuShortcut({ className, ...props }: ComponentProps<"span">) {
  return <span data-slot="menu-shortcut" aria-hidden="true" className={cn("ml-auto pl-3 font-sans text-small font-normal tracking-normal text-(--rxn-ink-faint) tabular-nums", className)} {...props} />
}

// Canvas context menus and commands can open at a point without a DOM trigger.
export function PositionedMenu({ x, y, label, align = "start", className, onClose, children }: {
  x: number; y: number; label: string; align?: "start" | "end"; className?: string; onClose: () => void; children: ReactNode
}) {
  const anchor = useMemo(() => ({ current: { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) } }), [x, y])
  const focus = useOverlayFocus()
  return <Menu.Root open modal={false} onOpenChange={open => { if (!open) onClose() }}>
    <Menu.Anchor virtualRef={anchor} />
    <Menu.Portal><Menu.Content data-slot="positioned-menu" aria-label={label} align={align} collisionPadding={8} loop onCloseAutoFocus={focus.onCloseAutoFocus} className={cn(contentClass, className)}>
      <Menu.Group>{children}</Menu.Group>
    </Menu.Content></Menu.Portal>
  </Menu.Root>
}

export function PositionedMenuSeparator({ className, ...props }: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator data-slot="positioned-menu-separator" className={cn(separatorClass, className)} {...props} />
}

export function PositionedMenuItem({ destructive, className, ...props }: ComponentProps<typeof Menu.Item> & { destructive?: boolean }) {
  return <Menu.Item data-slot="positioned-menu-item" data-destructive={destructive || undefined}
    className={cn(itemClass, destructive && destructiveItemClass, className)} {...props} />
}
