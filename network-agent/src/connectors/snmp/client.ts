import dgram from "node:dgram"

import { decodeSnmpV2cGetResponse, encodeSnmpV2cGetRequest } from "./ber"
import type { SnmpClient, SnmpClientFactory, SnmpGetResult } from "./types"

export type { SnmpClientFactory } from "./types"

/** Keep request-ids in signed 16-bit positive range for older OLTs (Net-SNMP idBitsSize=16). */
const REQUEST_ID_MAX = 0x7fff

let requestCounter = 1

function nextRequestId(): number {
  requestCounter = (requestCounter % REQUEST_ID_MAX) + 1
  return requestCounter
}

function communityBytes(community: string): Buffer {
  // SNMP community is an OCTET STRING (raw bytes), not a Unicode string.
  return Buffer.from(community, "latin1")
}

function bindUdpSocket(
  socket: dgram.Socket,
  address = "0.0.0.0"
): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      reject(error)
    }
    socket.once("error", onError)
    socket.bind({ port: 0, address, exclusive: true }, () => {
      socket.removeListener("error", onError)
      resolve()
    })
  })
}

async function sendAndWait(input: {
  host: string
  port: number
  payload: Buffer
  requestId: number
  timeoutMs: number
  sourceAddress?: string
}): Promise<Buffer> {
  const socket = dgram.createSocket("udp4")
  try {
    await bindUdpSocket(socket, input.sourceAddress ?? "0.0.0.0")

    return await new Promise<Buffer>((resolve, reject) => {
      let settled = false
      const timer = setTimeout(() => {
        finish(new Error(`SNMP timeout ${input.host}:${input.port}`))
      }, input.timeoutMs)

      function finish(error: Error | null, message?: Buffer) {
        if (settled) return
        settled = true
        clearTimeout(timer)
        socket.removeAllListeners("message")
        socket.removeAllListeners("error")
        if (error) reject(error)
        else resolve(message!)
      }

      // Unconnected UDP: accept replies even if a multi-homed OLT sources
      // the response from a different address than the request target.
      socket.on("message", (message) => {
        try {
          const decoded = decodeSnmpV2cGetResponse(message)
          if (decoded.requestId !== input.requestId) return
          finish(null, message)
        } catch {
          // Ignore non-SNMP noise on the ephemeral port; keep waiting.
        }
      })

      socket.on("error", (error) => {
        finish(error)
      })

      socket.send(input.payload, 0, input.payload.length, input.port, input.host, (error) => {
        if (error) finish(error)
      })
    })
  } finally {
    try {
      socket.close()
    } catch {
      // ignore
    }
  }
}

/**
 * UDP SNMPv2c client aligned with Net-SNMP defaults:
 * - one OID per GetRequest
 * - unconnected socket (multi-homed responders)
 * - 1 retry, matching `snmpget -r 1`
 * - request-id matched on GetResponse
 */
export function createUdpSnmpV2cClient(input: {
  host: string
  port: number
  community: string
  timeoutMs: number
  retries?: number
  sourceAddress?: string
}): SnmpClient {
  const retries = input.retries ?? 1
  const community = communityBytes(input.community)

  async function getOnce(oids: readonly string[]): Promise<SnmpGetResult[]> {
    if (oids.length === 0) return []
    const requestId = nextRequestId()
    const payload = encodeSnmpV2cGetRequest({
      community,
      requestId,
      oids,
    })

    let lastError: Error | null = null
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const response = await sendAndWait({
          host: input.host,
          port: input.port,
          payload,
          requestId,
          timeoutMs: input.timeoutMs,
          sourceAddress: input.sourceAddress,
        })
        const decoded = decodeSnmpV2cGetResponse(response)
        if (decoded.requestId !== requestId) {
          throw new Error("SNMP request-id mismatch.")
        }
        if (decoded.errorStatus !== 0) {
          throw new Error(
            `SNMP error-status=${decoded.errorStatus} index=${decoded.errorIndex}`
          )
        }
        return decoded.bindings.map((binding) => ({
          oid: binding.oid,
          value: binding.value,
        }))
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error))
        const retryable = /timeout|eai_again|enetunreach|ehostunreach/i.test(
          lastError.message
        )
        if (!retryable || attempt >= retries) break
      }
    }
    throw lastError ?? new Error(`SNMP timeout ${input.host}:${input.port}`)
  }

  return {
    async get(oids: readonly string[]): Promise<SnmpGetResult[]> {
      if (oids.length === 0) return []
      if (oids.length === 1) return getOnce(oids)

      const results: SnmpGetResult[] = []
      for (const oid of oids) {
        const rows = await getOnce([oid])
        if (rows[0]) results.push(rows[0])
        else results.push({ oid, value: { type: "noSuchObject" } })
      }
      return results
    },
  }
}

export const defaultSnmpClientFactory: SnmpClientFactory = (input) =>
  createUdpSnmpV2cClient({
    ...input,
    sourceAddress: process.env.NETWORK_SNMP_SOURCE_ADDRESS?.trim() || undefined,
  })

export function bindingsToMap(
  results: readonly SnmpGetResult[]
): Map<string, SnmpGetResult["value"]> {
  const map = new Map<string, SnmpGetResult["value"]>()
  for (const result of results) {
    map.set(result.oid.replace(/^\./, ""), result.value)
  }
  return map
}
