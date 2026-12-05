import { afterEach, describe, expect, it, vi } from "vitest"

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(globalThis, "__rxncanvasSerializedCallbackRan")
})

describe("3Dmol callback contract", () => {
  it("preserves function callbacks and their captured state", async () => {
    const { makeFunction } = await vi.importActual<typeof import("3dmol")>("3dmol")
    let selected = 0
    const callback = () => { selected++ }
    const normalized = makeFunction(callback)

    expect(normalized).toBe(callback)
    normalized()
    expect(selected).toBe(1)
  })

  it("never executes a serialized callback from molecular metadata", async () => {
    const { makeFunction } = await vi.importActual<typeof import("3dmol")>("3dmol")
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const callback = makeFunction("(() => { globalThis.__rxncanvasSerializedCallbackRan = true; return () => {}; })()")

    callback()
    expect(Reflect.get(globalThis, "__rxncanvasSerializedCallbackRan")).toBeUndefined()
    expect(warning).toHaveBeenCalledWith("Invalid callback provided.")
  })
})
