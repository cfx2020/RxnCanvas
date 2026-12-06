import { useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { AppWindow, Check, FilePlus2, Folder, FolderOpen, FolderPlus, Hand, Keyboard, ListFilter, MoreHorizontal, MousePointer2, Plus, Save, Search, Settings2, Table2, Trash2, Type, Undo2, UploadCloud } from "lucide-react"
import { CanvasTabBar } from "@/app/CanvasTabBar"
import { ChemicalFormula } from "@/app/ChemicalFormula"
import { clamp, maxCanvasZoom, minCanvasZoom } from "@/app/canvasGeometry"
import { ZoomControls } from "@/app/ZoomControls"
import { WorkbenchToolbar } from "@/app/WorkbenchToolbar"
import type { WorkbenchViewMode } from "@/app/projectWorkspace"
import type { ToolbarPlacement } from "@/app/toolbarPlacement"
import type { CanvasTabState } from "@/app/projectCanvasState"
import { CommandPalette } from "@/app/CommandPalette"
import { EnergyTableView } from "@/app/ReportPanels"
import { CreateProjectForm } from "@/app/CreateProjectForm"
import { UnsavedChangesDialog } from "@/app/UnsavedChangesDialog"
import { defaultEnergyDisplayOptions, energyTableRows, formatRelativeEnergy, type EnergyDisplayOptions } from "@/app/energyDisplay"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { EmptyState } from "@/components/ui/empty"
import { Checkbox, Input, NativeSelect } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { PropertyList } from "@/components/ui/property-list"
import { SectionLabel } from "@/components/ui/section-label"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { EnergySourceMenu } from "@/app/EnergySourceMenu"
import { Sidebar, SidebarGroupLabel, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem, SidebarMenuSub } from "@/components/ui/sidebar"
import { Switch } from "@/components/ui/switch"
import { ToolButton } from "@/components/ui/tool-button"
import { MiniInspector } from "./ReactionExample"
import { exampleNodes, exampleEdges } from "./example-path"

export function Specimen({ title, use, children }: { title: string; use?: ReactNode; children: ReactNode }) {
  return <section className="catalog-specimen"><h2>{title}</h2>{use && <p className="catalog-use">Used in {use}</p>}<div>{children}</div></section>
}

export function DomainNote({ children }: { children: ReactNode }) {
  return <p className="catalog-domain"><SectionLabel>Domain rendering</SectionLabel><span>{children}</span></p>
}

const exampleRows = energyTableRows(exampleNodes, defaultEnergyDisplayOptions, exampleEdges)
const exampleRow = exampleRows.find(row => row.nodeId === "ts-endo")!

/* ---------- Foundations ---------- */

type TokenMap = Record<string, string>

// Read both theme blocks from the loaded stylesheets so the page always shows the live tokens.css values.
function readThemeTokens() {
  const light: TokenMap = {}, dark: TokenMap = {}
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule && (rule.selectorText === ":root" || rule.selectorText === ".theme-dark")) {
        const target = rule.selectorText === ":root" ? light : dark
        for (const name of Array.from(rule.style)) if (name.startsWith("--rxn-")) target[name] = rule.style.getPropertyValue(name).trim()
      } else if ("cssRules" in rule) visit((rule as CSSGroupingRule).cssRules)
    }
  }
  for (const sheet of Array.from(document.styleSheets)) {
    try { visit(sheet.cssRules) } catch { /* cross-origin sheet */ }
  }
  return { light, dark: { ...light, ...dark } }
}

function luminance(color = "") {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1]
  if (!hex) return null
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(foreground?: string, background?: string) {
  const a = luminance(foreground), b = luminance(background)
  if (a === null || b === null) return null
  return ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(1)
}

const colorGroups = [
  { label: "Surfaces", names: ["bg", "surface", "surface-solid", "surface-raised", "surface-muted"] },
  { label: "Ink", names: ["ink-strong", "ink", "ink-muted", "ink-faint"] },
  { label: "Lines", names: ["line", "line-strong"] },
  { label: "Accent", names: ["accent", "accent-strong", "accent-soft", "on-accent", "focus"] },
  { label: "Warning and danger", names: ["warning", "warning-soft", "danger", "danger-soft"] },
]
// Text tokens report contrast against the panel surface; on-accent against the accent fill.
const contrastBase: Record<string, string> = {
  "ink-strong": "surface-solid", ink: "surface-solid", "ink-muted": "surface-solid", "ink-faint": "surface-solid",
  "accent-strong": "surface-solid", warning: "surface-solid", danger: "surface-solid", "on-accent": "accent",
}

