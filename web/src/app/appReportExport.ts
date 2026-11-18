import type { ChemicalMimeType } from "ketcher-core"
import type { FlowEdge, FlowNode, SourceFile } from "../domain/projectPackages"
import type { ReportExportNode, ReportExportOptions } from "../domain/reportExports"
import type { EnergyTableRow } from "./energyDisplay"
import type { ReactionBond } from "../domain/structurePerception"
import { automaticStructure } from "./automaticStructure"
import { chemicalMimeTypes, withIndigo } from "./indigoService"
import { preserveCdxmlValences } from "./structureCdxml"
import type { ExportedReportArtifact } from "./ReportPanels"
import {
  createAndSaveReportArtifacts,
  saveReportArtifactToDestination,
} from "./reportExportWorkflow"
import type { RxnCanvasDesktopApi } from "./appRuntimeEffects"

export async function exportSelectedReportFormats({
  exportOptions,
  abbreviateGroups = true,
  projectLabel,
  nodes,
  edges,
  files,
  rows,
  desktopApi,
  setExportBusy,
  setExportStatus,
  setExportArtifacts,
  onError = console.error,
}: {
  exportOptions: ReportExportOptions
  abbreviateGroups?: boolean
  projectLabel: string
  nodes: FlowNode[]
  edges: FlowEdge[]
  files: SourceFile[]
  rows: EnergyTableRow[]
  desktopApi: RxnCanvasDesktopApi | undefined
  setExportBusy: (busy: boolean) => void
  setExportStatus: (status: string) => void
  setExportArtifacts: (artifacts: ExportedReportArtifact[]) => void
  onError?: (error: unknown) => void
}): Promise<boolean> {
  if (exportOptions.formats.length === 0) return true
  setExportBusy(true)
  setExportStatus("Preparing export...")
  try {
    const exportNodes = await reportExportNodesWithStructures(nodes, files, exportOptions.formats, abbreviateGroups)
    const result = await createAndSaveReportArtifacts(exportOptions, {
      projectLabel,
      nodes: exportNodes,
      edges,
      files,
      rows,
    }, (artifact) => saveReportArtifactToDestination(artifact, desktopApi))
    setExportArtifacts(result.artifacts)
    setExportStatus(result.status)
    return true
  } catch (error) {
    onError(error)
    const message = error instanceof Error && error.message ? error.message : "Unknown error."
    setExportStatus(`Export failed: ${message}`)
    return false
  } finally {
    setExportBusy(false)
  }
}

type StructureConversionInput = {
  struct: string
  inputFormat: ChemicalMimeType
  reactionBonds?: ReactionBond[]
}

async function reportExportNodesWithStructures(
  nodes: FlowNode[],
  files: SourceFile[],
  formats: ReportExportOptions["formats"],
  abbreviateGroups: boolean,
): Promise<ReportExportNode[]> {
  if (!formats.includes("cdxml")) return nodes
  const exportNodes: ReportExportNode[] = []
  for (const node of nodes) {
    const input = await structureConversionInput(node, files, abbreviateGroups)
    if (!input) {
      exportNodes.push(node)
      continue
    }
    const cdxml = await convertStructureToKetcherCdxml(input)
    exportNodes.push({ ...node, manualStructureCdxml: cdxml })
  }
  return exportNodes
}

async function convertStructureToKetcherCdxml(
  input: StructureConversionInput,
): Promise<string> {
  const result = await withIndigo((service) => service.convert({
    struct: input.struct,
    input_format: input.inputFormat,
    output_format: chemicalMimeTypes.cdxml,
  }))
  const cdxml = result.struct.trim()
  if (!cdxml) throw new Error("Ketcher returned an empty CDXML structure.")
  return input.inputFormat === chemicalMimeTypes.mol ? preserveCdxmlValences(cdxml, input.struct, input.reactionBonds) : cdxml
}

async function structureConversionInput(node: FlowNode, files: SourceFile[], abbreviateGroups: boolean): Promise<StructureConversionInput | null> {
  if (node.manualStructureCdxml) return null
  if (node.manualStructureKet?.trim()) {
    return {
      struct: node.manualStructureKet,
      inputFormat: chemicalMimeTypes.ket,
    }
  }
  if (node.manualStructureMolfile?.trim()) {
    return {
      struct: node.manualStructureMolfile,
      inputFormat: chemicalMimeTypes.mol,
    }
  }
  if (!node.sourceFileId) return null
  const parse = files.find((file) => file.id === node.sourceFileId)?.parse
  if (!parse) return null
  const candidate = node.sourceCandidateId
    ? parse.candidates.find((item) => item.candidateId === node.sourceCandidateId)
    : undefined
  const preview = candidate?.coordinatePreview ?? parse.coordinatePreview
  const atoms = preview?.atoms ?? []
  if (!atoms.length) return null
  const imaginaryModes = node.kind === "transition"
    ? (preview?.vibrationModes ?? []).filter((mode) => Number.isFinite(mode.frequencyCm1) && mode.frequencyCm1 < 0)
    : []
  const generated = await automaticStructure(
    atoms, node.charge ?? candidate?.charge, node.spinMultiplicity ?? candidate?.spinMultiplicity,
    imaginaryModes.length === 1 ? imaginaryModes[0] : undefined,
    abbreviateGroups,
  )
  return { struct: generated.molfile, inputFormat: chemicalMimeTypes.mol, reactionBonds: generated.reactionBonds }
}
