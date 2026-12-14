import { ConnectorError } from "../types"

export type ZteFailureKind = "auth" | "connectivity" | "protocol"

export class ZteConnectorError extends ConnectorError {
  readonly kind: ZteFailureKind

  constructor(message: string, kind: ZteFailureKind) {
    super(message)
    this.name = "ZteConnectorError"
    this.kind = kind
  }
}

export function isZteAuthFailure(error: unknown): boolean {
  if (error instanceof ZteConnectorError) return error.kind === "auth"
  if (!(error instanceof Error)) return false
  return /community|authorization|authentication|unauthorized/i.test(error.message)
}

export function mapZteTransportError(
  error: unknown,
  host: string,
  port: number
): ZteConnectorError {
  if (error instanceof ZteConnectorError) return error
  const raw = error instanceof Error ? error.message : ""
  const lower = raw.toLowerCase()
  if (/falta la community snmp|community snmp en el secreto/.test(lower)) {
    return new ZteConnectorError(
      "Falta la community SNMP en el secreto del destino.",
      "auth"
    )
  }
  if (/authorizationerror|wrong community|authentication/.test(lower)) {
    return new ZteConnectorError("Community SNMP rechazada", "auth")
  }
  if (
    /econnrefused|etimedout|timeout|enotfound|ehostunreach|network unreachable|snmp timeout/.test(
      lower
    )
  ) {
    return new ZteConnectorError(
      `No fue posible conectar con ${host}:${port}`,
      "connectivity"
    )
  }
  if (/ber|pdu|oid|snmp error-status/.test(lower)) {
    return new ZteConnectorError(
      raw || `Respuesta SNMP inválida desde ${host}:${port}`,
      "protocol"
    )
  }
  return new ZteConnectorError(
    raw || `No fue posible conectar con ${host}:${port}`,
    "connectivity"
  )
}
