import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// Teach tailwind-merge the project theme keys so they are not mistaken for colors or dropped.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["caption", "small", "ui", "body", "label", "subtitle"],
      radius: ["control", "menu", "panel", "tool", "toolbar"],
      shadow: ["menu", "dialog", "pressed"],
      tracking: ["label"],
      spacing: ["control", "compact"],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