function ThemeTokens({ name, tokens }: { name: string; tokens: TokenMap }) {
  // Scoping the variables re-themes every token-driven component inside, independent of the page theme.
  const style = { ...tokens, colorScheme: name === "Dark" ? "dark" : "light" } as CSSProperties
  return <section className="catalog-theme" aria-label={`${name} theme colors`} style={style}>
    <header><h3>{name}</h3><Button size="sm">Primary</Button><Button size="sm" variant="outline">Outline</Button><Badge tone="success">Normal</Badge></header>
    {colorGroups.map(({ label, names }) => <div key={label}><SectionLabel>{label}</SectionLabel>
      <ul className="catalog-swatches">{names.map(token => {
        const value = tokens[`--rxn-${token}`]
        const base = contrastBase[token]
        const ratio = base ? contrast(value, tokens[`--rxn-${base}`]) : null
        return <li key={token}><span className="catalog-swatch" style={{ background: `var(--rxn-${token})` }} />
          <code>{token}</code><small>{value}{ratio && ` · ${ratio}:1 on ${base}`}</small></li>
      })}</ul>
    </div>)}
  </section>
}

const typeUtilities: Record<string, string> = { caption: "text-caption", small: "text-small", ui: "text-ui", body: "text-body", label: "text-label", subtitle: "text-subtitle" }
const weights = [
  { token: "regular", utility: "font-normal", use: "Inputs, body copy, table numbers" },
  { token: "medium", utility: "font-medium", use: "Buttons, menu items, rows" },
  { token: "strong", utility: "font-semibold", use: "Values, titles, section labels, badges" },
]
const radii = [
  { token: "control", utility: "rounded-control", use: "Buttons, inputs" },
  { token: "sm", utility: "rounded-(--rxn-radius-sm)", use: "Rail rows, menu items, segments, tool-sm" },
  { token: "menu", utility: "rounded-menu", use: "Badges, compact surfaces" },
  { token: "md", utility: "rounded-panel", use: "Menus, popovers, dialogs, zoom controls, table panel" },
  { token: "tool", utility: "rounded-tool", use: "Toolbar tools, dropdown triggers, segmented wells" },
  { token: "lg", utility: "rounded-(--rxn-radius-lg)", use: "Large panels" },
  { token: "toolbar", utility: "rounded-toolbar", use: "Floating toolbar capsule (14px = 10px + 4px)" },
]
const shadows = [
  { token: "sm", utility: "shadow-(--rxn-shadow-sm)", use: "Tooltip, selected segment" },
  { token: "panel", utility: "shadow-menu", use: "Menus, popovers, floating toolbar" },
  { token: "float", utility: "shadow-dialog", use: "Dialogs" },
  { token: "pressed", utility: "shadow-pressed", use: "Pressed canvas tool" },
]

export function FoundationExamples() {
  const [{ light, dark }] = useState(readThemeTokens)
  const typeScale = Object.entries(light).filter(([name, value]) => name.startsWith("--rxn-font-") && value.endsWith("px"))
    .sort((a, b) => parseFloat(a[1]) - parseFloat(b[1]))
  return <>
    <Specimen title="Color tokens" use="every workbench surface through tokens.css; Tailwind keys map them in styles.css">
      <div className="catalog-themes"><ThemeTokens name="Light" tokens={light} /><ThemeTokens name="Dark" tokens={dark} /></div>
    </Specimen>
    <Specimen title="Type scale" use="text-* utilities in components/ui; unmapped sizes are domain or layout only">
      <ul className="catalog-scale">{typeScale.map(([name, value]) => {
        const key = name.replace("--rxn-font-", "")
        return <li key={name}><code>{key} · {value}</code><code>{typeUtilities[key] ?? "token only"}</code><span style={{ fontSize: `var(${name})` }}>TS-endo ΔG 18.40 kcal/mol</span></li>
      })}</ul>
      <div className="catalog-row"><SectionLabel>Section label</SectionLabel><code>tracking-label · {light["--rxn-tracking-label"]}</code></div>
    </Specimen>
    <Specimen title="Weights" use="font-normal, font-medium and font-semibold, remapped to 400/650/850">
      <ul className="catalog-scale">{weights.map(({ token, utility, use }) => <li key={token}>
        <code>{token} · {light[`--rxn-weight-${token}`]}</code><code>{utility}</code><span style={{ fontWeight: `var(--rxn-weight-${token})` }}>{use}</span>
      </li>)}</ul>
    </Specimen>
    <Specimen title="Radii" use="rounded-* utilities on the shared components">
      <ul className="catalog-tiles">{radii.map(({ token, utility, use }) => <li key={token}>
        <span className="catalog-radius" style={{ borderRadius: `var(--rxn-radius-${token})` }} />
        <code>{token} · {light[`--rxn-radius-${token}`]}</code><small>{utility}</small><small>{use}</small>
      </li>)}</ul>
    </Specimen>
    <Specimen title="Control heights" use="Button, Input and ToolButton sizes">
      <div className="catalog-row"><Button>h-control · {light["--rxn-control-height"]}</Button><Input className="w-40" aria-label="Default input" placeholder="Default input" />
        <Button size="sm" variant="outline">h-compact · {light["--rxn-control-height-compact"]}</Button><Input compact className="w-40" aria-label="Compact input" placeholder="Compact input" /></div>
    </Specimen>
    <Specimen title="Shadows" use="menus, dialogs, the floating toolbar and pressed tools">
      <ul className="catalog-tiles">{shadows.map(({ token, utility, use }) => <li key={token}>
        <span className="catalog-shadow" style={{ boxShadow: `var(--rxn-shadow-${token})` }} />
        <code>{token}</code><small>{utility}</small><small>{use}</small>
      </li>)}</ul>
    </Specimen>
  </>
}

