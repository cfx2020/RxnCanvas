import { Button } from "./button"

export function SegmentedControl<T extends string>({ label, options, value, onChange }: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return <div role="group" aria-label={label} className="inline-flex w-fit max-w-full gap-0.5 rounded-menu bg-muted p-0.5">
    {options.map((option, index) => <Button key={option.value} variant="segment" size="sm" aria-pressed={value === option.value}
      tabIndex={value === option.value ? 0 : -1} onClick={() => onChange(option.value)} onKeyDown={event => {
        const last = options.length - 1
        const next = { ArrowRight: (index + 1) % options.length, ArrowLeft: (index + last) % options.length, Home: 0, End: last }[event.key]
        if (next === undefined) return
        event.preventDefault()
        onChange(options[next].value)
        event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
      }}>{option.label}</Button>)}
  </div>
}
