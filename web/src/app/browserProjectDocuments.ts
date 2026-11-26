import { restoreStoredProject, type StorageOpenResult } from "./projectStorage"

export async function openBrowserProjectArchive(file: File): Promise<string> {
  if (file.size > 512 * 1024 * 1024) throw new Error("Browser projects are limited to 512 MiB.")
  const response = await fetch("/api/project/open", {
    method: "POST", headers: { "content-type": "application/octet-stream", "x-rxncanvas-request": "1" }, body: file,
  })
  const result = await response.json()
  if (!response.ok || !result.ok) throw new Error(result.error?.message || "Could not open the project.")
  return (await restoreStoredProject(result.data as StorageOpenResult)).content
}
