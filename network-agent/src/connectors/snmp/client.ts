import dgram from "node:dgram"

import { decodeSnmpV2cGetResponse, encodeSnmpV2cGetRequest } from "./ber"
import type { SnmpClient, SnmpClientFactory, SnmpGetResult } from "./types"

export type { SnmpClientFactory } from "./types"

let requestCounter = 1

function nextRequestId(): number {
  requestCounter = (requestCounter % 2_000_000_000) + 1
  return requestCounter
}

function bindUdpSocket(socket: dgram.Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once("error", reject)
    socket.bind(0, () => {
      socket.removeListener("error", reject)
      resolve()
    })
  })
}

/**
 * UDP SNMPv2c client. Issues one OID per GetRequest.
 * Several OLTs (incl. V-SOL) silently drop multi-varbind GETs → timeout,
 * while a single-OID snmpget on the same host/community succeeds.
 */
export function createUdpSnmpV2cClient(input: {
  host: string
  port: number
  community: string
  timeoutMs: number
}): SnmpClient {
  async function getOnce(oids: readonly string[]): Promise<SnmpGetResult[]> {
    if (oids.length === 0) return []
    const requestId = nextRequestId()
    const payload = encodeSnmpV2cGetRequest({
      community: input.community,
      requestId,
      oids,
    })
    const socket = dgram.createSocket("udp4")
    try {
      await bindUdpSocket(socket)
      const response = await new Promise<Buffer>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`SNMP timeout ${input.host}:${input.port}`))
        }, input.timeoutMs)

        socket.once("error", (error) => {
          clearTimeout(timer)
          reject(error)
        })
        socket.once("message", (message) => {
          clearTimeout(timer)
          resolve(message)
        })
        socket.send(payload, input.port, input.host, (error) => {
          if (error) {
            clearTimeout(timer)
            reject(error)
          }
        })
      })
      const decoded = decodeSnmpV2cGetResponse(response)
      if (decoded.errorStatus !== 0) {
        throw new Error(
          `SNMP error-status=${decoded.errorStatus} index=${decoded.errorIndex}`
        )
      }
      return decoded.bindings.map((binding) => ({
        oid: binding.oid,
        value: binding.value,
      }))
    } finally {
      socket.close()
    }
  }

  return {
    async get(oids: readonly string[]): Promise<SnmpGetResult[]> {
      if (oids.length === 0) return []
      if (oids.length === 1) return getOnce(oids)

      const results: SnmpGetResult[] = []
      for (const oid of oids) {
        const rows = await getOnce([oid])
        if (rows[0]) {
          results.push(rows[0])
        } else {
          results.push({ oid, value: { type: "noSuchObject" } })
        }
      }
      return results
    },
  }
}

export const defaultSnmpClientFactory: SnmpClientFactory = createUdpSnmpV2cClient

export function bindingsToMap(
  results: readonly SnmpGetResult[]
): Map<string, SnmpGetResult["value"]> {
  const map = new Map<string, SnmpGetResult["value"]>()
  for (const result of results) {
    map.set(result.oid.replace(/^\./, ""), result.value)
  }
  return map
}
