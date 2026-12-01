import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useEffect, useRef } from "react"
import { Atom, Struct, Vec2 } from "ketcher-core"
import type { ChemicalMimeType, ConvertData, ConvertResult, Ketcher, StructServiceProvider } from "ketcher-core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { KetcherEditorHost } from "./KetcherEditorHost"

const mocks = vi.hoisted(() => {
  // Paper probes canvas on import; these tests use only Ketcher's data model.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return { canvas: this, save() {}, restore() {}, clearRect() {} } as unknown as CanvasRenderingContext2D
  })
  return {
    convert: vi.fn(),
    setMolecule: vi.fn(),
    size: { width: 1200, height: 600 },
    observe: vi.fn(),
    disconnect: vi.fn(),
    editor: {
      struct: vi.fn(),
      zoomAccordingContent: vi.fn(),
      render: {
        clientArea: null as HTMLElement | null,
        options: { microModeScale: 40, macroModeScale: 40, zoom: 1 },
        viewBox: { minX: 0, minY: 0, width: 1200, height: 600 },
        resizeViewBox: vi.fn(),
        setViewBox: vi.fn(),
      },
    },
  }
})

let notifyResize = () => {}

beforeEach(() => {
  mocks.setMolecule.mockReset().mockResolvedValue(undefined)
  mocks.size.width = 1200
  mocks.size.height = 600
  mocks.observe.mockReset()
  mocks.disconnect.mockReset()
  mocks.editor.struct.mockReset().mockReturnValue(new Struct())
  mocks.editor.zoomAccordingContent.mockReset()
  mocks.editor.render.options.zoom = 1
  mocks.editor.render.viewBox = { minX: 0, minY: 0, width: 1200, height: 600 }
  mocks.editor.render.resizeViewBox.mockReset().mockImplementation(() => {
    mocks.editor.render.viewBox = {
      ...mocks.editor.render.viewBox,
      width: mocks.size.width / mocks.editor.render.options.zoom,
      height: mocks.size.height / mocks.editor.render.options.zoom,
    }
  })
  mocks.editor.render.setViewBox.mockReset().mockImplementation((update: (box: typeof mocks.editor.render.viewBox) => typeof mocks.editor.render.viewBox) => {
    mocks.editor.render.viewBox = update(mocks.editor.render.viewBox)
  })
  notifyResize = () => {}
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { notifyResize = callback }
    observe = mocks.observe
    disconnect = mocks.disconnect
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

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
    const clientArea = useRef<HTMLDivElement>(null)
    useEffect(() => {
      if (ketcher.current) return
      Object.defineProperties(clientArea.current, {
        clientWidth: { get: () => mocks.size.width },
        clientHeight: { get: () => mocks.size.height },
      })
      mocks.editor.render.clientArea = clientArea.current
      ketcher.current = { structService: structServiceProvider.createStructService({}), setMolecule: mocks.setMolecule, editor: mocks.editor }
      onInit(ketcher.current)
    }, [onInit, structServiceProvider])
    return <div ref={clientArea}><button type="button" onClick={() => onInit(ketcher.current)}>Finish loading the macromolecule editor</button></div>
  },
}))

const mol = "chemical/x-mdl-molfile" as ChemicalMimeType
const cdxml = "chemical/x-cdxml" as ChemicalMimeType

async function openEditor(initialStructure = "") {
  const onReady = vi.fn()
  const { unmount } = render(<KetcherEditorHost initialStructure={initialStructure} onReady={onReady} onError={vi.fn()} />)
  await waitFor(() => expect(document.querySelector('link[data-rxncanvas-ketcher-style="true"]')).not.toBeNull())
  fireEvent.load(document.querySelector('link[data-rxncanvas-ketcher-style="true"]')!)
  await waitFor(() => expect(onReady).toHaveBeenCalledOnce())
  await waitFor(() => expect(mocks.observe).toHaveBeenCalled())
  return { ketcher: onReady.mock.calls[0][0] as Ketcher, onReady, unmount }
}

