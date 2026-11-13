import { describe, expect, it, vi } from "vitest"
import type { PointerEvent } from "react"
import type { FlowBarrier, FlowEdge, FlowNode } from "../domain/projectPackages"
import type { ProjectWorkspaceStateSetters } from "./appStateAppliers"
import {
  completeConnectionToNodeAction,
  endCanvasPointerAction,
  finishConnectionDraftAtClientPointAction,
  handleNodePointerDownAction,
  handlePointerMoveAction,
} from "./appCanvasPointerActions"
import type { CanvasDragState } from "./canvasEditState"
import type { CanvasEditSnapshot } from "./projectWorkspace"

const nodes: FlowNode[] = [
  {
    id: "node-a",
    label: "A",
    formula: "H2",
    kind: "reactant",
    method: "demo",
    solvent: "none",
    energyGas: null,
    energySolution: null,
    energyUnit: "hartree",
    position: { x: 10, y: 20 },
  },
  {
    id: "node-b",
    label: "B",
    formula: "H2",
    kind: "product",
    method: "demo",
    solvent: "none",
    energyGas: null,
    energySolution: null,
    energyUnit: "hartree",
    position: { x: 80, y: 120 },
  },
]

const edges: FlowEdge[] = [
  { id: "edge-ab", sourceId: "node-a", targetId: "node-b", label: "path" },
]

const barriers: FlowBarrier[] = [
  { id: "barrier-ab", sourceId: "node-a", targetId: "node-b", label: "12.3" },
]

function appStateSetters(overrides: Partial<ProjectWorkspaceStateSetters> = {}): ProjectWorkspaceStateSetters {
  return {
    setFiles: vi.fn(),
    setNodes: vi.fn(),
    setEdges: vi.fn(),
    setBarriers: vi.fn(),
    setAnnotations: vi.fn(),
    setViewport: vi.fn(),
    setSelectedNodeIds: vi.fn(),
    setSelectedEdgeIds: vi.fn(),
    setSelectedBarrierIds: vi.fn(),
    setSelectedFileId: vi.fn(),
    setSelectedFileIds: vi.fn(),
    setLastSelectedFileId: vi.fn(),
    setEnergyDisplayOptions: vi.fn(),
    setViewMode: vi.fn(),
    setInspectorMode: vi.fn(),
    setKeyboardEdgeSourceId: vi.fn(),
    setConnectionDraft: vi.fn(),
    setBarrierDraft: vi.fn(),
    setDragState: vi.fn(),
    setCandidateReview: vi.fn(),
    setCandidateRegisterBusy: vi.fn(),
    setStructurePreviewNodeId: vi.fn(),
    ...overrides,
  }
}

function pointerEvent<TElement extends HTMLElement = HTMLElement>(
  options: Partial<PointerEvent<TElement>> = {},
): PointerEvent<TElement> {
  return {
    button: 0,
    pointerId: 7,
    clientX: 20,
    clientY: 30,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    currentTarget: { setPointerCapture: vi.fn() },
    ...options,
  } as unknown as PointerEvent<TElement>
}