/* ---------- Components ---------- */

const buttonVariants = [
  { variant: "default", label: "Create", use: "Primary form action" },
  { variant: "outline", label: "Cancel", use: "Secondary action" },
  { variant: "ghost", label: "Reset", use: "Quiet action, rail heading icons" },
  { variant: "soft", label: "Open log", use: "Inspector source action" },
  { variant: "destructive", label: "Remove", use: "Confirmed removal" },
] as const
const buttonSizes = [
  { size: "default", note: "34" }, { size: "sm", note: "30" }, { size: "icon", note: "34 square" }, { size: "icon-sm", note: "30 square" },
  { size: "icon-xs", note: "24 square" }, { size: "tool", note: "34×34, r10" }, { size: "tool-sm", note: "30 square, r8" },
] as const
const canvasTools = [
  { tool: "select", label: "Select tool", icon: MousePointer2 },
  { tool: "pan", label: "Pan tool", icon: Hand },
  { tool: "text", label: "Text tool", icon: Type },
] as const

export function ActionExamples() {
  const [name, setName] = useState("Diels–Alder study")
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [changed, setChanged] = useState(true)
  const [message, setMessage] = useState("")
  const [tool, setTool] = useState<(typeof canvasTools)[number]["tool"]>("select")
  const [table, setTable] = useState(false)
  const [row, setRow] = useState("ts-endo")
  return <>
    <Specimen title="Button variants" use="CreateProjectForm.tsx, UnsavedChangesDialog.tsx, ProjectRail.tsx and the inspector">
      <ul className="catalog-tiles">{buttonVariants.map(({ variant, label, use }) => <li key={variant}>
        <Button variant={variant}>{label}</Button><code>{variant}</code><small>{use}</small>
      </li>)}
        <li><ToolButton variant="tool" size="tool" label="Select tool"><MousePointer2 size={18} /></ToolButton><code>tool</code><small>Canvas toolbar, ink icon</small></li>
        <li><Button disabled>Save</Button><code>disabled</code><small>Native disabled at .45</small></li>
      </ul>
      <div className="catalog-row-sample" role="group" aria-label="Example rows">{exampleRows.map(item =>
        <Button key={item.nodeId} variant="row" size="sm" aria-pressed={row === item.nodeId} onClick={() => setRow(item.nodeId)}><AppWindow size={14} /><span className="truncate">{item.label}</span></Button>)}
        <small><code>row</code> fills its container; pressed or current rows take accent ink. <code>segment</code> is shown under Segmented control.</small>
      </div>
    </Specimen>
    <Specimen title="Button sizes" use="ProjectRail.tsx heading actions (icon-xs), WorkbenchToolbar.tsx (tool), ZoomControls.tsx (tool-sm)">
      <ul className="catalog-tiles">{buttonSizes.map(({ size, note }) => <li key={size}>
        {size.startsWith("icon") || size === "tool-sm"
          ? <Button variant={size.startsWith("icon") ? "outline" : "tool"} size={size} aria-label={`${size} example`}><Plus size={size === "icon-xs" ? 14 : 16} /></Button>
          : <Button variant={size === "tool" ? "tool" : "outline"} size={size}>{size === "tool" ? <Table2 size={18} /> : "Label"}</Button>}
        <code>{size}</code><small>{note}</small>
      </li>)}</ul>
    </Specimen>
    <Specimen title="Tool buttons" use="WorkbenchToolbar.tsx tools and table toggle; tooltips repeat the accessible name">
      <div className="catalog-row">
        <div className="catalog-row" role="group" aria-label="Canvas tool">{canvasTools.map(({ tool: value, label, icon: Icon }) =>
          <ToolButton key={value} label={label} aria-pressed={tool === value} onClick={() => setTool(value)}><Icon size={18} /></ToolButton>)}</div>
        <ToolButton label="Table view" hint={table ? "Close energy table" : "Open energy table"} aria-pressed={table} onClick={() => setTable(!table)}><Table2 size={18} /></ToolButton>
        <ToolButton label="Undo canvas edit" disabled><Undo2 size={18} /></ToolButton>
      </div>
      <small className="catalog-feedback">The pressed tool is a mint tile with the pressed shadow. Disabled tools keep their tooltip on a focusable wrapper.</small>
    </Specimen>
    <Specimen title="Project actions" use="ProjectWelcome.tsx and ProjectRail.tsx create flow, UnsavedChangesDialog.tsx">
      <div className="catalog-row">
        <Button onClick={() => setCreating(true)}><FilePlus2 size={16} />New project</Button>
        <Button variant="outline" disabled={!changed} onClick={() => setSaving(true)}><Save size={16} />Save changes…</Button>
        <Button variant="destructive" size="sm" disabled={!changed} onClick={() => { setChanged(false); setMessage("Example changes discarded") }}><Trash2 size={14} />Discard changes</Button>
        <Button variant="ghost" onClick={() => { setChanged(true); setMessage("Restored example") }}>Reset example</Button>
      </div>{creating && <CreateProjectForm onCreate={value => { setName(value); setChanged(true); setMessage(`Created ${value}`) }} onCancel={() => setCreating(false)} />}
    </Specimen>
    <p className="catalog-feedback" role="status">{message}</p>
    {saving && <UnsavedChangesDialog label={name} onChoose={choice => { setSaving(false); if (choice !== "cancel") setChanged(false); setMessage({ save: "Example saved", discard: "Changes discarded", cancel: "Save cancelled" }[choice]) }} />}
  </>
}

