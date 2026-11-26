import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { X } from "lucide-react"
import type { ProjectValidationPayload } from "./projectPackageWorkflow"
import "./projectNotice.css"

export function ProjectValidationNotice({ validation, onDismiss }: {
  validation: ProjectValidationPayload | null
  onDismiss: (validation: ProjectValidationPayload) => void
}) {
  const issues = (validation?.issues ?? []).filter(issue => issue.severity === "error")
  const title = validation?.title ?? "Project notice"
  const message = issues.map(issue => issue.message).join("\n\n")
  const nativeNotice = window.rxncanvasDesktop?.showProjectNotice
  const presented = useRef<ProjectValidationPayload | null>(null)
  const backgroundNotices = useRef(new Map<string, Promise<unknown>>())
  const backgroundKey = issues.every(issue => ["source_details_failed", "image_load_failed"].includes(issue.code))
    ? JSON.stringify(issues.map(issue => [issue.code, issue.message])) : null
  const [nativeFailed, setNativeFailed] = useState<ProjectValidationPayload | null>(null)
  useEffect(() => {
    if (!validation || !message || !nativeNotice || presented.current === validation) return
    presented.current = validation
    let notice = backgroundKey ? backgroundNotices.current.get(backgroundKey) : undefined
    if (!notice) {
      notice = nativeNotice({ title, message })
      if (backgroundKey) backgroundNotices.current.set(backgroundKey, notice)
    }
    void notice.then(() => onDismiss(validation), () => setNativeFailed(validation))
  }, [validation, title, message, backgroundKey, nativeNotice, onDismiss])
  if (!validation || !message || (nativeNotice && nativeFailed !== validation)) return null
  return createPortal(
    <section className="project-notice" role="alert" aria-label="Project validation">
      <div className="project-notice-heading">
        <strong>{title}</strong>
        <button type="button" aria-label="Dismiss project notice" onClick={() => onDismiss(validation)}><X size={16} /></button>
      </div>
      <p>{message}</p>
    </section>, document.body,
  )
}
