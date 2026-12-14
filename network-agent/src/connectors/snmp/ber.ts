/** Minimal BER helpers for SNMPv2c GetRequest / GetResponse. */

export function encodeLength(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length])
  if (length <= 0xff) return Buffer.from([0x81, length])
  if (length <= 0xffff) return Buffer.from([0x82, (length >> 8) & 0xff, length & 0xff])
  throw new Error("BER length demasiado grande.")
}

export function encodeInteger(value: number, tag = 0x02): Buffer {
  let bytes: number[] = []
  // Avoid `value | 0` so request-ids stay in full unsigned 32-bit range when needed.
  let remaining = Math.trunc(value)
  if (remaining === 0) {
    bytes = [0]
  } else if (remaining > 0) {
    while (remaining > 0) {
      bytes.unshift(remaining & 0xff)
      remaining = Math.floor(remaining / 256)
    }
    if (bytes[0]! & 0x80) bytes.unshift(0)
  } else {
    while (true) {
      bytes.unshift(remaining & 0xff)
      if (remaining >= -128 && remaining <= 127) break
      remaining >>= 8
    }
  }
  return Buffer.concat([Buffer.from([tag]), encodeLength(bytes.length), Buffer.from(bytes)])
}

export function encodeOctetString(value: string | Buffer, tag = 0x04): Buffer {
  // Community strings are OCTET STRING bytes; prefer latin1 when given a JS string.
  const body = typeof value === "string" ? Buffer.from(value, "latin1") : value
  return Buffer.concat([Buffer.from([tag]), encodeLength(body.length), body])
}

export function encodeOid(oid: string): Buffer {
  const parts = oid
    .replace(/^\./, "")
    .split(".")
    .map((part) => Number(part))
  if (parts.length < 2 || parts.some((part) => !Number.isInteger(part) || part < 0)) {
    throw new Error(`OID inválido: ${oid}`)
  }
  const first = 40 * parts[0]! + parts[1]!
  const bytes: number[] = [first]
  for (const part of parts.slice(2)) {
    if (part < 0x80) {
      bytes.push(part)
      continue
    }
    const stack: number[] = []
    let value = part
    stack.push(value & 0x7f)
    value >>= 7
    while (value > 0) {
      stack.push(0x80 | (value & 0x7f))
      value >>= 7
    }
    for (let i = stack.length - 1; i >= 0; i -= 1) bytes.push(stack[i]!)
  }
  return Buffer.concat([Buffer.from([0x06]), encodeLength(bytes.length), Buffer.from(bytes)])
}

export function encodeSequence(children: Buffer[], tag = 0x30): Buffer {
  const body = Buffer.concat(children)
  return Buffer.concat([Buffer.from([tag]), encodeLength(body.length), body])
}

export function encodeNull(): Buffer {
  return Buffer.from([0x05, 0x00])
}

export function encodeSnmpV2cGetRequest(input: {
  community: string | Buffer
  requestId: number
  oids: readonly string[]
}): Buffer {
  const bindings = input.oids.map((oid) =>
    encodeSequence([encodeOid(oid), encodeNull()])
  )
  const pdu = encodeSequence(
    [
      encodeInteger(input.requestId),
      encodeInteger(0),
      encodeInteger(0),
      encodeSequence(bindings),
    ],
    0xa0
  )
  return encodeSequence([
    encodeInteger(1), // SNMPv2c
    encodeOctetString(input.community),
    pdu,
  ])
}

export function encodeSnmpV2cGetResponse(input: {
  community: string | Buffer
  requestId: number
  bindings: Array<{ oid: string; value: string | Buffer }>
}): Buffer {
  const varbinds = input.bindings.map((binding) =>
    encodeSequence([encodeOid(binding.oid), encodeOctetString(binding.value)])
  )
  const pdu = encodeSequence(
    [
      encodeInteger(input.requestId),
      encodeInteger(0),
      encodeInteger(0),
      encodeSequence(varbinds),
    ],
    0xa2
  )
  return encodeSequence([
    encodeInteger(1),
    encodeOctetString(input.community),
    pdu,
  ])
}