export function FieldExamples() {
  const unitId = useId()
  const [density, setDensity] = useState<"default" | "compact">("default")
  const [unit, setUnit] = useState<EnergyDisplayOptions["outputUnit"]>("kcal/mol")
  const [energy, setEnergy] = useState<EnergyDisplayOptions["energySource"]>("solution")
  const [tableMode, setTableMode] = useState<"relative" | "absolute">("relative")
  const [showValue, setShowValue] = useState(true)
  const [showFormula, setShowFormula] = useState(false)
  const [creating, setCreating] = useState(true)
  const [status, setStatus] = useState("")
  return <>
    <Specimen title="Text input" use="CreateProjectForm.tsx, CommandPalette.tsx search, ProjectRail.tsx file search and CanvasTabBar.tsx rename (compact)">
      <div className="catalog-row"><Input className="w-56" aria-label="Project name" placeholder="Project name" /><Input compact type="search" className="w-48" aria-label="Search files" placeholder="Search files" />
        <Input compact disabled className="w-40" aria-label="Disabled input" value="Read only" readOnly /></div>
    </Specimen>
    <Specimen title="Native energy selector" use="EnergySourceMenu in the canvas and path comparison">
      <EnergySourceMenu value={energy} onChange={setEnergy} />
    </Specimen>
    <Specimen title="Segmented control" use="ReportPanels.tsx energy table mode; arrow keys, Home and End move the choice">
      <SegmentedControl label="Energy table mode" options={[{ value: "relative", label: "Relative" }, { value: "absolute", label: "Absolute" }]} value={tableMode} onChange={setTableMode} />
    </Specimen>
    <Specimen title="Project form" use="ProjectWelcome.tsx (standard) and the ProjectRail.tsx create row (compact)">
      <SegmentedControl label="Form density" options={[{ value: "default", label: "Standard" }, { value: "compact", label: "Sidebar" }]} value={density} onChange={setDensity} />
      <div className="catalog-form" data-compact={density === "compact"}>{creating
        ? <CreateProjectForm autoFocus={false} compact={density === "compact"} onCreate={name => { setStatus(`Created ${name}`) }} onCancel={() => setCreating(false)} />
        : <Button variant="outline" onClick={() => { setCreating(true); setStatus("") }}><FilePlus2 size={16} />New project</Button>}</div>
      <span role="status" className="catalog-feedback">{status}</span>
    </Specimen>
    <Specimen title="Switch, checkbox and select" use="SettingsPanel.tsx switches and decimal places, and InspectorPanels.tsx candidate checkboxes">
      <div className="catalog-settings-fields"><label htmlFor={unitId}>Energy unit</label>
        <NativeSelect id={unitId} value={unit} onChange={event => setUnit(event.target.value as typeof unit)}><option>kcal/mol</option><option value="kj/mol">kJ/mol</option><option value="hartree">Hartree</option></NativeSelect>
        <Switch checked={showValue} onCheckedChange={setShowValue}>Show relative energy</Switch>
        <Switch checked disabled onCheckedChange={() => undefined}>Autosave (desktop only)</Switch>
        <label className="catalog-check-label"><Checkbox checked={showFormula} onChange={event => setShowFormula(event.target.checked)} />Show formula</label>
        <PropertyList items={[["Node", exampleRow.label], ...(showValue ? [["ΔG relative", formatRelativeEnergy(exampleRow.relative, unit)] as const] : []), ...(showFormula ? [["Formula", exampleRow.formula] as const] : [])]} />
      </div>
    </Specimen>
  </>
}

