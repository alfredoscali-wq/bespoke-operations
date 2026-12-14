import type { DiscoverySnapshot } from "@/lib/network/discovery/contract"
import type { MonitoringSnapshot } from "@/lib/network/monitoring/contract"
import { snmpValueAsString } from "../snmp/ber"
import { defaultSnmpClientFactory, type SnmpClientFactory } from "../snmp/client"
import { resolveSnmpCommunity } from "../snmp/community"
import { SNMP_SYS_DESCR } from "../snmp/oids"
import type { ConnectorAccess, NetworkConnector } from "../types"
import { collectZteFacts } from "./collect"
import {
  isZteAuthFailure,
  mapZteTransportError,
  ZteConnectorError,
} from "./errors"
import { mapZteFactsToSnapshot } from "./map-discovery"
import { mapZteFactsToMonitoring } from "./map-monitoring"

const DEFAULT_TIMEOUT_MS = 3_000

function emptyFacts(): Awaited<ReturnType<typeof collectZteFacts>> {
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

export function createZteConnector(
  input: {
    targetId: string
    siteId: string | null
  },
  deps: { snmpClientFactory?: SnmpClientFactory } = {}
): NetworkConnector {
  const factory = deps.snmpClientFactory ?? defaultSnmpClientFactory

  function assertSnmpAccess(access: ConnectorAccess) {
    if (access.protocol !== "snmp") {
      throw new ZteConnectorError(
        `El conector ZTE requiere protocol=snmp (recibió ${access.protocol}).`,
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
    vendor: "zte",
    async testConnection(access: ConnectorAccess): Promise<void> {
      try {
        const rows = await clientFor(access).get([SNMP_SYS_DESCR])
        const descr = snmpValueAsString(rows[0]?.value ?? { type: "null" })
        if (!descr) {
          throw new ZteConnectorError(
            `La OLT no devolvió sysDescr por SNMP en ${access.host}:${access.port}`,
            "protocol"
          )
        }
      } catch (error) {
        throw mapZteTransportError(error, access.host, access.port)
      }
    },
    async discover(access: ConnectorAccess): Promise<DiscoverySnapshot> {
      try {
        const facts = await collectZteFacts(clientFor(access))
        return mapZteFactsToSnapshot({
          host: access.host,
          targetId: input.targetId,
          siteId: input.siteId,
          facts,
        })
      } catch (error) {
        throw mapZteTransportError(error, access.host, access.port)
      }
    },
    async poll(
      access: ConnectorAccess,
      meta: { deviceId: string }
    ): Promise<MonitoringSnapshot> {
      try {
        const facts = await collectZteFacts(clientFor(access))
        return mapZteFactsToMonitoring({
          host: access.host,
          deviceId: meta.deviceId,
          targetId: input.targetId,
          facts,
          authenticated: true,
        })
      } catch (error) {
        const mapped =
          error instanceof ZteConnectorError
            ? error
            : mapZteTransportError(error, access.host, access.port)
        if (mapped.kind === "auth" || mapped.kind === "protocol" || isZteAuthFailure(mapped)) {
          return mapZteFactsToMonitoring({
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
