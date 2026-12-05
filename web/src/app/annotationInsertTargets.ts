import type { CanvasAnnotation } from "../domain/projectPackages"

export type AnnotationLayer = "canvas" | "comparison"

/**
 * Where an image started being read. Captured before any `await` so the finished
 * annotations land on the canvas, layer and project the user actually chose.
 */
export type AnnotationInsertTarget = {
  projectId: string
  canvasId: string
  layer: AnnotationLayer
  lifecycleGeneration: number
}

type Annotated = {
  annotations?: CanvasAnnotation[]
  comparisonAnnotations?: CanvasAnnotation[]
}

export function withAppendedAnnotations<T extends Annotated>(
  value: T,
  layer: AnnotationLayer,
  annotations: CanvasAnnotation[],
): T {
  return layer === "canvas"
    ? { ...value, annotations: [...(value.annotations ?? []), ...annotations] }
    : { ...value, comparisonAnnotations: [...(value.comparisonAnnotations ?? []), ...annotations] }
}

/** Returns null when the target canvas no longer exists, so a deleted canvas is never revived. */
export function insertAnnotationsIntoCanvases<T extends Annotated & { id: string }>(
  canvases: T[],
  canvasId: string,
  layer: AnnotationLayer,
  annotations: CanvasAnnotation[],
): T[] | null {
  if (!canvases.some((canvas) => canvas.id === canvasId)) return null
  return canvases.map((canvas) => (canvas.id === canvasId ? withAppendedAnnotations(canvas, layer, annotations) : canvas))
}