type ExampleProject = { id: string; label: string; canvases: CanvasTabState[]; activeCanvas: string }

const initialProjects: ExampleProject[] = [
  { id: "diels", label: "Diels–Alder study", activeCanvas: "endo", canvases: [{ id: "endo", label: "Endo pathway", snapshot: null }, { id: "exo", label: "Exo pathway", snapshot: null }] },
  { id: "ligand", label: "Ligand scan", activeCanvas: "scan", canvases: [{ id: "scan", label: "Canvas 1", snapshot: null }] },
]
const exampleFiles = [
  { id: "ts", name: "ts-endo.log", kind: "gaussian", status: "ready" },
  { id: "reactants", name: "reactants.log", kind: "gaussian", status: "ready" },
  { id: "adduct", name: "endo-adduct.out", kind: "orca", status: "missing-pair" },
  { id: "scan", name: "scan-03.log", kind: "gaussian", status: "parse-error" },
] as const

// One rail row: SidebarMenuItem owns hover/current/open paint so the hover-revealed action shares it.
function RailItem({ label, icon, active, compact, actionLabel, onSelect, children }: {
  label: string; icon?: ReactNode; active: boolean; compact?: boolean; actionLabel: string; onSelect: () => void; children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return <SidebarMenuItem active={active} open={open}>
    <SidebarMenuButton className={compact ? "h-6.5" : undefined} aria-current={active ? "true" : undefined} onClick={onSelect}>{icon}<span>{label}</span></SidebarMenuButton>
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild><SidebarMenuAction className={compact ? "size-6" : undefined} aria-label={actionLabel} title={actionLabel}><MoreHorizontal size={compact ? 14 : 15} /></SidebarMenuAction></DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={actionLabel}><DropdownMenuGroup>{children}</DropdownMenuGroup></DropdownMenuContent>
    </DropdownMenu>
  </SidebarMenuItem>
}

export function NavigationExamples() {
  const [projects, setProjects] = useState(initialProjects)
  const [activeId, setActiveId] = useState("diels")
  const [selectedFile, setSelectedFile] = useState("ts")
  const [query, setQuery] = useState("")
  const [showRail, setShowRail] = useState(true)
  const [status, setStatus] = useState("")
  const nextId = useRef(2)
  const project = projects.find(item => item.id === activeId)!
  const files = exampleFiles.filter(file => file.name.includes(query.trim().toLowerCase()))
  const updateProject = (change: Partial<ExampleProject>) => setProjects(items => items.map(item => item.id === activeId ? { ...item, ...change } : item))
  const createCanvas = (id: string) => {
    const n = nextId.current++
    const canvas = { id: `canvas-${n}`, label: `Canvas ${n}`, snapshot: null }
    setProjects(items => items.map(item => item.id === id ? { ...item, canvases: [...item.canvases, canvas], activeCanvas: canvas.id } : item))
    setActiveId(id)
  }
  const closeCanvas = (id: string) => {
    const canvases = project.canvases.filter(canvas => canvas.id !== id)
    if (canvases.length) updateProject({ canvases, activeCanvas: project.activeCanvas === id ? canvases[0].id : project.activeCanvas })
  }
  const activeCanvas = project.canvases.find(canvas => canvas.id === project.activeCanvas)!

  return <>
    <Specimen title="Project rail and canvas tabs" use="ProjectRail.tsx project, canvas and file rows, and CanvasTabBar.tsx (Tabs) in the window toolbar">
      <div className="catalog-nav-demo">
        <div className="catalog-tab-shell"><ToolButton label="Toggle example sidebar" aria-pressed={showRail} onClick={() => setShowRail(!showRail)}><AppWindow size={16} /></ToolButton>
          <CanvasTabBar tabs={project.canvases} activeTabId={project.activeCanvas} dirtyTabIds={["exo"]} onSelectTab={id => updateProject({ activeCanvas: id })}
            onCreateTab={() => createCanvas(activeId)}
            onRenameTab={(id, label) => updateProject({ canvases: project.canvases.map(t => t.id === id ? { ...t, label } : t) })}
            onCloseTab={closeCanvas} />
        </div>
        <div className="catalog-nav-body">{showRail && <Sidebar className="catalog-rail" aria-label="Example project rail">
          <section>
            <SidebarGroupLabel actions={<DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-xs" aria-label="Workspace actions" title="Workspace actions"><Plus size={16} /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" aria-label="Workspace actions"><DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => { const n = nextId.current++; const id = `project-${n}`; setProjects(items => [...items, { id, label: `Untitled project ${n}`, activeCanvas: `${id}-1`, canvases: [{ id: `${id}-1`, label: "Canvas 1", snapshot: null }] }]); setActiveId(id) }}><FolderPlus size={15} />New project</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setStatus("Open project… shows the system file dialog in the workbench")}><FolderOpen size={15} />Open project…</DropdownMenuItem>
              </DropdownMenuGroup></DropdownMenuContent>
            </DropdownMenu>}>Projects</SidebarGroupLabel>
            <div className="catalog-rail-list">{projects.map(item => <div key={item.id} className="catalog-rail-group">
              <RailItem label={item.label} icon={<Folder size={15} />} active={item.id === activeId} actionLabel={`Project actions for ${item.label}`} onSelect={() => setActiveId(item.id)}>
                <DropdownMenuItem onSelect={() => createCanvas(item.id)}><Plus size={14} />New canvas</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive disabled={projects.length === 1} onSelect={() => { const rest = projects.filter(p => p.id !== item.id); setProjects(rest); if (item.id === activeId) setActiveId(rest[0].id) }}><Trash2 size={14} />Delete project</DropdownMenuItem>
              </RailItem>
              {item.id === activeId && item.canvases.length > 1 && <SidebarMenuSub aria-label={`${item.label} canvases`}>{item.canvases.map(canvas =>
                <RailItem key={canvas.id} compact label={canvas.label} active={canvas.id === item.activeCanvas} actionLabel={`Canvas actions for ${canvas.label}`} onSelect={() => updateProject({ activeCanvas: canvas.id })}>
                  <DropdownMenuItem destructive onSelect={() => closeCanvas(canvas.id)}><Trash2 size={14} />Delete canvas</DropdownMenuItem>
                </RailItem>)}</SidebarMenuSub>}
            </div>)}</div>
          </section>
          <section>
            <SidebarGroupLabel actions={<>
              <Popover><PopoverTrigger asChild><Button variant="ghost" size="icon-xs" className={query ? "has-active-filter" : undefined} aria-label="Search files" title="Search files"><Search size={14} /></Button></PopoverTrigger>
                <PopoverContent align="start" aria-label="Search files" className="flex w-52 items-center gap-2 p-2">
                  <Input compact type="search" aria-label="Search files" value={query} placeholder="Search files" onChange={event => setQuery(event.target.value)} />
                  <span className="text-muted-foreground">{files.length}/{exampleFiles.length}</span>
                </PopoverContent></Popover>
              <Button variant="ghost" size="icon-xs" aria-label="Import files" title="Import files" onClick={() => setStatus("Import files opens the system file dialog in the workbench")}><UploadCloud size={15} /></Button>
            </>}>Files</SidebarGroupLabel>
            <div className="catalog-rail-list">{files.length ? files.map(file => {
              const title = file.status === "parse-error" ? "Parse error" : file.status === "missing-pair" ? "No paired gas log" : undefined
              return <SidebarMenuItem key={file.id} active={selectedFile === file.id}>
                <SidebarMenuButton aria-pressed={selectedFile === file.id} aria-label={`${file.name}${title ? `, ${title}` : ""}`} title={title ?? file.name} onClick={() => setSelectedFile(file.id)}>
                  <span className={`project-file-kind-icon kind-${file.kind}`} aria-hidden="true"><FilePlus2 size={14} /></span><span>{file.name}</span>
                  {file.status !== "ready" && <i className={`project-file-phase-badges${file.status === "parse-error" ? " has-parse-error" : ""}`} aria-hidden="true" />}
                </SidebarMenuButton>
              </SidebarMenuItem>
            }) : <EmptyState icon={ListFilter} title="No matching files" />}</div>
          </section>
          <SidebarMenuButton className="mt-auto" onClick={() => setStatus("Settings opens the settings popover in the workbench")}><Settings2 size={15} aria-hidden="true" /><span>Settings</span></SidebarMenuButton>
        </Sidebar>}
          <div role="tabpanel" id="current-canvas-panel" aria-labelledby={`canvas-tab-${project.activeCanvas}`}><EmptyState icon={AppWindow} title={activeCanvas.label} description={`${project.label} · no nodes in this canvas`} /></div>
        </div>
      </div>
      <small className="catalog-feedback">Hover, focus or an open menu reveals the row action. The tab bar shares its canvases with the rail; the dot marks an unsaved canvas. File kind marks and status dots are rail-local styles in projectRail.css.</small>
      <p role="status" className="catalog-feedback">{status}</p>
    </Specimen>
  </>
}

