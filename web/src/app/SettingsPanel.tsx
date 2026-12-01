import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { useEffect, useRef, useState } from "react"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { useOverlayFocus } from "@/components/ui/overlay-focus"
import { AppWindow, Atom, Check, ChevronRight, FileText, FlaskConical, FolderOpen, Monitor, Moon, Ruler, Sun, Save } from "lucide-react"
import type { AppearancePreference, DesktopPreferences, EnergyOutputUnitPreference, SourceOpenerApps, SourceOpenerProfile } from "./desktopPreferences"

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
const categories = [
  { id: "theme", label: "Theme", icon: Sun },
  { id: "energy", label: "Energy unit", icon: Ruler },
  { id: "structures", label: "Structures", icon: Atom },
  { id: "saving", label: "Saving", icon: Save },
  { id: "gaussian", label: "Gaussian logs", icon: FlaskConical },
  { id: "text", label: "Text outputs", icon: FileText },
] as const
type Category = typeof categories[number]["id"]

export function SettingsPanel({ preferences, sourceOpenerApps, desktopAvailable, onAutosaveChange, onAppearanceChange, onEnergyUnitChange, onAbbreviateGroupsChange, onChooseOpener, onClose, returnFocusTo }: {
  preferences: DesktopPreferences
  sourceOpenerApps: SourceOpenerApps
  desktopAvailable: boolean
  onAutosaveChange: (enabled: boolean) => void
  onAppearanceChange: (appearance: AppearancePreference) => void
  onEnergyUnitChange: (unit: EnergyOutputUnitPreference) => void
  onAbbreviateGroupsChange: (enabled: boolean) => void
  onChooseOpener: (profile: SourceOpenerProfile) => void
  onClose: () => void
  returnFocusTo?: HTMLElement | null
}) {
  const [active, setActive] = useState<Category | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const submenuRef = useRef<HTMLElement>(null)
  const focus = useOverlayFocus(returnFocusTo)
  const anchor = useRef({ getBoundingClientRect: () => {
    const rect = document.querySelector('.project-rail-settings')?.getBoundingClientRect()
    return rect && rect.right > 0 ? rect : new DOMRect(12, window.innerHeight - 12, 0, 0)
  } })

  useEffect(() => {
    if (active) submenuRef.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus()
  }, [active])

  const back = () => {
    panelRef.current?.querySelector<HTMLButtonElement>(`[data-category="${active}"]`)?.focus()
    setActive(null)
  }
  const profile = active === "gaussian" || active === "text" ? active : null
  const opener = profile ? sourceOpenerApps[profile] : null

  return (
    <Popover open modal onOpenChange={open => { if (!open) onClose() }}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent ref={panelRef} className="settings-menu" side="top" align="start"
        aria-modal="true" aria-label="Settings" onOpenAutoFocus={focus.onOpenAutoFocus} onCloseAutoFocus={focus.onCloseAutoFocus}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" && active) {
            event.preventDefault()
            back()
          }
        }}>
        <section className="settings-menu-root">
          {categories.map(({ id, label, icon: Icon }, index) => (
            <Button variant="row" size="sm" key={id} data-category={id} className={`settings-menu-category h-8${id === "saving" ? " starts-group" : ""}`}
              aria-expanded={active === id} aria-controls={active === id ? "settings-options" : undefined}
              onClick={() => setActive(active === id ? null : id)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight") { event.preventDefault(); setActive(id) }
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault()
                  const next = (index + (event.key === "ArrowDown" ? 1 : categories.length - 1)) % categories.length
                  panelRef.current?.querySelector<HTMLButtonElement>(`[data-category="${categories[next].id}"]`)?.focus()
                }
              }}>
              <Icon size={15} /><span>{label}</span><ChevronRight size={13} />
            </Button>
          ))}
        </section>
        {active && <section ref={submenuRef} className="settings-menu-options" id="settings-options" aria-label={categories.find((category) => category.id === active)?.label}>
          {active === "theme" && <div role="group" aria-label="Appearance">{themes.map(({ value, label, icon: Icon }) => (
            <Button variant="row" size="sm" key={value} className="settings-menu-option h-8" aria-pressed={preferences.appearance === value} onClick={() => onAppearanceChange(value)}>
              <Icon size={15} /><span>{label}</span>{preferences.appearance === value && <Check size={14} />}
            </Button>
          ))}</div>}
          {active === "energy" && <div role="group" aria-label="Energy unit">{units.map(({ value, label }) => (
            <Button variant="row" size="sm" key={value} className="settings-menu-option h-8" aria-pressed={preferences.energyOutputUnit === value} onClick={() => onEnergyUnitChange(value)}>
              <span>{label}</span>{preferences.energyOutputUnit === value && <Check size={14} />}
            </Button>
          ))}</div>}
          {active === "structures" && (
            <Switch checked={preferences.abbreviateGroups} onCheckedChange={onAbbreviateGroupsChange}>Abbreviate groups</Switch>
          )}
          {active === "saving" && (
            <Switch checked={preferences.autosaveEnabled} disabled={!desktopAvailable} onCheckedChange={onAutosaveChange}>Autosave</Switch>
          )}
          {profile && <div className="settings-menu-opener">
            {opener ? <>
              <span className="settings-opener-application" title={opener.label}>
                {opener.iconDataUrl ? <img src={opener.iconDataUrl} alt={opener.label} /> : <AppWindow size={20} aria-hidden="true" />}
                <span>{opener.label}</span>
              </span>
              <Button variant="ghost" size="icon-sm" className="settings-opener-change" aria-label="Change application" title="Change application"
                disabled={!desktopAvailable} onClick={() => onChooseOpener(profile)}>
                <FolderOpen size={16} />
              </Button>
            </> : <Button variant="row" size="sm" className="settings-menu-option h-8" disabled={!desktopAvailable} onClick={() => onChooseOpener(profile)}>Choose application</Button>}
          </div>}
        </section>}
      </PopoverContent>
    </Popover>
  )
}
