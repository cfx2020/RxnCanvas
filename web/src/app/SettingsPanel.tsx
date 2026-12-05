import { Fragment, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { SectionLabel } from "@/components/ui/section-label"
import { Switch } from "@/components/ui/switch"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { useOverlayFocus } from "@/components/ui/overlay-focus"
import { AppWindow, Atom, Check, ChevronRight, FileText, FlaskConical, FolderOpen, Monitor, Moon, Ruler, Sun, Save } from "lucide-react"
import type { AppearancePreference, DesktopPreferences, EnergyOutputUnitPreference, SourceOpenerApps, SourceOpenerProfile } from "./desktopPreferences"
import { defaultEnergyDecimalPlaces } from "./energyDisplay"

const themes = [
  { value: "system", label: "Follow system", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const
const units = [
  { value: "kcal/mol", label: "kcal/mol" },
  { value: "hartree", label: "Hartree (Eh)" },
  { value: "kj/mol", label: "kJ/mol" },
] as const
const decimalOptions = [null, 0, 1, 2, 3, 4, 5, 6] as const
const categories = [
  { id: "theme", label: "Theme", icon: Sun },
  { id: "energy", label: "Energy", icon: Ruler },
  { id: "structures", label: "Structures", icon: Atom },
  { id: "saving", label: "Saving", icon: Save },
  { id: "gaussian", label: "Gaussian logs", icon: FlaskConical },
  { id: "text", label: "Text outputs", icon: FileText },
] as const
type Category = typeof categories[number]["id"]

const cardClass = "rounded-panel border border-solid border-border bg-popover p-1.5 text-ui text-foreground shadow-menu"
const categoryButtonClass = "settings-menu-category h-8 gap-2.5 rounded-(--rxn-radius-sm) px-2.5 aria-expanded:bg-accent/65 aria-expanded:text-accent-foreground enabled:hover:aria-expanded:bg-accent"
const optionButtonClass = "settings-menu-option h-8 gap-2.5 rounded-(--rxn-radius-sm) px-2.5 aria-pressed:bg-accent/60 aria-pressed:text-accent-foreground enabled:hover:aria-pressed:bg-accent"

export function SettingsPanel({ preferences, sourceOpenerApps, desktopAvailable, onAutosaveChange, onAppearanceChange, onEnergyUnitChange, onEnergyDecimalPlacesChange, onAbbreviateGroupsChange, onChooseOpener, onClose, returnFocusTo }: {
  preferences: DesktopPreferences
  sourceOpenerApps: SourceOpenerApps
  desktopAvailable: boolean
  onAutosaveChange: (enabled: boolean) => void
  onAppearanceChange: (appearance: AppearancePreference) => void
  onEnergyUnitChange: (unit: EnergyOutputUnitPreference) => void
  onEnergyDecimalPlacesChange: (places: number | null) => void
  onAbbreviateGroupsChange: (enabled: boolean) => void
  onChooseOpener: (profile: SourceOpenerProfile) => void
  onClose: () => void
  returnFocusTo?: HTMLElement | null
}) {
  const [active, setActive] = useState<Category | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const submenuRef = useRef<HTMLElement>(null)
  const focusSubmenuRef = useRef(false)
  const focus = useOverlayFocus(returnFocusTo)
  const anchor = useRef({ getBoundingClientRect: () => {
    const rect = document.querySelector(".project-rail-settings")?.getBoundingClientRect()
    return rect && rect.right > 0 ? rect : new DOMRect(12, window.innerHeight - 12, 0, 0)
  } })

  useEffect(() => {
    if (!active || !focusSubmenuRef.current) return
    focusSubmenuRef.current = false
    submenuRef.current?.querySelector<HTMLElement>('button:not([disabled]):not([tabindex="-1"])')?.focus()
  }, [active])

  const openCategory = (id: Category, moveFocus: boolean) => {
    focusSubmenuRef.current = moveFocus
    setActive(id)
  }

  const back = () => {
    panelRef.current?.querySelector<HTMLButtonElement>(`[data-category="${active}"]`)?.focus()
    setActive(null)
  }
  const profile = active === "gaussian" || active === "text" ? active : null
  const opener = profile ? sourceOpenerApps[profile] : null
  const defaultDecimals = defaultEnergyDecimalPlaces(preferences.energyOutputUnit)

  return (
    <Popover open modal onOpenChange={open => { if (!open) onClose() }}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        ref={panelRef}
        className="settings-menu border-0 bg-transparent p-0 shadow-none"
        side="top"
        align="start"
        aria-modal="true"
        aria-label="Settings"
        onOpenAutoFocus={focus.onOpenAutoFocus}
        onCloseAutoFocus={focus.onCloseAutoFocus}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" && active) {
            event.preventDefault()
            back()
          }
        }}
      >
        <section className={`settings-menu-root flex flex-col gap-0.5 ${cardClass}`}>
          {categories.map(({ id, label, icon: Icon }, index) => (
            <Fragment key={id}>
              {id === "saving" && <div role="separator" className="my-1 mx-2 h-px bg-border" />}
              <Button
                variant="row"
                size="sm"
                data-category={id}
                className={categoryButtonClass}
                aria-expanded={active === id}
                aria-controls={active === id ? "settings-options" : undefined}
                onClick={(event) => {
                  if (active === id) setActive(null)
                  else openCategory(id, event.detail === 0)
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight") {
                    event.preventDefault()
                    openCategory(id, true)
                  }
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault()
                    const next = (index + (event.key === "ArrowDown" ? 1 : categories.length - 1)) % categories.length
                    panelRef.current?.querySelector<HTMLButtonElement>(`[data-category="${categories[next].id}"]`)?.focus()
                  }
                }}
              >
                <Icon size={15} className={active === id ? "text-current" : "text-muted-foreground"} aria-hidden="true" />
                <span className="truncate">{label}</span>
                <ChevronRight size={13} className={active === id ? "text-current" : "text-(--rxn-ink-faint)"} aria-hidden="true" />
              </Button>
            </Fragment>
          ))}
        </section>
        {active && (
          <section
            ref={submenuRef}
            className={`settings-menu-options flex flex-col gap-0.5 ${cardClass}`}
            id="settings-options"
            data-category={active}
            aria-label={categories.find((category) => category.id === active)?.label}
          >
            {active === "theme" && (
              <div className="flex flex-col gap-0.5" role="group" aria-label="Appearance">
                {themes.map(({ value, label, icon: Icon }) => {
                  const selected = preferences.appearance === value
                  return (
                    <Button variant="row" size="sm" key={value} className={optionButtonClass} aria-pressed={selected} onClick={() => onAppearanceChange(value)}>
                      <Icon size={15} className={selected ? "text-current" : "text-muted-foreground"} aria-hidden="true" />
                      <span className="truncate">{label}</span>
                      {selected && <Check size={14} strokeWidth={2.25} className="shrink-0 text-primary" aria-hidden="true" />}
                    </Button>
                  )
                })}
              </div>
            )}
            {active === "energy" && (
              <>
                <div className="flex flex-col gap-0.5" role="group" aria-label="Energy unit">
                  <SectionLabel className="block px-2.5 pt-1 pb-1.5">Unit</SectionLabel>
                  {units.map(({ value, label }) => {
                    const selected = preferences.energyOutputUnit === value
                    return (
                      <Button variant="row" size="sm" key={value} className={optionButtonClass} aria-pressed={selected} onClick={() => onEnergyUnitChange(value)}>
                        <span className="truncate">{label}</span>
                        {selected && <Check size={14} strokeWidth={2.25} className="shrink-0 text-primary" aria-hidden="true" />}
                      </Button>
                    )
                  })}
                </div>
                <div role="separator" className="my-1.5 mx-2 h-px bg-border" />
                <div className="px-1 pt-0.5 pb-1">
                  <div className="flex items-center justify-between gap-2 px-1.5 pb-1.5">
                    <SectionLabel>Decimal places</SectionLabel>
                    <span className="text-small font-medium text-muted-foreground tabular-nums">
                      {preferences.energyDecimalPlaces === null ? `Auto (${defaultDecimals})` : preferences.energyDecimalPlaces}
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label="Decimal places"
                    className="grid grid-cols-4 gap-0.5 rounded-(--rxn-radius-sm) border border-solid border-border/70 bg-muted/75 p-0.5"
                  >
                    {decimalOptions.map((places, index) => {
                      const selected = preferences.energyDecimalPlaces === places
                      const label = places === null ? `Automatic (${defaultDecimals})` : String(places)
                      return (
                        <Button
                          key={places ?? "auto"}
                          variant="segment"
                          size="segment"
                          aria-pressed={selected}
                          aria-label={label}
                          title={places === null ? label : `${places} decimal ${places === 1 ? "place" : "places"}`}
                          tabIndex={selected ? 0 : -1}
                          className="h-7 min-w-0 px-0 text-small font-medium tabular-nums"
                          onClick={() => onEnergyDecimalPlacesChange(places)}
                          onKeyDown={(event) => {
                            const next = {
                              ArrowRight: (index + 1) % decimalOptions.length,
                              ArrowLeft: (index + decimalOptions.length - 1) % decimalOptions.length,
                              ArrowDown: (index + 4) % decimalOptions.length,
                              ArrowUp: (index + 4) % decimalOptions.length,
                              Home: 0,
                              End: decimalOptions.length - 1,
                            }[event.key]
                            if (next === undefined) return
                            event.preventDefault()
                            event.stopPropagation()
                            onEnergyDecimalPlacesChange(decimalOptions[next])
                            event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus()
                          }}
                        >
                          {places === null ? "Auto" : places}
                        </Button>
                      )
                    })}
                  </div>
                </div>
              </>
            )}
            {active === "structures" && (
              <Switch checked={preferences.abbreviateGroups} onCheckedChange={onAbbreviateGroupsChange}>Abbreviate groups</Switch>
            )}
            {active === "saving" && (
              <Switch checked={preferences.autosaveEnabled} disabled={!desktopAvailable} onCheckedChange={onAutosaveChange}>Autosave</Switch>
            )}
            {profile && (
              <div className="settings-menu-opener">
                {opener ? (
                  <>
                    <span className="settings-opener-application" title={opener.label}>
                      {opener.iconDataUrl ? <img src={opener.iconDataUrl} alt={opener.label} /> : <AppWindow size={20} aria-hidden="true" />}
                      <span>{opener.label}</span>
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="settings-opener-change rounded-(--rxn-radius-sm)"
                      aria-label="Change application"
                      title="Change application"
                      disabled={!desktopAvailable}
                      onClick={() => onChooseOpener(profile)}
                    >
                      <FolderOpen size={16} />
                    </Button>
                  </>
                ) : (
                  <Button variant="row" size="sm" className={optionButtonClass} disabled={!desktopAvailable} onClick={() => onChooseOpener(profile)}>
                    Choose application
                  </Button>
                )}
              </div>
            )}
          </section>
        )}
      </PopoverContent>
    </Popover>
  )
}
