---
doc_type: design-system
slug: rxncanvas-workbench-design-system
status: current
summary: Theme tokens, shared Tailwind and shadcn/ui components, and layout boundaries for the RxnCanvas workbench.
---

# RxnCanvas Workbench Design System

The workbench uses **Tailwind CSS v4 and project-owned shadcn/ui components built on Radix**. For new or revised UI, start with the controls in `web/src/components/ui/` and check how the same action works elsewhere in the workbench. Add a shared control when a feature first needs it. This keeps interaction and appearance consistent as the workbench grows.

RxnCanvas is a desktop reaction-graph editor. Keep the canvas prominent, source navigation dense and inspector facts easy to scan. Narrow layouts serve resized desktop windows, with the browser providing a development preview. Use cool neutral surfaces, blue-grey text, restrained teal selection and amber attention states. The visual reference is the established workbench: its tokens, the floating canvas toolbar, the project rail and the node inspector. Tailwind and shadcn/ui supply structure and behavior; they do not change this appearance.

## Tokens

Shared values live in [`web/src/app/tokens.css`](../../web/src/app/tokens.css). `.theme-dark` overrides the same color and shadow tokens. Use the existing names below; do not add aliases or component-specific palettes for the same roles.

| Role | Tokens / values |
| --- | --- |
| Surface | `--rxn-bg`, `--rxn-surface`, `--rxn-surface-solid`, `--rxn-surface-raised`, `--rxn-surface-muted` |
| Text | `--rxn-ink`, `--rxn-ink-strong` |
| Muted text | `--rxn-ink-muted`, `--rxn-ink-faint` |
| Border | `--rxn-line`, `--rxn-line-strong` |
| Accent / selected | `--rxn-accent`, `--rxn-accent-strong`, `--rxn-accent-soft` |
| Error / destructive | `--rxn-danger`, `--rxn-danger-soft`; attention uses `--rxn-warning` / `--rxn-warning-soft` |
| Spacing | `--rxn-space-1` sets the 4px step for Tailwind spacing utilities and `--rxn-space-2…6` (8 / 12 / 16 / 20 / 24px). |
| Fonts | `--font-ui`: system UI stack; `--font-mono`: code and raw numerical expressions. No separate menu font. |
| Type scale | `--rxn-font-micro/caption/small/ui/body/label/large/subtitle/heading/title/display`: 9 / 10 / 11 / 12 / 13 / 14 / 15 / 16 / 18 / 19 / 24px |
| Weights | `--rxn-weight-regular/medium/strong` (400 / 650 / 850); Tailwind `font-medium` and `font-semibold` map to medium and strong |
| Radii | `--rxn-radius-control/sm/menu/md/tool/lg/toolbar/pill` (6 / 8 / 10 / 12 / 10 / 16 / 14 / 999px). `rounded-panel` uses md. |
| Shadows | `--rxn-shadow-sm` for small controls and tooltips, `--rxn-shadow-panel` for menus and floating canvas chrome, `--rxn-shadow-float` for dialogs, `--rxn-shadow-pressed` for the active canvas tool |
| Control heights | `--rxn-control-height` (34px) and `--rxn-control-height-compact` (30px) |
| Label tracking | `--rxn-tracking-label` (0.1em) for uppercase section labels and status badges |
| Motion | `--rxn-transition-fast/standard`: 140 / 180ms; respect `prefers-reduced-motion` |

Use 12px for dense menu labels and inspector values, 10–11px for secondary metadata, and 14px for the selected-node title. The inspector defaults to 280px wide, resizes from 248–520px, and uses 28px minimum fact rows with 20px horizontal padding. Inspector facts pair an 11px uppercase label with a strong value; section kickers (Projects, Files, Node, Structure, Source) use `SectionLabel`. Use `font-medium` for controls and names, and `font-semibold` for values, titles and labels that carry hierarchy. Small status marks and canvas annotations can use the micro size. Use `text-muted-foreground` for secondary labels and `--rxn-ink-faint` for decorative marks.

## Layering and window widths

Global layer tokens are `--rxn-z-rail` (1400), `inspector` (1450), `file-menu` (1810), `rail-trigger` (2899), `rail-overlay` (2900), `editor` (2950), `titlebar` (3000), `settings` (3100) and `drag-tooltip` (9999), all with the `--rxn-z-` prefix. Values preserve current desktop ordering. Canvas ports, labels and selection affordances use local stacking contexts; their small local z-indices do not belong to this global ladder. A token alone cannot escape an ancestor stacking context.

| Window width | Layout contract |
| --- | --- |
| ≥1181px | Persistent project rail, canvas and resizable inspector columns |
| ≤1180px | Compact shell; project rail becomes an overlay. App.tsx and CSS must use the same threshold. |
| ≤960px | Narrow inspector/toolbar arrangements; overlays must remain inside the window |
| ≤760px | Compact native titlebar tabs |
| ≤580px | The inspector scrolls below the canvas so the toolbar stays reachable. Settings submenus stack vertically. |
| 320–390px | Minimum-width stress check: controls remain reachable, facts can wrap and tables scroll inside their panel |

Use these thresholds for new work. Media queries use literal widths because CSS custom properties cannot be used in `@media` conditions. When changing a threshold, update this table and its CSS/`matchMedia` consumers together. `workbench.css` also has 980px queries for canvas and table layout.

## Component and interaction rules

