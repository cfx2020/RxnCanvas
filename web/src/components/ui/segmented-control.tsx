import { cn } from "@/lib/utils"
import { Button } from "./button"

export function SegmentedControl<T extends string>({ label, options, value, onChange, className }: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  className?: string
}) {
  return <div role="group" aria-label={label} data-slot="segmented-control"
    className={cn("inline-flex h-control w-fit max-w-full shrink-0 items-center gap-0.5 rounded-tool border border-solid border-border/70 bg-muted/75 p-0.5", className)}>
    {options.map((option, index) => <Button key={option.value} variant="segment" size="segment" aria-pressed={value === option.value}
      tabIndex={value === option.value ? 0 : -1} onClick={() => onChange(option.value)} onKeyDown={event => {
        const last = options.length - 1
        const next = { ArrowRight: (index + 1) % options.length, ArrowLeft: (index + last) % options.length, Home: 0, End: last }[event.key]
        if (next === undefined) return
        event.preventDefault()
        onChange(options[next].value)
        event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus()
      }}>{option.label}</Button>)}
  </div>
}
