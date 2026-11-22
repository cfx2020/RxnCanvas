import { useEffect, useMemo, useRef, useState } from "react"
import { Scale } from "ketcher-core"
import type { Ketcher, StructServiceOptions } from "ketcher-core"
import { Editor } from "ketcher-react"
import { StandaloneStructServiceProvider } from "ketcher-standalone"
import ketcherStylesheetHref from "ketcher-react/dist/index.css?url"
let ketcherStylesheetPromise: Promise<void> | null = null

function ensureKetcherStylesheet(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve()
  if (document.querySelector(`link[data-rxncanvas-ketcher-style="true"]`)) return Promise.resolve()
  if (ketcherStylesheetPromise) return ketcherStylesheetPromise
  ketcherStylesheetPromise = new Promise<void>((resolve, reject) => {
    const link = document.createElement("link")
    link.rel = "stylesheet"
    link.href = ketcherStylesheetHref
    link.dataset.rxncanvasKetcherStyle = "true"
    link.onload = () => resolve()
    link.onerror = () => reject(new Error("Ketcher stylesheet failed to load."))
    document.head.appendChild(link)
  }).catch((error) => {
    ketcherStylesheetPromise = null
    throw error
  })
  return ketcherStylesheetPromise
}

type KetcherEditorHostProps = {
  initialStructure: string
  onReady: (ketcher: Ketcher) => void
  onError: (message: string) => void
}

export function KetcherEditorHost({ initialStructure, onReady, onError }: KetcherEditorHostProps) {
  const initializedKetcher = useRef<Ketcher | null>(null)
  const [readyKetcher, setReadyKetcher] = useState<Ketcher | null>(null)
  const structServiceProvider = useMemo(() => {
    const provider = new StandaloneStructServiceProvider()
    return {
      mode: provider.mode,
      createStructService(options: StructServiceOptions) {
        const service = provider.createStructService(options)
        const convert = service.convert.bind(service)
        let pendingConversion = Promise.resolve()
        // Standalone 3.15 consumes one-shot Convert listeners without correlating output formats.
        service.convert = (data, conversionOptions) => {
          const result = pendingConversion.then(() => convert(data, conversionOptions))
          pendingConversion = result.then(() => undefined, () => undefined)
          return result
        }
        return service
      },
    }
  }, [])
  const staticResourcesUrl = import.meta.env.BASE_URL || "/"
  const [stylesReady, setStylesReady] = useState(false)

  useEffect(() => {
    let canceled = false
    ensureKetcherStylesheet()
      .then(() => {
        if (!canceled) setStylesReady(true)
      })
      .catch((error: unknown) => {
        console.error("RxnCanvas Ketcher stylesheet failed", error)
        if (!canceled) {
          setStylesReady(true)
          onError("Ketcher styles could not load; the editor may look incomplete.")
        }
      })
    return () => {
      canceled = true
    }
  }, [onError])

  useEffect(() => {
    if (!readyKetcher) return
    const editor = readyKetcher.editor
    const render = editor.render
    const clientArea = render.clientArea
    let width = clientArea.clientWidth
    let height = clientArea.clientHeight
    let frame: number | null = null
    const observer = new ResizeObserver(() => {
      const nextWidth = clientArea.clientWidth
      const nextHeight = clientArea.clientHeight
      if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return
      width = nextWidth
      height = nextHeight
      if (frame !== null) return
      frame = window.requestAnimationFrame(() => {
        frame = null
        if (!clientArea.clientWidth || !clientArea.clientHeight) return
        render.resizeViewBox()
        const struct = editor.struct()
        if (struct.isBlank()) return
        editor.zoomAccordingContent(struct)
        // centerStruct() moves atoms and would change saved coordinates.
        const bounds = struct.getCoordBoundingBox()
        const center = Scale.modelToCanvas(bounds.min.add(bounds.max).scaled(0.5), render.options)
        render.setViewBox((viewBox) => ({
          ...viewBox,
          minX: center.x - viewBox.width / 2,
          minY: center.y - viewBox.height / 2,
        }))
      })
    })
    observer.observe(clientArea)
    return () => {
      observer.disconnect()
      if (frame !== null) window.cancelAnimationFrame(frame)
    }
  }, [readyKetcher])

  if (!stylesReady) return <div className="molecule-editor-status">Loading Ketcher editor…</div>

  return (
    <Editor
      staticResourcesUrl={staticResourcesUrl}
      structServiceProvider={structServiceProvider}
      disableMacromoleculesEditor={true}
      errorHandler={onError}
      onInit={(ketcher) => {
        // Ketcher repeats onInit when its lazy macromolecule editor finishes loading.
        if (initializedKetcher.current === ketcher) return
        initializedKetcher.current = ketcher
        const ready = initialStructure
          ? ketcher.setMolecule(initialStructure, { needZoom: true }).then(() => ketcher)
          : Promise.resolve(ketcher)
        ready
          .then(onReady)
          .catch((error: unknown) => {
            console.error("RxnCanvas Ketcher initial structure failed", error)
            onError("Ketcher loaded, but the initial structure could not be opened.")
            onReady(ketcher)
          })
          .finally(() => setReadyKetcher(ketcher))
      }}
    />
  )
}