export function OverlayExamples() {
  const [modal, setModal] = useState<"save" | "delete" | "commands" | null>(null)
  const [details, setDetails] = useState(false)
  const [status, setStatus] = useState("")
  const [menuAction, setMenuAction] = useState<"save" | "delete" | "commands" | null>(null)
  return <>
    <Specimen title="Dropdown menu and popover" use="ProjectRail.tsx workspace, project, canvas and file menus; CanvasContextMenu.tsx; SettingsPanel.tsx">
      <div className="catalog-row">
        <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline"><FolderOpen size={16} />Project actions</Button></DropdownMenuTrigger>
          <DropdownMenuContent onCloseAutoFocus={() => { if (menuAction) { setModal(menuAction); setMenuAction(null) } }}><DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => setMenuAction("save")}><Save size={15} />Save changes…</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setMenuAction("commands")}><Keyboard size={15} />Command palette</DropdownMenuItem>
            <DropdownMenuItem disabled><Check size={15} />Already saved</DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem destructive onSelect={() => setMenuAction("delete")}><Trash2 size={15} />Delete project</DropdownMenuItem>
          </DropdownMenuGroup></DropdownMenuContent>
        </DropdownMenu>
        <Popover open={details} onOpenChange={setDetails}><PopoverTrigger asChild><Button variant="outline"><ListFilter size={16} />Calculation details</Button></PopoverTrigger>
          <PopoverContent aria-label="Calculation details" className="w-64 p-4"><PropertyList items={[["Node", exampleRow.label], ["Formula", exampleRow.formula], ["ΔG relative", formatRelativeEnergy(exampleRow.relative, "kcal/mol")]]} /></PopoverContent>
        </Popover>
      </div>
    </Specimen>
    <Specimen title="Tooltip" use="ToolButton in WorkbenchToolbar.tsx and ZoomControls.tsx">
      <div className="catalog-row">
        {(["top", "right", "bottom", "left"] as const).map(side => <ToolButton key={side} side={side} label={`Tooltip ${side}`}><Plus size={16} /></ToolButton>)}
      </div>
    </Specimen>
    <Specimen title="Dialog and command palette" use="UnsavedChangesDialog.tsx, ConfirmDialog in ProjectRail.tsx and CanvasTabBar.tsx, and CommandPalette.tsx">
      <div className="catalog-row"><Button onClick={() => setModal("save")}><Save size={16} />Save changes…</Button>
        <Button variant="destructive" onClick={() => setModal("delete")}><Trash2 size={16} />Delete project…</Button>
        <Button variant="outline" onClick={() => setModal("commands")}><Keyboard size={16} />Command palette</Button></div>
    </Specimen>
    {modal === "save" && <UnsavedChangesDialog label="Diels–Alder study" onChoose={choice => { setModal(null); setStatus({ save: "Example saved", cancel: "Save cancelled", discard: "Changes discarded" }[choice]) }} />}
    {modal === "delete" && <ConfirmDialog
      title="Delete project “Diels–Alder study”?"
      description="Deletes this project, its canvases, and imported source registrations from the current workspace."
      note="Original calculation files and saved .rxncanvas documents on disk are not deleted."
      confirmLabel="Delete project"
      onCancel={() => { setModal(null); setStatus("Delete cancelled") }}
      onConfirm={() => { setModal(null); setStatus("Project deleted from workspace") }}
    />}
    {modal === "commands" && <CommandPalette onClose={() => setModal(null)} commands={[
      { id: "save", group: "Project", label: "Save changes…", run: () => setModal("save") },
      { id: "table", group: "View", label: "Open energy table", shortcut: "T", run: () => { location.hash = "overview" } },
    ]} />}
    <p role="status" className="catalog-feedback">{status}</p>
  </>
}

