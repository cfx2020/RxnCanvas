import type { CanvasAnnotation, Point } from "../domain/projectPackages"
import { clamp } from "./canvasGeometry"

export const maxCanvasImageFileBytes = 10 * 1024 * 1024

export function isEditablePasteTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName.toLowerCase()
  return target.isContentEditable || tag === "input" || tag === "textarea" || tag === "select"
}

export function imageFilesFromClipboardData(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return []
  const files = Array.from(clipboardData.files ?? []).filter((file) => file.type.startsWith("image/"))
  if (files.length > 0) return files
  return Array.from(clipboardData.items ?? [])
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null && file.type.startsWith("image/"))
}

export function clipboardMayContainImage(clipboardData: DataTransfer | null): boolean {
  if (!clipboardData) return true
  const types = Array.from(clipboardData.types ?? [])
  if (types.length === 0) return true
  return types.some((type) => (
    type === "Files"
    || type.startsWith("image/")
    || type === "public.tiff"
    || type === "public.png"
  ))
}

export async function imageFilesFromSystemClipboard(): Promise<File[]> {
  const read = navigator.clipboard?.read
  if (typeof read !== "function") return []
  try {
    const clipboardItems = await read.call(navigator.clipboard)
    const files: File[] = []
    for (const item of clipboardItems) {
      const imageType = item.types.find((type) => type.startsWith("image/"))
      if (!imageType) continue
      const blob = await item.getType(imageType)
      const extension = imageType.split("/")[1] || "png"
      files.push(new File([blob], `Pasted image.${extension}`, { type: imageType }))
    }
    return files
  } catch {
    return []
  }
}

export function createCanvasAnnotationId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === "function") return `${prefix}-${globalThis.crypto.randomUUID()}`
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function isCanvasImageFile(file: File): boolean {
  const lowerName = file.name.toLowerCase()
  return file.type.startsWith("image/")
    || lowerName.endsWith(".png")
    || lowerName.endsWith(".jpg")
    || lowerName.endsWith(".jpeg")
    || lowerName.endsWith(".webp")
    || lowerName.endsWith(".gif")
}

export async function imageAnnotationFromFile(
  file: File,
  center: Point,
): Promise<Extract<CanvasAnnotation, { type: "image" }> | null> {
  if (file.size > maxCanvasImageFileBytes) return null
  const dataUrl = await readFileAsDataUrl(file)
  if (!dataUrl.startsWith("data:image/")) return null
  const size = await imageSizeFromDataUrl(dataUrl)
  const maxWidth = 260
  const scale = Math.min(1, maxWidth / Math.max(1, size.width))
  const width = Math.max(48, Math.round(size.width * scale))
  const height = Math.max(48, Math.round(size.height * scale))
  return {
    id: createCanvasAnnotationId("image"),
    type: "image",
    position: {
      x: Math.round(center.x - width / 2),
      y: Math.round(center.y - height / 2),
    },
    dataUrl,
    width,
    height,
    name: file.name || "Pasted image",
  }
}

export function estimatedInlineTextWidth(text: string): number {
  return Array.from(text).reduce((width, char) => {
    if (/\s/.test(char)) return width + 4
    if (/[\u3400-\u9fff]/.test(char)) return width + 12
    if (/[A-Z0-9Δ‡+=./()[\]{}–—-]/.test(char)) return width + 8.2
    return width + 6.8
  }, 0)
}

export function autoTextBoxWidthForValue(
  value: string,
  options: { placeholder: string; min: number; max: number; padding: number },
): number {
  const text = value.length > 0 ? value : options.placeholder
  const longestLine = text.split(/\r?\n/).reduce((longest, line) => (
    estimatedInlineTextWidth(line) > estimatedInlineTextWidth(longest) ? line : longest
  ), "")
  return clamp(Math.ceil(estimatedInlineTextWidth(longestLine || options.placeholder) + options.padding), options.min, options.max)
}

export function canvasTextAnnotationWidth(text: string): number {
  return autoTextBoxWidthForValue(text, {
    placeholder: "Text",
    min: 72,
    max: 420,
    padding: 26,
  })
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "")
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image clipboard item"))
    reader.readAsDataURL(file)
  })
}

function imageSizeFromDataUrl(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => resolve({
      width: image.naturalWidth || 240,
      height: image.naturalHeight || 160,
    })
    image.onerror = () => resolve({ width: 240, height: 160 })
    image.src = dataUrl
  })
}
