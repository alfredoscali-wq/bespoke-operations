import { ConnectorError } from "../types"

export type VsolFailureKind = "auth" | "connectivity" | "protocol"

export class VsolConnectorError extends ConnectorError {
  readonly kind: VsolFailureKind

  constructor(message: string, kind: VsolFailureKind) {
    super(message)
    this.name = "VsolConnectorError"
    this.kind = kind
  }
}

export function isVsolAuthFailure(error: unknown): boolean {
  if (error instanceof VsolConnectorError) return error.kind === "auth"
  if (!(error instanceof Error)) return false
  return /community|authorization|authentication|unauthorized/i.test(error.message)
}

export function mapVsolTransportError(
  error: unknown,
  host: string,
  port: number
): VsolConnectorError {
  if (error instanceof VsolConnectorError) return error
  const raw = error instanceof Error ? error.message : ""
  const lower = raw.toLowerCase()
  if (/falta la community snmp|community snmp en el secreto/.test(lower)) {
    return new VsolConnectorError(
      "Falta la community SNMP en el secreto del destino.",
      "auth"
    )
  }
  if (/authorizationerror|wrong community|authentication/.test(lower)) {
    return new VsolConnectorError("Community SNMP rechazada", "auth")
  }
  if (
    /econnrefused|etimedout|timeout|enotfound|ehostunreach|network unreachable|snmp timeout/.test(
      lower
    )
  ) {
    return new VsolConnectorError(
      `No fue posible conectar con ${host}:${port}`,
      "connectivity"
    )
  }
  if (/ber|pdu|oid|snmp error-status/.test(lower)) {
    return new VsolConnectorError(
      raw || `Respuesta SNMP inválida desde ${host}:${port}`,
      "protocol"
    )
  }
  return new VsolConnectorError(
    raw || `No fue posible conectar con ${host}:${port}`,
    "connectivity"
  )
}