export function DataExamples() {
  const [found, setFound] = useState(false)
  const [row, setRow] = useState(exampleRow)
  return <>
    <Specimen title="Table" use="ReportPanels.tsx energy table drawer (EnergyTableView); the table scrolls inside its panel">
      <EnergyTableView rows={exampleRows} edges={exampleEdges} nodes={exampleNodes} selectedNodeId={row.nodeId} outputUnit="kcal/mol" onSelectNode={id => setRow(exampleRows.find(r => r.nodeId === id)!)} />
    </Specimen>
    <Specimen title="Status badge" use="InspectorPanels.tsx termination pill and CanvasWorkspace.tsx node status">
      <div className="catalog-row"><Badge tone="success">Normal</Badge><Badge tone="warning">Running</Badge><Badge tone="danger">Error</Badge><Badge>Unknown</Badge></div>
    </Specimen>
    <Specimen title="Section label" use="SidebarGroupLabel in ProjectRail.tsx (Projects, Files) and the inspector Node, Structure and Source groups">
      <div className="catalog-row"><SectionLabel>Projects</SectionLabel><SectionLabel>Structure</SectionLabel><SectionLabel>Source</SectionLabel></div>
    </Specimen>
    <Specimen title="Property list" use="InspectorPanels.tsx node and source facts">
      <div className="catalog-property-sample"><PropertyList items={[["Structure", row.label], ["Formula", <ChemicalFormula formula={row.formula} />], ["ΔG relative", formatRelativeEnergy(row.relative, "kcal/mol")]]} /></div>
    </Specimen>
    <Specimen title="Empty state" use="CanvasWorkspace.tsx, the energy table and the inspector">
      <div className="catalog-empty-sample">{found ? <div className="catalog-row"><Check size={16} />{exampleRow.label}</div> : <EmptyState icon={Table2} title="No matching nodes" />}
        <Button variant="outline" size="sm" onClick={() => setFound(!found)}>{found ? "Apply filter" : "Clear filter"}</Button></div>
    </Specimen>
    <Specimen title="Keyboard hint" use="CommandPalette.tsx shortcuts">
      <div className="catalog-row">Dismiss dialog <Kbd>Esc</Kbd> Open energy table <Kbd>T</Kbd></div>
    </Specimen>
  </>
}

