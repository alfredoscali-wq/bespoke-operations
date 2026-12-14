import type { DiscoverySnapshot } from "@/lib/network/discovery/contract"
import type { MonitoringSnapshot } from "@/lib/network/monitoring/contract"
import { snmpValueAsString } from "../snmp/ber"
import { createUdpSnmpV2cClient, type SnmpClientFactory } from "../snmp/client"
import { resolveSnmpCommunity } from "../snmp/community"
import { SNMP_SYS_DESCR } from "../snmp/oids"
import type { ConnectorAccess, NetworkConnector } from "../types"
import { collectVsolFacts } from "./collect"
import {
  isVsolAuthFailure,
  mapVsolTransportError,
  VsolConnectorError,
} from "./errors"
import { mapVsolFactsToSnapshot } from "./map-discovery"
import { mapVsolFactsToMonitoring } from "./map-monitoring"

const DEFAULT_TIMEOUT_MS = 3_000

/**
 * Same construction as the live SNMP client IT:
 * createUdpSnmpV2cClient({ host, port, community, timeoutMs, retries: 1 })
 * — no NETWORK_SNMP_SOURCE_ADDRESS injection (that path diverged from the
 * working probe and is opt-in only via an explicit factory override).
 */
const liveParitySnmpClientFactory: SnmpClientFactory = (input) =>
  createUdpSnmpV2cClient({
    host: input.host,
    port: input.port,
    community: input.community,
    timeoutMs: input.timeoutMs,
    retries: 1,
  })

function emptyFacts(): Awaited<ReturnType<typeof collectVsolFacts>> {
  return {
    hostname: null,
    model: null,
    firmwareVersion: null,
    serialNumber: null,
    sysObjectId: null,
    sysDescr: null,
    family: "unknown",
    profileId: "none",
    uptime: null,
    cpuLoad: null,
    memoryTotal: null,
    memoryAvailable: null,
    temperature: null,
    warnings: [],
  }
}

export function createVsolConnector(
  input: {
    targetId: string
    siteId: string | null
  },
  deps: { snmpClientFactory?: SnmpClientFactory } = {}
): NetworkConnector {
  const factory = deps.snmpClientFactory ?? liveParitySnmpClientFactory

  function assertSnmpAccess(access: ConnectorAccess) {
    if (access.protocol !== "snmp") {
      throw new VsolConnectorError(
        `El conector V-SOL requiere protocol=snmp (recibió ${access.protocol}).`,
        "protocol"
      )
    }
  }

  function clientFor(access: ConnectorAccess) {
    assertSnmpAccess(access)
    return factory({
      host: access.host,
      port: access.port,
      community: resolveSnmpCommunity(access),
      timeoutMs: access.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    })
  }

  return {
    vendor: "vsol",
    async testConnection(access: ConnectorAccess): Promise<void> {
      try {
        // Same probe as a working Net-SNMP call:
        // snmpget -v2c -c <community> -t 3 -r 1 <host> 1.3.6.1.2.1.1.1.0
        const rows = await clientFor(access).get([SNMP_SYS_DESCR])
        const descr = snmpValueAsString(rows[0]?.value ?? { type: "null" })
        if (!descr) {
          throw new VsolConnectorError(
            `La OLT no devolvió sysDescr por SNMP en ${access.host}:${access.port}`,
            "protocol"
          )
        }
      } catch (error) {
        const mapped = mapVsolTransportError(error, access.host, access.port)
        if (mapped.kind === "connectivity") {
          let communityChars = 0
          try {
            communityChars = resolveSnmpCommunity(access).length
          } catch {
            communityChars = 0
          }
          throw new VsolConnectorError(
            `${mapped.message} (snmp communityChars=${communityChars})`,
            "connectivity"
          )
        }
        throw mapped
      }
    },
    async discover(access: ConnectorAccess): Promise<DiscoverySnapshot> {
      try {
        const facts = await collectVsolFacts(clientFor(access))
        return mapVsolFactsToSnapshot({
          host: access.host,
          targetId: input.targetId,
          siteId: input.siteId,
          facts,
        })
      } catch (error) {
        throw mapVsolTransportError(error, access.host, access.port)
      }
    },
    async poll(
      access: ConnectorAccess,
      meta: { deviceId: string }
    ): Promise<MonitoringSnapshot> {
      try {
        const facts = await collectVsolFacts(clientFor(access))
        return mapVsolFactsToMonitoring({
          host: access.host,
          deviceId: meta.deviceId,
          targetId: input.targetId,
          facts,
          authenticated: true,
        })
      } catch (error) {
        const mapped =
          error instanceof VsolConnectorError
            ? error
            : mapVsolTransportError(error, access.host, access.port)
        if (mapped.kind === "auth" || mapped.kind === "protocol" || isVsolAuthFailure(mapped)) {
          return mapVsolFactsToMonitoring({
            host: access.host,
            deviceId: meta.deviceId,
            targetId: input.targetId,
            facts: emptyFacts(),
            authenticated: false,
          })
        }
        throw mapped
      }
    },
  }
}
