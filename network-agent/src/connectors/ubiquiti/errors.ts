import { ConnectorError } from "../types"

export type UbiquitiFailureKind = "auth" | "connectivity" | "protocol"

export class UbiquitiConnectorError extends ConnectorError {
  readonly kind: UbiquitiFailureKind

  constructor(message: string, kind: UbiquitiFailureKind) {
    super(message)
    this.name = "UbiquitiConnectorError"
    this.kind = kind
  }
}

export function isUbiquitiAuthFailure(error: unknown): boolean {
  if (error instanceof UbiquitiConnectorError) return error.kind === "auth"
  if (!(error instanceof Error)) return false
  return /credenciales rechazadas|unauthorized|authentication/i.test(error.message)
}

export function mapUbiquitiTransportError(
  error: unknown,
  host: string,
  port: number
): UbiquitiConnectorError {
  if (error instanceof UbiquitiConnectorError) return error
  const raw = error instanceof Error ? error.message : ""
  const lower = raw.toLowerCase()
  if (
    /invalid user|cannot log in|login failure|incorrect password|unauthorized|401/.test(
      lower
    )
  ) {
    return new UbiquitiConnectorError("Credenciales rechazadas", "auth")
  }
  if (
    /econnrefused|etimedout|timeout|enotfound|ehostunreach|socket closed|network unreachable|cert|ssl/.test(
      lower
    )
  ) {
    return new UbiquitiConnectorError(
      `No fue posible conectar con ${host}:${port}`,
      "connectivity"
    )
  }
  return new UbiquitiConnectorError(
    raw || `No fue posible conectar con ${host}:${port}`,
    "connectivity"
  )
}
