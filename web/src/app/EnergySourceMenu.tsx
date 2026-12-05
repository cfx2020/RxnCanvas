import { ChevronDown } from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/input"
import type { ProjectEnergySettings } from "../domain/projectPackages"

type EnergySource = ProjectEnergySettings["energySource"]

// React 19's JSX nesting rules still assume text-only options. The native picker
// copies the selected formula, including its subscript, into <selectedcontent>.
const energyOptions = { __html: `
  <button type="button"><selectedcontent></selectedcontent></button>
  <option value="gas"><span>ΔE<sub>gas</sub></span></option>
  <option value="solution"><span>ΔG<sub>sol</sub></span></option>
` }

export function EnergySourceMenu({ value, onChange }: {
  value: EnergySource
  onChange: (value: EnergySource) => void
}) {
  return (
    <span className="relative inline-flex shrink-0 items-center">
      <NativeSelect
        aria-label="Energy"
        className={buttonVariants({
          variant: "select",
          size: "tool",
          className: "energy-source-select peer min-w-[82px] justify-start pl-2.5 pr-8 text-left tabular-nums open:border-primary/40 open:bg-accent open:text-accent-foreground open:shadow-pressed",
        })}
        value={value}
        onChange={event => onChange(event.currentTarget.value as EnergySource)}
        dangerouslySetInnerHTML={energyOptions}
      />
      <ChevronDown aria-hidden="true" size={13} strokeWidth={2.2} className="pointer-events-none absolute right-2.5 text-muted-foreground peer-open:rotate-180 peer-open:text-accent-foreground" />
    </span>
  )
}
