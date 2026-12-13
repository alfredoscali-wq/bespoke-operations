import type { NetworkDeviceType } from "@/lib/network/constants"

export type UbiquitiFamily = "airmax-m" | "airmax-ac" | "airfiber" | "unknown"

export function classifyUbiquitiFamily(input: {
  firmwareVersion?: string | null
  model?: string | null
  loginPath?: string | null
}): UbiquitiFamily {
  const haystack =
    `${input.firmwareVersion ?? ""} ${input.model ?? ""} ${input.loginPath ?? ""}`.toLowerCase()
  if (/(airfiber|\baf[2345]\b|\baf-|\baf24|\baf5x)/.test(haystack)) return "airfiber"
  if (/\b(wa|xc|xw2|wc)\.v8\b|airmax\s*ac|5ac|nbe-5ac|pbe-5ac|lbe-5ac/.test(haystack)) {
    return "airmax-ac"
  }
  if (/\b(xm|xw)\.v[456]\b|nanostation\s*m|loco\s*m|airmax\s*m/.test(haystack)) {
    return "airmax-m"
  }
  if (input.loginPath === "/api/auth") return "airmax-ac"
  if (input.loginPath === "/api/login") return "airfiber"
  return "unknown"
}

export function inferUbiquitiDeviceType(
  model: string | null,
  family: UbiquitiFamily
): NetworkDeviceType {
  const text = `${model ?? ""} ${family}`.toLowerCase()
  if (/(airfiber|rocket|powerbeam|nanobeam)/.test(text)) return "radio"
  if (/(nanostation|litebeam|unifi|uap)/.test(text)) return "ap"
  if (family === "airfiber") return "radio"
  return "radio"
}

export function pickString(
  record: Record<string, unknown> | null | undefined,
  ...keys: string[]
): string | null {
  if (!record) return null
  for (const key of keys) {
    const value = record[key]
    if (typeof value === "string" && value.trim()) return value.trim()
    if (typeof value === "number" && Number.isFinite(value)) return String(value)
  }
  return null
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

export function parseLooseJson(body: string): unknown {
  const trimmed = body.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.search(/[\[{]/)
    if (start < 0) return null
    let depth = 0
    let inString = false
    let escape = false
    for (let index = start; index < trimmed.length; index += 1) {
      const char = trimmed[index]
      if (inString) {
        if (escape) {
          escape = false
          continue
        }
        if (char === "\\") {
          escape = true
          continue
        }
        if (char === '"') inString = false
        continue
      }
      if (char === '"') {
        inString = true
        continue
      }
      if (char === "{" || char === "[") depth += 1
      if (char === "}" || char === "]") {
        depth -= 1
        if (depth === 0) {
          try {
            return JSON.parse(trimmed.slice(start, index + 1))
          } catch {
            return null
          }
        }
      }
    }
    return null
  }
}