type DecodeCursor = { offset: number }

function readLength(buffer: Buffer, cursor: DecodeCursor): number {
  const first = buffer[cursor.offset++]
  if (first == null) throw new Error("BER truncado.")
  if ((first & 0x80) === 0) return first
  const count = first & 0x7f
  let length = 0
  for (let i = 0; i < count; i += 1) {
    const byte = buffer[cursor.offset++]
    if (byte == null) throw new Error("BER truncado.")
    length = (length << 8) | byte
  }
  return length
}

function readTag(buffer: Buffer, cursor: DecodeCursor): number {
  const tag = buffer[cursor.offset++]
  if (tag == null) throw new Error("BER truncado.")
  return tag
}

function readInteger(buffer: Buffer, cursor: DecodeCursor): number {
  const tag = readTag(buffer, cursor)
  if (tag !== 0x02) throw new Error(`Se esperaba INTEGER, llegó 0x${tag.toString(16)}`)
  const length = readLength(buffer, cursor)
  if (length <= 0) return 0
  let value = 0
  for (let i = 0; i < length; i += 1) {
    const byte = buffer[cursor.offset++]
    if (byte == null) throw new Error("BER truncado.")
    if (i === 0) value = byte & 0x80 ? byte - 256 : byte
    else value = value * 256 + byte
  }
  return value
}

function readOctetString(buffer: Buffer, cursor: DecodeCursor): Buffer {
  const tag = readTag(buffer, cursor)
  if (tag !== 0x04) throw new Error(`Se esperaba OCTET STRING, llegó 0x${tag.toString(16)}`)
  const length = readLength(buffer, cursor)
  const value = buffer.subarray(cursor.offset, cursor.offset + length)
  cursor.offset += length
  return Buffer.from(value)
}

function readOid(buffer: Buffer, cursor: DecodeCursor): string {
  const tag = readTag(buffer, cursor)
  if (tag !== 0x06) throw new Error(`Se esperaba OID, llegó 0x${tag.toString(16)}`)
  const length = readLength(buffer, cursor)
  const end = cursor.offset + length
  if (length <= 0) return ""
  const first = buffer[cursor.offset++]
  if (first == null) throw new Error("BER truncado.")
  const parts = [Math.floor(first / 40), first % 40]
  while (cursor.offset < end) {
    let value = 0
    while (cursor.offset < end) {
      const byte = buffer[cursor.offset++]
      if (byte == null) throw new Error("BER truncado.")
      value = (value << 7) | (byte & 0x7f)
      if ((byte & 0x80) === 0) break
    }
    parts.push(value)
  }
  return parts.join(".")
}

function skipValue(buffer: Buffer, cursor: DecodeCursor): void {
  readTag(buffer, cursor)
  const length = readLength(buffer, cursor)
  cursor.offset += length
}

