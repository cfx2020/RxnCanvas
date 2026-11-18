import type { RenderOptions } from "ketcher-core"

const depictionCache = new Map<string, Promise<string | null>>()
let rendererModule: Promise<typeof import("ketcher-core")> | null = null

export function renderManualStructureSvg(molfile: string, width: number, height: number): Promise<string | null> {
  const key = JSON.stringify([molfile, width, height])
  const cached = depictionCache.get(key)
  if (cached) return cached
  const result = renderMolfile(molfile, width, height).catch((error: unknown) => {
    depictionCache.delete(key)
    throw error
  })
  depictionCache.set(key, result)
  if (depictionCache.size > 128) depictionCache.delete(depictionCache.keys().next().value!)
  return result
}

async function renderMolfile(molfile: string, width: number, height: number): Promise<string | null> {
  const { MolSerializer, Render, StereLabelStyleType } = await (rendererModule ??= import("ketcher-core").catch((error: unknown) => {
    rendererModule = null
    throw error
  }))
  const structure = new MolSerializer().deserialize(molfile)
  if (structure.atoms.size === 0) return null
  structure.rescale()
  const host = document.createElement("div")
  Object.assign(host.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: `${width}px`,
    height: `${height}px`,
    pointerEvents: "none",
  })
  host.setAttribute("aria-hidden", "true")
  document.body.append(host)
  let renderer: InstanceType<typeof Render> | undefined
  try {
    // Ketcher supplies defaults at runtime, although its type requires all options.
    renderer = new Render(host, {
      width,
      height,
      autoScale: true,
      autoScaleMargin: 10,
      atomColoring: false,
      showValence: false,
      showValenceWarnings: false,
      stereoLabelStyle: StereLabelStyleType.IUPAC,
    } as RenderOptions)
    renderer.setMolecule(structure)
    const svg = host.querySelector("svg")
    if (!svg) return null
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg")
    return svg.outerHTML
  } finally {
    renderer?.paper.remove()
    host.remove()
  }
}
