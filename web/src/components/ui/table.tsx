import type { ComponentProps, Ref } from "react"
import { cn } from "@/lib/utils"

export function Table({ containerRef, className, ...props }: ComponentProps<"table"> & { containerRef?: Ref<HTMLDivElement> }) {
  return <div data-slot="table-container" className="min-h-0 min-w-0 overflow-auto" ref={containerRef}>
    <table {...props} data-slot="table" className={cn("ui-table", className)} />
  </div>
}