- **Buttons:** use the shared UI font and Lucide icons (normally 15–16px). Keep labels action-oriented. Icon-only controls need an accessible name and a tooltip. Use teal for selected or primary actions, not every button.
- **Panels:** keep the inspector flat and quiet. Group facts with spacing, not per-row rules; one hairline separates inspector sections. Dropdown menus use the 12px panel radius with 8px item corners and a single shadow. Avoid nested cards or full-screen dimming for the settings popover.
- **Canvas chrome:** the canvas and path comparison share a 44px-high horizontal `FloatingToolbar` with 14px corners and 4px padding. Canvas tools are 34px square with 10px corners. The active tool has a mint fill and an inset outline. Both toolbars start their commands with the same view switch, whose 30px buttons have 8px corners. The canvas handle supports left and right docking. The zoom group uses the same surface with 30px tools. Window titlebar toggles stay neutral.
- **Settings:** show one label per category. Current theme/unit appears only in the expanded options with a checkmark. Keep Gaussian and text opener entries in the client. No duplicated title, close button or summary line; outside click and Escape dismiss, then restore focus to the trigger.
- **Status:** normal/selected uses accent, attention/running uses amber, failed/destructive uses danger, unknown uses muted. Always pair color with text or an icon; never infer successful parsing merely from an unknown status.
- **Focus:** use `:focus-visible`, an accent outline (normally 2px) or `--rxn-focus` ring. Never remove the only focus indicator. Dialogs contain Tab navigation; Escape closes; opening and closing preserve a meaningful focus target.
- **Disabled:** use native `disabled` for buttons, `--rxn-disabled-opacity` (.45), default cursor and no hover/pressed treatment. For custom `aria-disabled` controls, block activation as well as styling. Explain unavailable capabilities near the control when the reason is not obvious.
- **Long content:** values may wrap, filenames may ellipsize with a full-name tooltip, tables scroll within their own container. Do not reduce font sizes to hide overflow.

## Shared controls

Run `npm run dev` in `web/` and open [the component library](http://127.0.0.1:5173/design-system.html). The overview uses an illustrative reaction fixture with the workbench energy calculations, report layout and production energy table. Select a level or a table row to inspect its properties. Search the index by component name, or browse actions, fields, navigation, overlays and data. Each section has a direct link and runs in both themes.

Check [`web/src/components/ui/`](../../web/src/components/ui/) and the existing workflow before adding a control. Import components through `@/components/ui/`.

- `Button` and `ToolButton` supply actions for forms and the canvas toolbar. Variants: `default`, `outline`, `ghost`, `tool` (canvas tools), `soft` (tinted inspector actions), `destructive`, `row`, `segment`; sizes include `icon-xs` (rail headings), `tool` and `tool-sm`. `ToolButton` shares its accessible name with its tooltip by default. The minimap and the catalog use `ZoomControls` for the zoom readout and actions. `Kbd` displays shortcuts in the command palette.
- `Input`, `NativeSelect`, `Checkbox`, `Switch` and `SegmentedControl` cover text, choices, settings and display modes. Canvas and path comparison share the native `EnergySourceMenu` with two options, ΔE<sub>gas</sub> and ΔG<sub>sol</sub>. Settings → Energy controls the relative energy unit and decimal places for both views. The vibration selector uses `SelectMenu`. The route menu shares its `Button` select variant and dropdown surface, with columns for the route name, maximum barrier and end energy. Both project creation entry points use `CreateProjectForm`.
- `Sidebar` and `Tabs` form the navigation surfaces. `SidebarGroupLabel`, `SidebarMenuItem`, `SidebarMenuButton`, `SidebarMenuAction` (revealed on hover, focus or while its menu is open) and `SidebarMenuSub` build the project, canvas and file rows. `DropdownMenu`, `Popover` and `Dialog` handle positioning, keyboard interaction and focus. Confirmation and candidate dialogs share `DialogFooter`.
- `Table` keeps the energy grid scrollable inside its panel. `PropertyList` lays out node and source facts. `Badge` displays termination state and `EmptyState` presents empty views in the canvas, energy table and inspector.

The project owns its shadcn/ui source and uses Radix primitives. When another control is needed, check the shadcn registry from `web/`, then adapt the component to the existing token map and verify it in both themes. [`components.json`](../../web/components.json) defines the aliases, Radix style and CSS entry. Keep CSS motion short and respect reduced-motion preferences.

## CSS boundaries

[`src/styles.css`](../../web/src/styles.css) loads the Tailwind v4 theme and utilities, maps semantic utility names to `--rxn-*`, and orders the workbench and component layers. Root theme changes also reach Radix portals. The app uses a small document base so that Ketcher can own the styles inside its editor.

- `tokens.css` supplies theme values shared across CSS and Tailwind, including the foreground on the primary button.
- `windowToolbar.css` and `projectRail.css` position the window controls, tabs, project and file lists, dividers and resize handles.
- `workbenchControls.css` owns the floating toolbar, energy table and candidate review layout. `settings.css` arranges the popover columns.
- `shell.css`, `canvas.css`, `panels.css` and `workbench.css` own the workbench grid, inspector and domain surfaces. Node geometry, connector hit areas, molecular element colors and report drawing colors belong to the corresponding renderer.

Put a shared appearance or state in the component variant. Keep feature layout next to the feature. Remove superseded local selectors when moving a control to the shared implementation.

## Verification

Run `npm run build` and `npm run test` from `web/`. Preview with `npm run dev` at `http://127.0.0.1:5173/`. Check light/dark themes at 1440px, both sides of the 1180px shell transition and a 390px narrow window. Exercise settings, sidebar collapse/resize, canvas selection and energy table; inspect focus, disabled controls, text overlap, horizontal overflow and console errors. For pure extraction, compare rendered geometry and computed styles before/after rather than relying on a successful build alone.
