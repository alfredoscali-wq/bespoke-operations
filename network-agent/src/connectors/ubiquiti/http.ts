import https from "node:https"
import http from "node:http"

import { UbiquitiConnectorError } from "./errors"

export type UbiquitiHttpRequest = {
  method: "GET" | "POST"
  path: string
  headers?: Record<string, string>
  body?: string
}

export type UbiquitiHttpResponse = {
  status: number
  headers: Record<string, string>
  setCookie: string[]
  body: string
}

export type UbiquitiHttpClient = (
  request: UbiquitiHttpRequest
) => Promise<UbiquitiHttpResponse>

function headerValue(
  headers: http.IncomingHttpHeaders,
  name: string
): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()]
  if (Array.isArray(value)) return value.join(", ")
  return typeof value === "string" ? value : undefined
}

function collectSetCookie(headers: http.IncomingHttpHeaders): string[] {
  const raw = headers["set-cookie"]
  if (!raw) return []
  return Array.isArray(raw) ? raw : [raw]
}

export function createNativeUbiquitiHttpClient(input: {
  host: string
  port: number
  timeoutMs: number
}): UbiquitiHttpClient {
  const useTls = input.port !== 80
  return function request(req: UbiquitiHttpRequest): Promise<UbiquitiHttpResponse> {
    return new Promise((resolve, reject) => {
      const headers: Record<string, string> = {
        Accept: "application/json, text/plain, */*",
        "User-Agent": "Bespoke-Network-Agent",
        Connection: "close",
        ...req.headers,
      }
      if (req.body != null) {
        headers["Content-Length"] = String(Buffer.byteLength(req.body))
      }

      const handleResponse = (res: http.IncomingMessage) => {
        const chunks: Buffer[] = []
        res.on("data", (chunk: Buffer) => chunks.push(chunk))
        res.on("end", () => {
          const headerMap: Record<string, string> = {}
          for (const [key, value] of Object.entries(res.headers)) {
            if (value == null) continue
            headerMap[key.toLowerCase()] = Array.isArray(value)
              ? value.join(", ")
              : String(value)
          }
          resolve({
            status: res.statusCode ?? 500,
            headers: headerMap,
            setCookie: collectSetCookie(res.headers),
            body: Buffer.concat(chunks).toString("utf8"),
          })
        })
      }

      const options = {
        host: input.host,
        port: input.port,
        path: req.path,
        method: req.method,
        headers,
        timeout: input.timeoutMs,
        rejectUnauthorized: false as const,
      }

      const clientReq = useTls
        ? https.request(options, handleResponse)
        : http.request(options, handleResponse)

      clientReq.on("timeout", () => {
        clientReq.destroy()
        reject(
          new UbiquitiConnectorError(
            `No fue posible conectar con ${input.host}:${input.port}`,
            "connectivity"
          )
        )
      })
      clientReq.on("error", (error) => {
        reject(
          new UbiquitiConnectorError(
            error.message || `No fue posible conectar con ${input.host}:${input.port}`,
            "connectivity"
          )
        )
      })
      if (req.body) clientReq.write(req.body)
      clientReq.end()
      void headerValue
    })
  }
}

export function mergeCookieJar(
  jar: Map<string, string>,
  setCookie: readonly string[]
): void {
  for (const line of setCookie) {
    const pair = line.split(";")[0]
    const eq = pair.indexOf("=")
    if (eq <= 0) continue
    const name = pair.slice(0, eq).trim()
    const value = pair.slice(eq + 1).trim()
    if (!name) continue
    jar.set(name, value)
  }
}

export function cookieHeader(jar: Map<string, string>): string | null {
  if (jar.size === 0) return null
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ")
}

export function csrfTokenFromJar(jar: Map<string, string>): string | null {
  return (
    jar.get("X-CSRF-TOKEN") ??
    jar.get("csrf_token") ??
    jar.get("TOKEN") ??
    jar.get("csrf") ??
    null
  )
}
