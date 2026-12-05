import type { ComponentProps } from "react"
import { Check, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "./dropdown-menu"
import { SectionLabel } from "./section-label"
import { Tooltip } from "./tooltip"

export type SelectMenuOption<T extends string = string> = {
  value: T
  label: string
  triggerLabel?: string
  detail?: string
  disabled?: boolean
}

export function SelectMenu<T extends string>({
  label,
  menuLabel,
  value,
  options,
  onValueChange,
  tooltip,
  tooltipSide = "bottom",
  align = "start",
  size = "tool",
  disabled,
  placeholder = "Select",
  className,
  contentClassName,
  "data-dc-id": dataDcId,
}: {
  label: string
  menuLabel?: string
  value: T
  options: readonly SelectMenuOption<T>[]
  onValueChange: (value: T) => void
  tooltip?: string
  tooltipSide?: ComponentProps<typeof Tooltip>["side"]
  align?: ComponentProps<typeof DropdownMenuContent>["align"]
  size?: "tool" | "compact"
  disabled?: boolean
  placeholder?: string
  className?: string
  contentClassName?: string
  "data-dc-id"?: string
}) {
  const current = options.find((option) => option.value === value)
  const triggerText = current?.triggerLabel ?? current?.label ?? placeholder
  const hasDetails = options.some((option) => Boolean(option.detail))
  const trigger = (
    <Button
      variant="select"
      size={size === "compact" ? "segment" : "tool"}
      disabled={disabled}
      aria-label={label}
      data-slot="select-menu-trigger"
      data-dc-id={dataDcId}
      className={cn(
        "justify-between gap-1.5 tabular-nums",
        size === "compact" ? "px-2 text-small" : "px-2.5",
        className,
      )}
    >
      <span className="truncate">{triggerText}</span>
      <ChevronDown data-chevron aria-hidden="true" size={13} strokeWidth={2.2} />
    </Button>
  )
  const menuTrigger = <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>

  return (
    <DropdownMenu>
      {tooltip ? <Tooltip label={tooltip} side={tooltipSide} disabled={disabled}>{menuTrigger}</Tooltip> : menuTrigger}
      <DropdownMenuContent
        align={align}
        aria-label={label}
        className={cn(hasDetails ? "min-w-56" : "min-w-36", contentClassName)}
      >
        {menuLabel ? (
          <div className="px-2.5 pt-1 pb-1.5">
            <SectionLabel>{menuLabel}</SectionLabel>
          </div>
        ) : null}
        <DropdownMenuRadioGroup className="flex flex-col gap-0.5" value={value} onValueChange={(next) => onValueChange(next as T)}>
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
              className={cn("justify-between gap-3", option.detail ? "py-2" : "py-1.5")}
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-ui leading-tight font-medium">{option.label}</span>
                {option.detail ? <span className="text-small leading-snug font-normal text-muted-foreground">{option.detail}</span> : null}
              </span>
              <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
                {option.value === value ? <Check size={14} strokeWidth={2.25} className="text-primary" /> : null}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
