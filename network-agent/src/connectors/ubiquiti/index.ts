import type { DiscoverySnapshot } from "@/lib/network/discovery/contract"
import type { MonitoringSnapshot } from "@/lib/network/monitoring/contract"
import type { ConnectorAccess, NetworkConnector } from "../types"
import { collectUbiquitiFacts } from "./collect"
import {
  isUbiquitiAuthFailure,
  mapUbiquitiTransportError,
  UbiquitiConnectorError,
} from "./errors"
import { createNativeUbiquitiHttpClient, type UbiquitiHttpClient } from "./http"
import { mapUbiquitiFactsToSnapshot } from "./map-discovery"
import { mapUbiquitiFactsToMonitoring } from "./map-monitoring"
import { authenticateUbiquiti } from "./session"

const DEFAULT_TIMEOUT_MS = 12_000

function clientFor(access: ConnectorAccess, override?: UbiquitiHttpClient): UbiquitiHttpClient {
  return (
    override ??
    createNativeUbiquitiHttpClient({
      host: access.host,
      port: access.port,
      timeoutMs: access.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    })
  )
}

export function createUbiquitiConnector(
  input: {
    targetId: string
    siteId: string | null
  },
  deps: { httpClient?: UbiquitiHttpClient } = {}
): NetworkConnector {
  return {
    vendor: "ubiquiti",
    async testConnection(access: ConnectorAccess): Promise<void> {
      try {
        await authenticateUbiquiti({
          client: clientFor(access, deps.httpClient),
          username: access.username,
          password: access.password,
        })
      } catch (error) {
        throw mapUbiquitiTransportError(error, access.host, access.port)
      }
    },
    async discover(access: ConnectorAccess): Promise<DiscoverySnapshot> {
      try {
        const client = clientFor(access, deps.httpClient)
        const { session, jar } = await authenticateUbiquiti({
          client,
          username: access.username,
          password: access.password,
        })
        const facts = await collectUbiquitiFacts({ client, jar })
        return mapUbiquitiFactsToSnapshot({
          host: access.host,
          targetId: input.targetId,
          siteId: input.siteId,
          family: session.family,
          loginPath: session.loginPath,
          facts,
        })
      } catch (error) {
        throw mapUbiquitiTransportError(error, access.host, access.port)
      }
    },
    async poll(
      access: ConnectorAccess,
      meta: { deviceId: string }
    ): Promise<MonitoringSnapshot> {
      const client = clientFor(access, deps.httpClient)
      try {
        const { session, jar } = await authenticateUbiquiti({
          client,
          username: access.username,
          password: access.password,
        })
        const facts = await collectUbiquitiFacts({ client, jar })
        return mapUbiquitiFactsToMonitoring({
          host: access.host,
          deviceId: meta.deviceId,
          targetId: input.targetId,
          facts,
          authenticated: session.authenticated,
        })
      } catch (error) {
        const reachableWithoutSession =
          isUbiquitiAuthFailure(error) ||
          (error instanceof UbiquitiConnectorError && error.kind === "protocol")
        if (reachableWithoutSession) {
          return mapUbiquitiFactsToMonitoring({
            host: access.host,
            deviceId: meta.deviceId,
            targetId: input.targetId,
            facts: {
              hostname: null,
              model: null,
              firmwareVersion: null,
              serialNumber: null,
              macAddress: null,
              uptime: null,
              cpuLoad: null,
              memoryTotal: null,
              memoryAvailable: null,
              interfaces: [],
              stations: [],
              warnings: [],
            },
            authenticated: false,
          })
        }
        if (error instanceof UbiquitiConnectorError) throw error
        throw mapUbiquitiTransportError(error, access.host, access.port)
      }
    },
  }
}
