export function xmlEscape(value: string): string {
  return value
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

export function xmlAttribute(value: string): string {
  return xmlEscape(value).replace(/"/g, "&quot;")
}
