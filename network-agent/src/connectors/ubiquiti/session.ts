import { UbiquitiConnectorError } from "./errors"
import {
  cookieHeader,
  csrfTokenFromJar,
  mergeCookieJar,
  type UbiquitiHttpClient,
  type UbiquitiHttpResponse,
} from "./http"
import { asRecord, parseLooseJson, type UbiquitiFamily } from "./classify"

export type UbiquitiSession = {
  family: UbiquitiFamily | "unknown"
  loginPath: string
  reachable: boolean
  authenticated: boolean
}

type LoginAttempt = {
  path: string
  family: UbiquitiFamily
  contentType: string
  body: string
}

function loginAttempts(username: string, password: string): LoginAttempt[] {
  const form = new URLSearchParams({
    username,
    password,
  }).toString()
  const json = JSON.stringify({ username, password })
  return [
    {
      path: "/api/auth",
      family: "airmax-ac",
      contentType: "application/json",
      body: json,
    },
    {
      path: "/login.cgi",
      family: "airmax-m",
      contentType: "application/x-www-form-urlencoded",
      body: form,
    },
    {
      path: "/api/login",
      family: "airfiber",
      contentType: "application/json",
      body: json,
    },
    {
      path: "/login.cgi?uri=/",
      family: "airfiber",
      contentType: "application/x-www-form-urlencoded",
      body: form,
    },
  ]
}

function loginLooksRejected(response: UbiquitiHttpResponse): boolean {
  if (response.status === 401 || response.status === 403) return true
  const json = asRecord(parseLooseJson(response.body))
  const meta = asRecord(json?.meta)
  const rc = typeof meta?.rc === "string" ? meta.rc.toLowerCase() : ""
  if (rc === "error" || rc === "fail") return true
  const lower = response.body.toLowerCase()
  return /invalid credentials|incorrect password|login failed|authentication failed/.test(
    lower
  )
}

function loginLooksAccepted(response: UbiquitiHttpResponse, jar: Map<string, string>): boolean {
  if (response.status >= 400) return false
  if (jar.size > 0) return true
  const json = asRecord(parseLooseJson(response.body))
  if (!json) {
    return response.status === 200 || response.status === 302 || response.status === 303
  }
  const meta = asRecord(json.meta)
  const rc = typeof meta?.rc === "string" ? meta.rc.toLowerCase() : ""
  if (rc === "ok") return true
  if (json.status === 0 || json.status === "ok" || json.success === true) return true
  return response.status === 200 && Object.keys(json).length > 0 && !loginLooksRejected(response)
}

export async function authenticateUbiquiti(input: {
  client: UbiquitiHttpClient
  username: string
  password: string
}): Promise<{ session: UbiquitiSession; jar: Map<string, string> }> {
  const jar = new Map<string, string>()
  let sawReachable = false
  let sawAuthRejection = false

  for (const attempt of loginAttempts(input.username, input.password)) {
    const headers: Record<string, string> = {
      "Content-Type": attempt.contentType,
    }
    const cookie = cookieHeader(jar)
    if (cookie) headers.Cookie = cookie
    const csrf = csrfTokenFromJar(jar)
    if (csrf) headers["X-CSRF-TOKEN"] = csrf

    let response: UbiquitiHttpResponse
    try {
      response = await input.client({
        method: "POST",
        path: attempt.path,
        headers,
        body: attempt.body,
      })
    } catch (error) {
      if (error instanceof UbiquitiConnectorError && error.kind === "connectivity") {
        throw error
      }
      continue
    }
    sawReachable = true
    mergeCookieJar(jar, response.setCookie)
    if (loginLooksRejected(response)) {
      sawAuthRejection = true
      continue
    }
    if (loginLooksAccepted(response, jar)) {
      return {
        jar,
        session: {
          family: attempt.family,
          loginPath: attempt.path.replace(/\?.*$/, ""),
          reachable: true,
          authenticated: true,
        },
      }
    }
  }

  if (!sawReachable) {
    throw new UbiquitiConnectorError("No fue posible conectar con el equipo Ubiquiti.", "connectivity")
  }
  if (sawAuthRejection) {
    throw new UbiquitiConnectorError("Credenciales rechazadas", "auth")
  }
  throw new UbiquitiConnectorError(
    "No se reconoció el inicio de sesión airOS/airFiber.",
    "protocol"
  )
}

export async function ubiquitiGet(
  client: UbiquitiHttpClient,
  jar: Map<string, string>,
  path: string
): Promise<UbiquitiHttpResponse> {
  const headers: Record<string, string> = {}
  const cookie = cookieHeader(jar)
  if (cookie) headers.Cookie = cookie
  const csrf = csrfTokenFromJar(jar)
  if (csrf) headers["X-CSRF-TOKEN"] = csrf
  const response = await client({ method: "GET", path, headers })
  mergeCookieJar(jar, response.setCookie)
  return response
}
