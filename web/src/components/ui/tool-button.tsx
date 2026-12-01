import type { ComponentProps } from "react"
import { Button } from "./button"
import { Tooltip } from "./tooltip"

export function ToolButton({ label, hint = label, side, disabled, variant = "tool", size = "tool", children, ...props }:
  Omit<ComponentProps<typeof Button>, "aria-label"> & { label: string; hint?: string; side?: ComponentProps<typeof Tooltip>["side"] }) {
  return <Tooltip label={hint} side={side} disabled={disabled}>
    <Button variant={variant} size={size} {...props} aria-label={label} disabled={disabled}>{children}</Button>
  </Tooltip>
}