describe("Ketcher editor resizing", () => {
  let frame: FrameRequestCallback | null
  let requestFrame: ReturnType<typeof vi.spyOn>
  let cancelFrame: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    frame = null
    requestFrame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frame = callback
      return 17
    })
    cancelFrame = vi.spyOn(window, "cancelAnimationFrame")
  })

  const flushFrame = () => {
    act(() => frame?.(0))
    frame = null
  }

  it("reframes the current edits after narrowing without reloading the initial molecule", async () => {
    const { onReady } = await openEditor("initial KET")
    const editedStruct = new Struct()
    const atomId = editedStruct.atoms.add(new Atom({ label: "N", pp: new Vec2(8, 4) }))
    mocks.editor.struct.mockReturnValue(editedStruct)

    mocks.size.width = 390
    mocks.size.height = 844
    act(notifyResize)
    flushFrame()

    expect(mocks.editor.zoomAccordingContent).toHaveBeenCalledExactlyOnceWith(editedStruct)
    expect(mocks.editor.render.viewBox).toEqual({ minX: 125, minY: -262, width: 390, height: 844 })
    expect(editedStruct.atoms.get(atomId)!.pp).toEqual(new Vec2(8, 4))
    expect(mocks.setMolecule).toHaveBeenCalledExactlyOnceWith("initial KET", { needZoom: true })
    expect(onReady).toHaveBeenCalledOnce()
  })

  it("does not disturb the view for unchanged sizes, hidden areas, or empty structures", async () => {
    await openEditor()
    mocks.editor.render.viewBox.minX = 1000
    mocks.editor.render.viewBox.minY = 800
    act(notifyResize)
    mocks.size.width = 0
    act(notifyResize)
    mocks.size.width = 390
    mocks.size.height = 0
    act(notifyResize)
    expect(requestFrame).not.toHaveBeenCalled()

    mocks.size.height = 844
    act(notifyResize)
    flushFrame()

    expect(mocks.editor.render.viewBox.minX).toBe(1000)
    expect(mocks.editor.render.viewBox.minY).toBe(800)
    expect(mocks.editor.zoomAccordingContent).not.toHaveBeenCalled()
    expect(mocks.editor.render.setViewBox).not.toHaveBeenCalled()

    mocks.size.width = 480
    act(notifyResize)
    mocks.size.width = 0
    flushFrame()
    expect(mocks.editor.render.resizeViewBox).toHaveBeenCalledOnce()
  })

  it("coalesces resizes using the latest dimensions and cancels pending work on close", async () => {
    const { unmount } = await openEditor()
    const struct = new Struct()
    struct.atoms.add(new Atom({ label: "N", pp: new Vec2(8, 4) }))
    mocks.editor.struct.mockReturnValue(struct)

    mocks.size.width = 600
    act(notifyResize)
    mocks.size.width = 390
    act(notifyResize)
    expect(requestFrame).toHaveBeenCalledOnce()
    flushFrame()
    expect(mocks.editor.render.viewBox).toEqual({ minX: 125, minY: -140, width: 390, height: 600 })

    mocks.size.width = 480
    act(notifyResize)
    unmount()

    expect(mocks.disconnect).toHaveBeenCalledOnce()
    expect(cancelFrame).toHaveBeenCalledExactlyOnceWith(17)
    expect(mocks.editor.zoomAccordingContent).toHaveBeenCalledOnce()
  })
})

describe("Ketcher editor conversions", () => {
  beforeEach(() => {
    mocks.convert.mockReset()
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
    await openEditor("initial KET")
    structure = "edited KET"

    fireEvent.click(screen.getByRole("button", { name: "Finish loading the macromolecule editor" }))

    expect(structure).toBe("edited KET")
  })

  it("keeps overlapping copy and save conversions in their requested formats", async () => {
    const service = (await openEditor()).ketcher.structService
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
    const service = (await openEditor()).ketcher.structService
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
    const service = (await openEditor()).ketcher.structService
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
