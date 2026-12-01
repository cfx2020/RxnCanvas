import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { ArrowUpRight, ChevronRight, Component, LayoutTemplate, Layers2, ListFilter, Menu, Moon, MousePointer2, PanelLeft, PanelsTopLeft, Palette, Rows3, SlidersHorizontal, Sun, X, type LucideIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sidebar, SidebarGroupLabel, SidebarMenuItem } from "@/components/ui/sidebar"
import { ToolButton } from "@/components/ui/tool-button"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ReactionExample } from "./ReactionExample"
import { ActionExamples, CompositionExamples, DataExamples, DomainNote, FieldExamples, FoundationExamples, NavigationExamples, OverlayExamples } from "./ComponentExamples"
import "@/styles.css"
import "./catalog.css"

const groups = [
  { id: "foundations", title: "Foundations", icon: Palette, controls: "Color tokens, type scale, weights, radii, control heights, shadows", use: "Values from tokens.css, read at runtime for both themes", render: FoundationExamples },
  { id: "actions", title: "Buttons & tools", icon: MousePointer2, controls: "Button variants and sizes, tool button", use: "Canvas toolbar, rail heading actions, dialogs and forms", render: ActionExamples },
  { id: "fields", title: "Forms & inputs", icon: SlidersHorizontal, controls: "Input, pill select, segmented control, switch, checkbox, select", use: "Project form, toolbar energy chip and settings", render: FieldExamples },
  { id: "navigation", title: "Navigation", icon: PanelLeft, controls: "Sidebar group label, menu item, menu action, menu sub, canvas tabs", use: "Project rail and canvas tabs", render: NavigationExamples },
  { id: "overlays", title: "Menus & dialogs", icon: Layers2, controls: "Dropdown menu, popover, tooltip, dialog, command palette", use: "Project, workspace and file actions", render: OverlayExamples },
  { id: "data", title: "Data & feedback", icon: Rows3, controls: "Table, status badge, section label, property list, empty state, keyboard hint", use: "Energy table and inspector", render: DataExamples },
  { id: "compositions", title: "Compositions", icon: LayoutTemplate, controls: "Floating canvas toolbar, zoom controls, node inspector, domain rendering", use: "Real workbench assemblies built from the shared components", render: CompositionExamples },
] as const

function NavLink({ id, title, icon: Icon, current }: { id: string; title: string; icon: LucideIcon; current: boolean }) {
  return <SidebarMenuItem active={current}>
    <a data-slot="sidebar-menu-button" className="ui-control flex h-8 min-w-0 items-center gap-2.5 rounded-[inherit] px-2.5 text-ui font-medium text-inherit" href={`#${id}`} aria-current={current ? "page" : undefined}>
      <Icon size={16} aria-hidden="true" /><span className="truncate">{title}</span>
    </a>
  </SidebarMenuItem>
}

function currentPage() {
  return groups.find(group => `#${group.id}` === window.location.hash)?.id ?? "overview"
}

function DesignSystem() {
  const [page, setPage] = useState(currentPage)
  const [query, setQuery] = useState("")
  const [menuOpen, setMenuOpen] = useState(false)
  const [dark, setDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches)
  const main = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const filter = useRef<HTMLInputElement>(null)
  const visibleGroups = groups.filter(group => `${group.title} ${group.controls}`.toLowerCase().includes(query.trim().toLowerCase()))
  const section = groups.find(group => group.id === page)
  useEffect(() => {
    function navigate() {
      setPage(currentPage())
      setMenuOpen(false)
      setQuery("")
      main.current?.scrollTo(0, 0)
      main.current?.focus({ preventScroll: true })
    }
    const wide = window.matchMedia("(min-width: 861px)")
    const closeWideMenu = () => { if (wide.matches) setMenuOpen(false) }
    wide.addEventListener("change", closeWideMenu)
    window.addEventListener("hashchange", navigate)
    return () => {
      wide.removeEventListener("change", closeWideMenu)
      window.removeEventListener("hashchange", navigate)
    }
  }, [])
  useLayoutEffect(() => { if (menuOpen) filter.current?.focus() }, [menuOpen])
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("theme-dark", dark)
    document.documentElement.style.colorScheme = dark ? "dark" : "light"
  }, [dark])
  return <TooltipProvider delayDuration={250}><div className="catalog-shell">
    <header className="catalog-mast">
      <Button className="min-[861px]:hidden" ref={menuButton} variant="ghost" size="icon" aria-label="Component navigation" aria-expanded={menuOpen} aria-controls="component-navigation" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={19} /> : <Menu size={19} />}</Button>
      <a className="catalog-brand" href="#overview"><img src="./favicon.svg" width="30" height="30" alt="" />RxnCanvas</a>
      <span className="catalog-mast-divider" /><span className="catalog-mast-title">Design system</span>
      <div className="catalog-mast-actions"><ToolButton label={dark ? "Switch to light theme" : "Switch to dark theme"} onClick={() => setDark(!dark)}>{dark ? <Sun size={17} /> : <Moon size={17} />}</ToolButton>
        <a className="catalog-open-link" href="/">Open workbench <ArrowUpRight size={16} /></a></div>
    </header>
    <Sidebar id="component-navigation" className="catalog-sidebar" data-open={menuOpen} aria-label="Component library navigation" onKeyDown={event => {
      if (event.key === "Escape" && menuOpen) { setMenuOpen(false); menuButton.current?.focus() }
    }}>
      <label className="catalog-filter"><ListFilter size={15} aria-hidden="true" /><Input ref={filter} className="pl-8 text-ui" type="search" aria-label="Filter component index" placeholder="Find a component" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <nav aria-label="Library sections" onClick={event => { if ((event.target as Element).closest("a")) { setMenuOpen(false); main.current?.focus({ preventScroll: true }) } }}>
        <SidebarGroupLabel>Library</SidebarGroupLabel>
        <NavLink id="overview" title="Overview" icon={PanelsTopLeft} current={page === "overview"} />
        <SidebarGroupLabel>Components</SidebarGroupLabel>
        {visibleGroups.map(({ id, title, icon }) => <NavLink key={id} id={id} title={title} icon={icon} current={page === id} />)}
        {!visibleGroups.length && <p className="catalog-feedback">No matching components</p>}
      </nav>
    </Sidebar>
    {menuOpen && <button type="button" className="catalog-nav-backdrop" aria-label="Close component navigation" onClick={() => { setMenuOpen(false); menuButton.current?.focus() }} />}
    <main className="catalog-main" ref={main} inert={menuOpen || undefined} tabIndex={-1}><div className="catalog-content">
      <header className="catalog-page-heading"><div className="catalog-breadcrumb"><Component size={14} aria-hidden="true" /><a href="#overview">Library</a><ChevronRight size={12} aria-hidden="true" />{section?.title ?? "Overview"}</div>
        <h1>{section?.title ?? "Component library"}</h1>
        {section && <p>{section.use}</p>}
      </header>
      {section ? <section.render /> : <>
        <ReactionExample />
        <DomainNote>The reaction profile and its levels are a stand-in for the report energy diagram. The project bar, segmented control, inspector and energy table are the shared components.</DomainNote>
        <section className="catalog-directory"><h2>Component index</h2>
          {groups.map(({ id, title, controls, icon: Icon }) => <a key={id} href={`#${id}`}><Icon size={17} aria-hidden="true" /><strong>{title}</strong><span>{controls}</span><ChevronRight size={15} aria-hidden="true" /></a>)}
        </section>
      </>}
    </div></main>
  </div></TooltipProvider>
}

createRoot(document.getElementById("root")!).render(<DesignSystem />)
