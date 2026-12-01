import type { ReactNode } from "react"

export function PropertyList({ items }: { items: readonly (readonly [string, ReactNode])[] }) {
  return <dl data-slot="property-list" className="m-0 grid min-w-0 text-ui leading-tight">
    {items.map(([label, value]) => <div key={label} className="grid min-h-7 grid-cols-[minmax(0,108px)_minmax(0,1fr)] items-baseline gap-2 py-1">
      <dt className="min-w-0 text-small font-semibold wrap-anywhere text-muted-foreground uppercase">{label}</dt>
      <dd className="m-0 flex min-w-0 justify-end text-right font-semibold wrap-anywhere text-(--rxn-ink-strong) tabular-nums">{value}</dd>
    </div>)}
  </dl>
}
