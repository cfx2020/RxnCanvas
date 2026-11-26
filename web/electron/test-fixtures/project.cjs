const { graphRows, diffRows, sourceRows } = require("../../shared/project-rows.mjs")

function project(label = "Study") {
  return { project: { id: "study", label }, activeCanvasId: "canvas",
    canvases: [{ id: "canvas", label: "Path", nodes: [], edges: [], barriers: [], annotations: [],
      viewport: { x: 0, y: 0, zoom: 1 }, selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [] }] }
}
function initialChanges(state = project()) {
  return { tables: diffRows(undefined, graphRows(state)), sources: [], images: [] }
}
async function stageSource(documents, id, filePath, sourceId = "source") {
  const pending = await documents.request(id, "stageBytes", { filePath })
  const file = { id: sourceId, name: "original.log", kind: "Gaussian", status: "ready", preview: "", size: pending.size, checksum: pending.checksum }
  const metadata = await documents.request(id, "stageRows", { token: pending.token, rows: sourceRows(file).rows })
  return { ...file, ...metadata }
}
module.exports = { project, initialChanges, stageSource }