describe("appCanvasPointerActions", () => {
  it("copies the selected node subgraph before starting modifier copy drag", () => {
    const setNodes = vi.fn()
    const setEdges = vi.fn()
    const setBarriers = vi.fn()
    const setDragState = vi.fn()
    const pushEditHistory = vi.fn()
    const setters = appStateSetters({ setNodes, setEdges, setBarriers, setDragState })

    handleNodePointerDownAction({
      event: pointerEvent(),
      node: nodes[1],
      currentSelection: {
        nodeIds: ["node-a", "node-b"],
        edgeIds: [],
        barrierIds: [],
      },
      nodes,
      edges,
      barriers,
      reservedIds: {
        nodeIds: ["node-a-copy", "node-b-copy"],
        edgeIds: ["edge-ab-copy"],
        barrierIds: ["barrier-ab-copy"],
      },
      screenToWorld: () => ({ x: 20, y: 30 }),
      appStateSetters: setters,
      pushEditHistory,
      copyModifier: true,
    })

    expect(pushEditHistory).toHaveBeenCalledTimes(1)
    const copiedNodes = setNodes.mock.calls[0][0] as FlowNode[]
    expect(copiedNodes.map((node) => [node.id, node.label, node.position])).toEqual([
      ["node-a", "A", { x: 10, y: 20 }],
      ["node-b", "B", { x: 80, y: 120 }],
      ["node-a-copy-2", "A", { x: 10, y: 20 }],
      ["node-b-copy-2", "B", { x: 80, y: 120 }],
    ])
    expect(setEdges).toHaveBeenCalledWith([
      ...edges,
      { id: "edge-ab-copy-2", sourceId: "node-a-copy-2", targetId: "node-b-copy-2", label: "path" },
    ])
    expect(setBarriers).toHaveBeenCalledWith([
      ...barriers,
      { id: "barrier-ab-copy-2", sourceId: "node-a-copy-2", targetId: "node-b-copy-2", label: "12.3" },
    ])
    expect(setDragState).toHaveBeenCalledWith(expect.objectContaining({
      kind: "node",
      mode: "copy",
      subjects: [
        { nodeId: "node-a-copy-2", origin: { x: 10, y: 20 } },
        { nodeId: "node-b-copy-2", origin: { x: 80, y: 120 } },
      ],
    }))
  })

  it("does not push another history entry when finishing copy drag", () => {
    const setNodes = vi.fn()
    const pushEditHistory = vi.fn()
    const dragState: CanvasDragState<CanvasEditSnapshot> = {
      kind: "node",
      pointerId: 7,
      nodeId: "node-a-copy",
      start: { x: 10, y: 20 },
      subjects: [{ nodeId: "node-a-copy", origin: { x: 10, y: 20 } }],
      mode: "copy",
      snapshot: {
        nodes,
        edges,
        barriers,
        selectedNodeIds: ["node-a"],
        selectedEdgeIds: [],
        selectedBarrierIds: [],
      },
    }

    endCanvasPointerAction({
      event: pointerEvent<HTMLDivElement>({ clientX: 42, clientY: 58 } as Partial<PointerEvent<HTMLDivElement>>),
      dragState,
      connectionDraft: null,
      barrierDraft: null,
      nodes: [...nodes, { ...nodes[0], id: "node-a-copy" }],
      edges,
      barriers,
      selection: { nodeIds: ["node-a-copy"], edgeIds: [], barrierIds: [] },
      nodeIdSet: new Set(nodes.map((node) => node.id)),
      screenToWorld: () => ({ x: 42, y: 58 }),
      finishConnectionDraftAtClientPoint: vi.fn(),
      appStateSetters: appStateSetters({ setNodes }),
      pushEditHistory,
    })

    expect(pushEditHistory).not.toHaveBeenCalled()
    expect(setNodes).toHaveBeenCalledTimes(1)
  })

  it("snaps barrier drafts to the nearest target middle side", () => {
    let barrierDraft = {
      pointerId: 7,
      sourceId: "node-a",
      current: { x: 20, y: 30 },
    }
    const setBarrierDraft = vi.fn((updater) => {
      barrierDraft = updater(barrierDraft)
    })

    handlePointerMoveAction({
      pointerId: 7,
      clientX: 288,
      clientY: 229,
      connectionDraft: null,
      barrierDraft,
      dragState: null,
      nodes,
      connectionSnapRadiusWorld: 44,
      screenToWorld: (point) => point,
      appStateSetters: appStateSetters({ setBarrierDraft }),
    })

    expect(barrierDraft).toEqual({
      pointerId: 7,
      sourceId: "node-a",
      current: { x: 290, y: 227 },
      snapTargetId: "node-b",
      snapTargetSide: "right",
    })
  })

  it.each(["pointerup", "pointercancel"])("handles a barrier's magnetic target on %s", (type) => {
    const setBarriers = vi.fn()
    const setBarrierDraft = vi.fn()
    const pushEditHistory = vi.fn()

    endCanvasPointerAction({
      event: pointerEvent<HTMLDivElement>({ type, clientX: 288, clientY: 229 }),
      dragState: null,
      connectionDraft: null,
      barrierDraft: {
        pointerId: 7,
        sourceId: "node-a",
        current: { x: 290, y: 227 },
        snapTargetId: "node-b",
        snapTargetSide: "right",
      },
      nodes,
      edges,
      barriers: [],
      selection: { nodeIds: [], edgeIds: [], barrierIds: [] },
      nodeIdSet: new Set(nodes.map((node) => node.id)),
      screenToWorld: (point) => point,
      finishConnectionDraftAtClientPoint: vi.fn(),
      barrierSnapRadiusWorld: 44,
      appStateSetters: appStateSetters({ setBarriers, setBarrierDraft }),
      pushEditHistory,
    })

    if (type === "pointercancel") {
      expect(pushEditHistory).not.toHaveBeenCalled()
      expect(setBarriers).not.toHaveBeenCalled()
    } else {
      expect(pushEditHistory).toHaveBeenCalledTimes(1)
      expect(setBarriers).toHaveBeenCalledWith([expect.objectContaining({
        sourceId: "node-a",
        targetId: "node-b",
      })])
    }
    expect(setBarrierDraft).toHaveBeenCalledWith(null)
  })

  it("finishes an addition at the main-edge midpoint and a release at a species card", () => {
    const species = { ...nodes[0], id: "species", label: "Mn", position: { x: 700, y: 0 } }
    const canvasNodes = [...nodes, species]
    const setNodes = vi.fn()
    const setEdges = vi.fn()
    const setConnectionDraft = vi.fn()
    const pushEditHistory = vi.fn()
    const setters = appStateSetters({ setNodes, setEdges, setConnectionDraft })
    finishConnectionDraftAtClientPointAction({
      pointerId: 7, clientX: 0, clientY: 0,
      connectionDraft: { pointerId: 7, sourceId: "species", current: { x: 0, y: 0 }, snapTargetId: "node-b", snapPathEdgeId: "edge-ab" },
      nodes: canvasNodes, edges, nodeIdSet: new Set(canvasNodes.map((node) => node.id)), appStateSetters: setters, pushEditHistory, now: 123,
    })
    expect(setEdges.mock.calls[0][0]).toContainEqual({ id: "edge-123", sourceId: "species", targetId: "node-b", label: "path", stepRole: "addition", pathEdgeId: "edge-ab" })
    expect(setNodes.mock.calls[0][0].find((node: FlowNode) => node.id === "species").pathRole).toBe("participant")
    completeConnectionToNodeAction({
      event: pointerEvent({ pointerId: 8 }), targetId: "species",
      connectionDraft: { pointerId: 8, sourceId: "node-a", current: { x: 0, y: 0 }, pathEdgeId: "edge-ab" },
      nodes: canvasNodes, edges, appStateSetters: setters, pushEditHistory,
    })
    expect(setEdges.mock.calls[1][0]).toContainEqual(expect.objectContaining({ sourceId: "node-a", targetId: "species", stepRole: "release", pathEdgeId: "edge-ab" }))
    expect(pushEditHistory).toHaveBeenCalledTimes(2)
  })
})
