import type { ChemicalMimeType, StructService } from "ketcher-core"

export const chemicalMimeTypes = {
  cdxml: "chemical/x-cdxml" as ChemicalMimeType,
  ket: "chemical/x-indigo-ket" as ChemicalMimeType,
  mol: "chemical/x-mdl-molfile" as ChemicalMimeType,
} as const

let servicePromise: Promise<StructService> | null = null
let pending: Promise<unknown> = Promise.resolve()

export function withIndigo<T>(operation: (service: StructService) => Promise<T>): Promise<T> {
  // Standalone shares one runtime and does not correlate simultaneous responses.
  const result = pending.then(async () => {
    const service = await (servicePromise ??= import("ketcher-standalone/dist/binaryWasmNoRender")
      // Per-call options require an attached Ketcher editor in standalone 3.15.
      .then(({ StandaloneStructServiceProvider }) => new StandaloneStructServiceProvider().createStructService({
        "molfile-saving-mode": "3000",
        "ignore-stereochemistry-errors": true,
      }))
      .catch((error: unknown) => {
        servicePromise = null
        throw error
      }))
    return operation(service)
  })
  pending = result.catch(() => undefined)
  return result
}
