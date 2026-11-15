import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useEffect, useRef } from "react"
import type { ChemicalMimeType, ConvertData, ConvertResult, Ketcher, StructService, StructServiceProvider } from "ketcher-core"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { KetcherEditorHost } from "./KetcherEditorHost"

const mocks = vi.hoisted(() => ({ convert: vi.fn(), setMolecule: vi.fn() }))

vi.mock("ketcher-standalone", () => ({
  StandaloneStructServiceProvider: class {
    mode = "standalone"
    createStructService() {
      return { convert: mocks.convert }
    }
  },
}))

vi.mock("ketcher-react", () => ({
  Editor: ({ structServiceProvider, onInit }: { structServiceProvider: StructServiceProvider; onInit: (ketcher: unknown) => void }) => {
    const ketcher = useRef<unknown>(null)
    useEffect(() => {
      if (ketcher.current) return
      ketcher.current = { structService: structServiceProvider.createStructService({}), setMolecule: mocks.setMolecule }
      onInit(ketcher.current)
    }, [onInit, structServiceProvider])
    return <button type="button" onClick={() => onInit(ketcher.current)}>Finish loading the macromolecule editor</button>
  },
}))

const mol = "chemical/x-mdl-molfile" as ChemicalMimeType
const cdxml = "chemical/x-cdxml" as ChemicalMimeType

async function openEditor(): Promise<StructService> {
  const onReady = vi.fn()
  render(<KetcherEditorHost initialStructure="" onReady={onReady} onError={vi.fn()} />)
  await waitFor(() => expect(document.querySelector('link[data-rxncanvas-ketcher-style="true"]')).not.toBeNull())
  fireEvent.load(document.querySelector('link[data-rxncanvas-ketcher-style="true"]')!)
  await waitFor(() => expect(onReady).toHaveBeenCalledOnce())
  return (onReady.mock.calls[0][0] as Ketcher).structService
}

describe("Ketcher editor conversions", () => {
  beforeEach(() => {
    mocks.convert.mockReset()
    mocks.setMolecule.mockReset().mockResolvedValue(undefined)
    let listeners: Array<{ data: ConvertData; resolve: (result: ConvertResult) => void; reject: (error: Error) => void }> = []
    // Standalone 3.15 consumes every once-listener for every reply, then checks only input.
    mocks.convert.mockImplementation((data: ConvertData) => new Promise<ConvertResult>((resolve, reject) => {
      listeners.push({ data, resolve, reject })
      window.setTimeout(() => {
        const pending = listeners
        listeners = []
        for (const listener of pending) {
          if (listener.data.struct !== data.struct) continue
          if (data.struct === "unreadable") {
            listener.reject(new Error("Cannot load structure"))
          } else {
            listener.resolve({ struct: `${data.output_format}:${data.struct}`, format: listener.data.output_format })
          }
        }
      }, 0)
    }))
  })

  it("preserves edits when Ketcher repeats its initialization callback", async () => {
    let structure = ""
    mocks.setMolecule.mockImplementation(async (value: string) => { structure = value })
    const onReady = vi.fn()
    render(<KetcherEditorHost initialStructure="initial KET" onReady={onReady} onError={vi.fn()} />)
    await waitFor(() => expect(document.querySelector('link[data-rxncanvas-ketcher-style="true"]')).not.toBeNull())
    fireEvent.load(document.querySelector('link[data-rxncanvas-ketcher-style="true"]')!)
    await waitFor(() => expect(onReady).toHaveBeenCalledOnce())
    structure = "edited KET"

    fireEvent.click(screen.getByRole("button", { name: "Finish loading the macromolecule editor" }))

    expect(structure).toBe("edited KET")
  })

  it("keeps overlapping copy and save conversions in their requested formats", async () => {
    const service = await openEditor()
    const exportStructure = async () => {
      const molfile = await service.convert({ struct: "full KET", output_format: mol })
      const structureCdxml = await service.convert({ struct: "full KET", output_format: cdxml })
      return { molfile: molfile.struct, cdxml: structureCdxml.struct }
    }

    const results = await Promise.all([exportStructure(), exportStructure()])

    expect(results).toEqual([
      { molfile: `${mol}:full KET`, cdxml: `${cdxml}:full KET` },
      { molfile: `${mol}:full KET`, cdxml: `${cdxml}:full KET` },
    ])
  })

  it("finishes selection-copy and full-structure conversions with different inputs", async () => {
    const service = await openEditor()
    const conversions = Promise.all([
      service.convert({ struct: "selected KET", output_format: cdxml }),
      service.convert({ struct: "full KET", output_format: mol }),
    ])

    const results = await Promise.race([
      conversions,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 200)),
    ])

    expect(results).toEqual([
      { struct: `${cdxml}:selected KET`, format: cdxml },
      { struct: `${mol}:full KET`, format: mol },
    ])
  })

  it("continues queued conversions after a failed conversion", async () => {
    const service = await openEditor()
    const failed = service.convert({ struct: "unreadable", output_format: mol }).catch((error: Error) => error.message)
    const next = service.convert({ struct: "valid KET", output_format: cdxml })

    const results = await Promise.race([
      Promise.all([failed, next]),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 200)),
    ])

    expect(results).toEqual([
      "Cannot load structure",
      { struct: `${cdxml}:valid KET`, format: cdxml },
    ])
  })
})