function readValue(
  buffer: Buffer,
  cursor: DecodeCursor
): import("./types").SnmpValue {
  const tag = buffer[cursor.offset]
  if (tag == null) throw new Error("BER truncado.")
  if (tag === 0x05) {
    cursor.offset += 1
    const length = readLength(buffer, cursor)
    cursor.offset += length
    return { type: "null" }
  }
  if (tag === 0x02) {
    return { type: "integer", value: readInteger(buffer, cursor) }
  }
  if (tag === 0x04) {
    const raw = readOctetString(buffer, cursor)
    return { type: "octetString", value: raw.toString("utf8") }
  }
  if (tag === 0x06) {
    return { type: "oid", value: readOid(buffer, cursor) }
  }
  if (tag === 0x40) {
    cursor.offset += 1
    const length = readLength(buffer, cursor)
    const raw = buffer.subarray(cursor.offset, cursor.offset + length)
    cursor.offset += length
    return { type: "ipAddress", value: Array.from(raw).join(".") }
  }
  if (tag === 0x41 || tag === 0x42 || tag === 0x43 || tag === 0x46) {
    cursor.offset += 1
    const length = readLength(buffer, cursor)
    let value = 0
    for (let i = 0; i < length; i += 1) {
      const byte = buffer[cursor.offset++]
      if (byte == null) throw new Error("BER truncado.")
      value = value * 256 + byte
    }
    if (tag === 0x41) return { type: "counter", value }
    if (tag === 0x42) return { type: "gauge", value }
    if (tag === 0x43) return { type: "timeticks", value }
    return { type: "counter", value }
  }
  if (tag === 0x80) {
    skipValue(buffer, cursor)
    return { type: "noSuchObject" }
  }
  if (tag === 0x81) {
    skipValue(buffer, cursor)
    return { type: "noSuchInstance" }
  }
  if (tag === 0x82) {
    skipValue(buffer, cursor)
    return { type: "endOfMibView" }
  }
  skipValue(buffer, cursor)
  return { type: "null" }
}

export function decodeSnmpV2cGetResponse(buffer: Buffer): {
  requestId: number
  errorStatus: number
  errorIndex: number
  bindings: Array<{ oid: string; value: import("./types").SnmpValue }>
} {
  const cursor: DecodeCursor = { offset: 0 }
  const seqTag = readTag(buffer, cursor)
  if (seqTag !== 0x30) throw new Error("Respuesta SNMP inválida.")
  readLength(buffer, cursor)
  readInteger(buffer, cursor)
  readOctetString(buffer, cursor)
  const pduTag = readTag(buffer, cursor)
  if (pduTag !== 0xa2 && pduTag !== 0xa0 && pduTag !== 0xa1) {
    throw new Error(`PDU SNMP no soportado: 0x${pduTag.toString(16)}`)
  }
  readLength(buffer, cursor)
  const requestId = readInteger(buffer, cursor)
  const errorStatus = readInteger(buffer, cursor)
  const errorIndex = readInteger(buffer, cursor)
  const varbindTag = readTag(buffer, cursor)
  if (varbindTag !== 0x30) throw new Error("Variable bindings inválidos.")
  const varbindLength = readLength(buffer, cursor)
  const end = cursor.offset + varbindLength
  const bindings: Array<{ oid: string; value: import("./types").SnmpValue }> = []
  while (cursor.offset < end) {
    const itemTag = readTag(buffer, cursor)
    if (itemTag !== 0x30) throw new Error("Variable binding inválido.")
    const itemLength = readLength(buffer, cursor)
    const itemEnd = cursor.offset + itemLength
    const oid = readOid(buffer, cursor)
    const value = readValue(buffer, cursor)
    cursor.offset = Math.max(cursor.offset, itemEnd)
    bindings.push({ oid, value })
  }
  return { requestId, errorStatus, errorIndex, bindings }
}

export function snmpValueAsString(value: import("./types").SnmpValue): string | null {
  if (value.type === "octetString" || value.type === "oid" || value.type === "ipAddress") {
    return value.value.trim() || null
  }
  if (
    value.type === "integer" ||
    value.type === "gauge" ||
    value.type === "counter" ||
    value.type === "timeticks"
  ) {
    return String(value.value)
  }
  return null
}

export function snmpValueAsNumber(value: import("./types").SnmpValue): number | null {
  if (
    value.type === "integer" ||
    value.type === "gauge" ||
    value.type === "counter" ||
    value.type === "timeticks"
  ) {
    return value.value
  }
  if (value.type === "octetString") {
    const match = value.value.match(/-?\d+(?:\.\d+)?/)
    if (!match) return null
    const parsed = Number(match[0])
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export function formatSnmpUptimeTicks(ticks: number | null): string | null {
  if (ticks == null || !Number.isFinite(ticks) || ticks < 0) return null
  const totalSeconds = Math.floor(ticks / 100)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (days > 0) return `${days}d ${hours}h ${minutes}m`
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}
