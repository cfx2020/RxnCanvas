import { useState } from "react"

// When one modal replaces another, both should return to the original workbench control.
const openerByContent = new WeakMap<Element, HTMLElement>()

export function useOverlayFocus(returnFocusTo?: HTMLElement | null) {
  const [opener] = useState(() => {
    const active = returnFocusTo ?? document.activeElement
    if (!(active instanceof HTMLElement)) return null
    const layer = active.closest('[aria-modal="true"]')
    return (layer && openerByContent.get(layer)) || active
  })
  return {
    onOpenAutoFocus(event: Event) {
      if (event.target instanceof Element && opener) openerByContent.set(event.target, opener)
    },
    onCloseAutoFocus(event: Event) {
      event.preventDefault()
      if (document.activeElement === document.body && opener?.isConnected) opener.focus({ preventScroll: true })
    },
  }
}
