import { describe, expect, it } from "vitest"
import { effectiveThemeFromAppearance, normalizeDesktopPreferences } from "./desktopPreferences"

describe("desktopPreferences", () => {
  it("normalizes bad preference payloads to safe defaults", () => {
    expect(normalizeDesktopPreferences({
      appearance: "neon",
      energyOutputUnit: "cal",
      energyDecimalPlaces: 20,
      abbreviateGroups: "false",
      sourceOpeners: {
        gaussian: { appPath: 42 },
        text: { appPath: "/Applications/TextEdit.app", label: "TextEdit" },
      },
    })).toEqual({
      schemaVersion: 1,
      autosaveEnabled: false,
      appearance: "system",
      energyOutputUnit: "kcal/mol",
      energyDecimalPlaces: null,
      abbreviateGroups: true,
      sourceOpeners: {
        text: { appPath: "/Applications/TextEdit.app", label: "TextEdit" },
      },
    })
  })

  it("retains an explicit choice to show complete structures", () => {
    expect(normalizeDesktopPreferences({ abbreviateGroups: false }).abbreviateGroups).toBe(false)
  })

  it("resolves system appearance from the current system theme", () => {
    expect(effectiveThemeFromAppearance("system", true)).toBe("dark")
    expect(effectiveThemeFromAppearance("system", false)).toBe("light")
    expect(effectiveThemeFromAppearance("dark", false)).toBe("dark")
  })
})
