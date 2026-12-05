import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react"
import type { CanvasAnnotation, Point } from "../domain/projectPackages"
import { canvasTextAnnotationWidth } from "./canvasAnnotations"

export type AnnotationContextMenuRequest = {
  x: number
  y: number
  annotationId: string
}

export function CanvasAnnotationView({
  annotation,
  editing,
  selected = false,
  zoom,
  onSelect,
  onBeginEdit,
  onBeginMove,
  onMove,
  onUpdateText,
  onDelete,
  onOpenContextMenu,
}: {
  annotation: CanvasAnnotation
  editing: boolean
  selected?: boolean
  zoom: number
  onSelect?: (annotationId: string) => void
  onBeginEdit: (annotationId: string) => void
  onBeginMove: (annotationId: string) => void
  onMove: (annotationId: string, position: Point) => void
  onUpdateText: (annotationId: string, text: string) => void
  onDelete: (annotationId: string) => void
  onOpenContextMenu: (request: AnnotationContextMenuRequest) => void
}) {
  const annotationText = annotation.type === "text" ? annotation.text : ""
  const [textDraft, setTextDraft] = useState(annotationText)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<{
    pointerId: number
    start: Point
    origin: Point
    moved: boolean
  } | null>(null)
  const suppressNextClickRef = useRef(false)

  useEffect(() => {
    if (annotation.type === "text" && !editing) setTextDraft(annotation.text)
  }, [annotation, editing])

  const openAnnotationContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    onSelect?.(annotation.id)
    onOpenContextMenu({
      x: event.clientX,
      y: event.clientY,
      annotationId: annotation.id,
    })
  }

  const startDrag = (event: PointerEvent<HTMLDivElement>, threshold: number) => {
    if (event.button !== 0) return
    event.stopPropagation()
    if (annotation.type === "image") event.preventDefault()
    onSelect?.(annotation.id)
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
      // Synthetic test events may not have an active pointer.
    }
    dragRef.current = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      origin: annotation.position,
      moved: false,
    }
    void threshold
  }

  const moveDrag = (event: PointerEvent<HTMLDivElement>, threshold: number) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    event.preventDefault()
    event.stopPropagation()
    const dx = event.clientX - drag.start.x
    const dy = event.clientY - drag.start.y
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < threshold) return
      drag.moved = true
      setDragging(true)
      onBeginMove(annotation.id)
    }
    const safeZoom = zoom > 0 ? zoom : 1
    onMove(annotation.id, {
      x: drag.origin.x + dx / safeZoom,
      y: drag.origin.y + dy / safeZoom,
    })
  }

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    event.stopPropagation()
    if (drag.moved) suppressNextClickRef.current = true
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    } catch {
      // Ignore synthetic pointer ids.
    }
    dragRef.current = null
    setDragging(false)
  }

  if (annotation.type === "image") {
    return (
      <div
        className={`canvas-annotation canvas-image-annotation${dragging ? " is-dragging" : ""}${selected ? " is-selected" : ""}`}
        data-annotation-id={annotation.id}
        style={{
          transform: `translate(${annotation.position.x}px, ${annotation.position.y}px)`,
          width: annotation.width,
          height: annotation.height,
        }}
        onPointerDown={(event) => startDrag(event, 2)}
        onPointerMove={(event) => moveDrag(event, 2)}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onContextMenu={openAnnotationContextMenu}
      >
        <img src={annotation.dataUrl} alt={annotation.name ?? "Pasted canvas image"} draggable={false} />
      </div>
    )
  }

  const textWidth = canvasTextAnnotationWidth(editing ? textDraft : annotation.text)

  return (
    <div
      className={`canvas-annotation canvas-text-annotation${editing ? " is-editing" : ""}${dragging ? " is-dragging" : ""}${selected ? " is-selected" : ""}`}
      data-annotation-id={annotation.id}
      style={{
        transform: `translate(${annotation.position.x}px, ${annotation.position.y}px)`,
        width: textWidth,
      }}
      onPointerDown={(event) => {
        if (editing) {
          event.stopPropagation()
          return
        }
        startDrag(event, 4)
      }}
      onPointerMove={(event) => {
        if (!editing) moveDrag(event, 4)
      }}
      onPointerUp={(event) => {
        if (!editing) endDrag(event)
      }}
      onPointerCancel={(event) => {
        if (!editing) endDrag(event)
      }}
      onContextMenu={openAnnotationContextMenu}
      onDoubleClick={(event) => {
        event.stopPropagation()
        onBeginEdit(annotation.id)
      }}
    >
      {editing ? (
        <CanvasTextAnnotationEditor
          annotation={annotation}
          onUpdateText={onUpdateText}
          onDelete={onDelete}
          onDraftChange={setTextDraft}
        />
      ) : (
        <button
          type="button"
          className="canvas-text-annotation-button"
          aria-label={`Edit canvas text ${annotation.text || "empty"}`}
          onClick={(event) => {
            event.stopPropagation()
            if (suppressNextClickRef.current) {
              suppressNextClickRef.current = false
              return
            }
            onSelect?.(annotation.id)
            onBeginEdit(annotation.id)
          }}
        >
          {annotation.text || "Text"}
        </button>
      )}
    </div>
  )
}

function CanvasTextAnnotationEditor({
  annotation,
  onUpdateText,
  onDelete,
  onDraftChange,
}: {
  annotation: Extract<CanvasAnnotation, { type: "text" }>
  onUpdateText: (annotationId: string, text: string) => void
  onDelete: (annotationId: string) => void
  onDraftChange: (text: string) => void
}) {
  const [value, setValue] = useState(annotation.text)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const finishedRef = useRef(false)

  useEffect(() => {
    setValue(annotation.text)
    onDraftChange(annotation.text)
  }, [annotation.text, onDraftChange])

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const finish = (apply: boolean) => {
    if (finishedRef.current) return
    finishedRef.current = true
    const next = apply ? value.trim() : annotation.text.trim()
    if (next) onUpdateText(annotation.id, next)
    else onDelete(annotation.id)
  }

  return (
    <textarea
      ref={inputRef}
      className="canvas-text-annotation-input"
      aria-label="Canvas text"
      value={value}
      placeholder="Type…"
      rows={1}
      onChange={(event) => {
        setValue(event.currentTarget.value)
        onDraftChange(event.currentTarget.value)
      }}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault()
          finish(true)
        }
        if (event.key === "Escape") {
          event.preventDefault()
          finish(false)
        }
      }}
    />
  )
}
