export type SnmpValue =
  | { type: "null" }
  | { type: "integer"; value: number }
  | { type: "gauge"; value: number }
  | { type: "counter"; value: number }
  | { type: "timeticks"; value: number }
  | { type: "octetString"; value: string }
  | { type: "oid"; value: string }
  | { type: "ipAddress"; value: string }
  | { type: "opaque"; value: Buffer }
  | { type: "noSuchObject" }
  | { type: "noSuchInstance" }
  | { type: "endOfMibView" }

export type SnmpGetResult = {
  oid: string
  value: SnmpValue
}

export type SnmpClient = {
  get(oids: readonly string[]): Promise<SnmpGetResult[]>
}

export type SnmpClientFactory = (input: {
  host: string
  port: number
  community: string
  timeoutMs: number
}) => SnmpClient
