# Step midpoint connections

Addition and Release belong to a specific main path edge. Drag a species card's ordinary output to a main edge's midpoint to create an Addition. Drag out from that midpoint to a species card to create a Release. The card's upper Addition/Release ports have been removed. Normal node-to-node paths and barrier handles retain their existing interactions.

`FlowEdge.pathEdgeId` identifies the owning main edge for an `addition` or `release`. The node endpoints remain directed chemical relationships: an Addition uses the species as `sourceId` and the main edge's target as `targetId`; a Release uses the main edge's source as `sourceId` and the species as `targetId`. The shared point is the main curve at `t = 0.5`; both side curves use its tangent. `path` and `branch` edges can own these connections, but another side curve cannot.

Energy propagation consumes additions and releases by main edge ID. Crossing that edge subtracts the added species and adds the released species, with each species' coefficient and existing energy units/corrections. A sibling branch does not inherit these terms. The initial main-path state remains the baseline.

A species card can connect to multiple main-path steps, with an independent Addition or Release on each step. Drawing the same connection again leaves it unchanged; changing the role on one step replaces only that step's connection. A node already connected as a main-path state cannot become a side species through this gesture. Removing a main edge or either endpoint also removes its side connections, while retaining other species cards and their connections to other steps. Undo restores the complete graph. Copy/paste includes a side connection only when its main edge is copied and remaps `pathEdgeId` to the copied main edge.

Project serialization preserves the explicit reference. Invalid or absent main-edge references are removed during normalization; there is no inference from node position or former node-only attachments. Existing project files on disk are not migrated by this change. CDXML side arrows use the midpoint of the specific exported main-path segment.

Behavior checks: `stepMidpoint.test.ts`, `stepCompositionAuthoring.test.ts`, `appCanvasPointerActions.test.ts`, `App.test.tsx`, `energyDisplay.test.ts`, and `reportExports.test.ts`. Browser QA covers both drag directions, dragging main-path endpoints, deleting/undoing/redoing a step, and desktop/narrow layouts.
