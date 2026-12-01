import type { ComponentProps, ReactElement } from "react"
import * as Primitive from "@radix-ui/react-tooltip"

export const TooltipProvider = Primitive.Provider

export function Tooltip({ children, label, side = "top", disabled }: {
  children: ReactElement
  label: string
  side?: ComponentProps<typeof Primitive.Content>["side"]
  disabled?: boolean
}) {
  return <Primitive.Root>
    <Primitive.Trigger asChild>{disabled === undefined ? children : <span className="inline-flex" tabIndex={disabled ? 0 : undefined} aria-label={disabled ? label : undefined}>{children}</span>}</Primitive.Trigger>
    <Primitive.Portal><Primitive.Content side={side} sideOffset={8} collisionPadding={8}
      className="ui-floating pointer-events-none rounded-control border border-solid border-input bg-card px-2.5 py-1.5 font-sans text-ui leading-[1.4] font-medium text-foreground shadow-(--rxn-shadow-sm)">{label}</Primitive.Content></Primitive.Portal>
  </Primitive.Root>
}