/* ---------- Compositions ---------- */

const placements = [{ value: "floating", label: "Floating" }, { value: "left", label: "Dock left" }, { value: "right", label: "Dock right" }] as const
const dockedStyle = {
  left: { "--rxncanvas-toolbar-left": "10px", "--rxncanvas-toolbar-right": "auto", "--rxncanvas-toolbar-top": "10px", "--rxncanvas-toolbar-transform": "none" },
  right: { "--rxncanvas-toolbar-left": "auto", "--rxncanvas-toolbar-right": "10px", "--rxncanvas-toolbar-top": "10px", "--rxncanvas-toolbar-transform": "none" },
}

export function CompositionExamples() {
  const [mode, setMode] = useState<ToolbarPlacement["mode"]>("floating")
  const [tool, setTool] = useState<"select" | "pan" | "text">("select")
  const [viewMode, setViewMode] = useState<WorkbenchViewMode>("canvas")
  const [energy, setEnergy] = useState(defaultEnergyDisplayOptions)
  const [zoom, setZoom] = useState(1)
  const [history, setHistory] = useState(1)
  const [maximized, setMaximized] = useState(false)
  const [status, setStatus] = useState("")
  const placement: ToolbarPlacement = mode === "floating" ? { mode, x: 0, y: 10 } : { mode, y: 10 }
  const rows = useMemo(() => energyTableRows(exampleNodes, energy, exampleEdges), [energy])
  const node = exampleNodes[1]
  const relative = rows.find(item => item.nodeId === node.id)?.relative ?? null
  return <>
    <Specimen title="Canvas toolbar and zoom" use="WorkbenchToolbar.tsx and ZoomControls.tsx over the canvas stage (CanvasWorkspace.tsx)">
      <SegmentedControl label="Toolbar placement" options={placements} value={mode} onChange={setMode} />
      <div className="catalog-stage">
        <WorkbenchToolbar tool={tool} viewMode={viewMode} onSetTool={setTool} onSetViewMode={setViewMode}
          energySource={energy.energySource} onEnergySourceChange={energySource => setEnergy(current => ({ ...current, energySource }))}
          canUndo={history > 0} canRedo={history < 2} onUndo={() => setHistory(h => h - 1)} onRedo={() => setHistory(h => h + 1)}
          showAutoLayout={viewMode !== "comparison"}
          onAutoLayout={() => setStatus("Auto layout arranges nodes in the workbench")}
          maximized={maximized}
          onToggleMaximize={() => setMaximized(current => !current)}
          onInsertImage={() => setStatus("Insert image opens a file dialog in the workbench")}
          placement={placement} onDragStart={() => setStatus("Dragging docks or floats the toolbar in the workbench")}
          style={mode === "floating" ? undefined : dockedStyle[mode] as CSSProperties} />
        <div className="catalog-stage-content" style={{ transform: `scale(${zoom})` }}><ChemicalFormula formula={node.formula} /></div>
        <div className="catalog-stage-zoom"><ZoomControls zoom={zoom} onZoomIn={() => setZoom(z => clamp(z * 1.12, minCanvasZoom, maxCanvasZoom))} onZoomOut={() => setZoom(z => clamp(z * 0.88, minCanvasZoom, maxCanvasZoom))} onReset={() => setZoom(1)} /></div>
      </div>
      <small className="catalog-feedback">{tool} tool · {viewMode} view · {energy.energySource === "gas" ? "ΔE" : "ΔG"} · {Math.round(zoom * 100)}%</small>
      <p role="status" className="catalog-feedback">{status}</p>
    </Specimen>
    <Specimen title="Node inspector" use="InspectorPanels.tsx NodeInspector, composed from SectionLabel, Badge, PropertyList, Button and ToolButton">
      <div className="catalog-inspector-sample"><MiniInspector node={node} relative={relative} observable={energy.energySource === "solution" ? "ΔG" : "ΔE"} reference={exampleNodes[0].label} /></div>
    </Specimen>
    <Specimen title="Domain rendering" use="canvas.css, CanvasWorkspace.tsx and domain/reportExports.ts">
      <p className="catalog-copy">Canvas nodes, ports, reaction edges, ΔG labels, the dot grid, molecule element colors, energy diagrams and PNG/CDXML/XLSX export drawings follow the domain rendering rules. They read the same tokens but are not catalog primitives. The overview reaction profile stands in for the report energy diagram.</p>
    </Specimen>
  </>
}
