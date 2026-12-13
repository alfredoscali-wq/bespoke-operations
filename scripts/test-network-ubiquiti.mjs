/**
 * Conector Ubiquiti airOS/airFiber: destinos HTTPS, snapshots y alarmas existentes.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import test from "node:test"

import { evaluateNetworkAlarmTransition } from "../lib/network/alarms/evaluate.ts"
import { NETWORK_ALARM_AUTO_RESOLVE_NOTE } from "../lib/network/alarms/contract.ts"
import {
  defaultNetworkTargetPort,
  validateNetworkDiscoveryTargetDraft,
} from "../lib/network/integrity.ts"
import { getNetworkManagementProfile } from "../lib/network/management/vendor.ts"
import { nextMonitoringOperationalState } from "../lib/network/monitoring/status.ts"
import { parseDiscoverySnapshot } from "../lib/network/discovery/parse-snapshot.ts"
import { parseMonitoringSnapshot } from "../lib/network/monitoring/parse-snapshot.ts"
import { createTopologyPlacement } from "../lib/network/topology/placements.ts"
import { classifyUbiquitiFamily, inferUbiquitiDeviceType } from "../network-agent/src/connectors/ubiquiti/classify.ts"
import { mapUbiquitiFactsToSnapshot } from "../network-agent/src/connectors/ubiquiti/map-discovery.ts"
import { mapUbiquitiFactsToMonitoring } from "../network-agent/src/connectors/ubiquiti/map-monitoring.ts"
import { createUbiquitiConnector } from "../network-agent/src/connectors/ubiquiti/index.ts"
import { getNetworkConnector } from "../network-agent/src/connectors/registry.ts"

const root = resolve(import.meta.dirname, "..")

function read(path) {
  return readFileSync(resolve(root, path), "utf8")
}

const AIRMAX_AC_STATUS = {
  host: {
    hostname: "NBE-Torre",
    fwversion: "WA.v8.7.11",
    devmodel: "NanoBeam 5AC",
    hwaddr: "24:5a:4c:00:11:22",
    serialno: "NBE5AC001",
    uptime: 3600,
    cpuload: 7,
  },
  ifaces: [
    {
      ifname: "eth0",
      hwaddr: "24:5a:4c:00:11:22",
      ipaddr: "10.20.0.8",
      status: "up",
    },
  ],
}

function mockClient(options = {}) {
  const password = options.password ?? "secret"
  const loginPath = options.loginPath ?? "/api/auth"
  const status = options.status ?? AIRMAX_AC_STATUS
  return async (request) => {
    if (request.method === "POST") {
      const body = request.body ?? ""
      const accepted =
        body.includes(password) || body.includes(`password=${password}`)
      if (!accepted) {
        return { status: 401, headers: {}, setCookie: [], body: "Invalid credentials" }
      }
      if (request.path.startsWith(loginPath) || request.path.startsWith("/login.cgi") || request.path.startsWith("/api/login") || request.path.startsWith("/api/auth")) {
        return {
          status: 200,
          headers: {},
          setCookie: ["AIROS_SESSIONID=abc"],
          body: JSON.stringify({ meta: { rc: "ok" } }),
        }
      }
    }
    if (request.path.includes("status") || request.path.includes("iflist") || request.path.includes("sta")) {
      return {
        status: 200,
        headers: {},
        setCookie: [],
        body: JSON.stringify(status),
      }
    }
    return { status: 404, headers: {}, setCookie: [], body: "" }
  }
}

const access = {
  host: "10.20.0.8",
  port: 443,
  protocol: "https",
  username: "ubnt",
  password: "secret",
}

test("registry registra el conector Ubiquiti sin tocar MikroTik", () => {
  const ubiquiti = getNetworkConnector({
    vendor: "ubiquiti",
    targetId: "t-ubnt",
    siteId: null,
  })
  const mikrotik = getNetworkConnector({
    vendor: "mikrotik",
    targetId: "t-mt",
    siteId: null,
  })
  assert.equal(ubiquiti.vendor, "ubiquiti")
  assert.equal(mikrotik.vendor, "mikrotik")
  assert.match(read("network-agent/src/connectors/registry.ts"), /createUbiquitiConnector/)
  assert.match(read("network-agent/src/connectors/registry.ts"), /createMikrotikConnector/)
  assert.doesNotMatch(
    read("network-agent/src/connectors/ubiquiti/index.ts"),
    /connectRouterOsApi|fetchRouterOsRest/
  )
})

test("validación de destino Ubiquiti HTTPS y rechazo de API RouterOS", () => {
  const ok = validateNetworkDiscoveryTargetDraft({
    agentId: "agent-1",
    name: "NBE torre",
    vendor: "ubiquiti",
    host: "10.20.0.8",
    protocol: "https",
    username: "ubnt",
    password: "secret",
  })
  assert.equal(ok.ok, true)
  if (ok.ok) {
    assert.equal(ok.draft.port, defaultNetworkTargetPort("https"))
    assert.equal(ok.draft.port, 443)
  }

  const customPort = validateNetworkDiscoveryTargetDraft({
    agentId: "agent-1",
    name: "NBE torre",
    vendor: "ubiquiti",
    host: "10.20.0.8",
    protocol: "https",
    port: 8443,
    username: "ubnt",
    password: "secret",
  })
  assert.equal(customPort.ok, true)
  if (customPort.ok) assert.equal(customPort.draft.port, 8443)

  const api = validateNetworkDiscoveryTargetDraft({
    agentId: "agent-1",
    name: "NBE torre",
    vendor: "ubiquiti",
    host: "10.20.0.8",
    protocol: "api",
    username: "ubnt",
    password: "secret",
  })
  assert.equal(api.ok, false)

  const zteHttps = validateNetworkDiscoveryTargetDraft({
    agentId: "agent-1",
    name: "OLT",
    vendor: "zte",
    host: "10.0.0.9",
    protocol: "https",
    username: "admin",
    password: "secret",
  })
  assert.equal(zteHttps.ok, false)

  const mikrotik = validateNetworkDiscoveryTargetDraft({
    agentId: "agent-1",
    name: "POP core",
    vendor: "mikrotik",
    host: "10.0.0.1",
    protocol: "api",
    username: "admin",
    password: "secret",
  })
  assert.equal(mikrotik.ok, true)
})

test("perfil de administración Ubiquiti HTTPS 443", () => {
  const profile = getNetworkManagementProfile("ubiquiti")
  assert.equal(profile.implemented, true)
  assert.equal(profile.accessOptions[0].protocol, "https")
  assert.equal(profile.accessOptions[0].port, 443)
})

test("clasifica airMAX M, airMAX AC y airFiber", () => {
  assert.equal(classifyUbiquitiFamily({ firmwareVersion: "XM.v6.3.2" }), "airmax-m")
  assert.equal(classifyUbiquitiFamily({ firmwareVersion: "WA.v8.7.11", model: "NanoBeam 5AC" }), "airmax-ac")
  assert.equal(classifyUbiquitiFamily({ model: "AirFiber 5XHD" }), "airfiber")
  assert.equal(inferUbiquitiDeviceType("NanoBeam 5AC", "airmax-ac"), "radio")
  assert.equal(inferUbiquitiDeviceType("NanoStation M5", "airmax-m"), "ap")
  assert.equal(inferUbiquitiDeviceType("AirFiber 24", "airfiber"), "radio")
})

test("identificación y DiscoverySnapshot", () => {
  const snapshot = mapUbiquitiFactsToSnapshot({
    host: "10.20.0.8",
    targetId: "target-1",
    siteId: null,
    family: "airmax-ac",
    loginPath: "/api/auth",
    facts: {
      hostname: "NBE-Torre",
      model: "NanoBeam 5AC",
      firmwareVersion: "WA.v8.7.11",
      serialNumber: "NBE5AC001",
      macAddress: "24:5a:4c:00:11:22",
      uptime: "3600",
      cpuLoad: 7,
      memoryTotal: null,
      memoryAvailable: null,
      interfaces: [
        {
          name: "eth0",
          macAddress: "24:5a:4c:00:11:22",
          status: "up",
          speedMbps: null,
          ipAddress: "10.20.0.8",
          rxBytes: 10,
          txBytes: 20,
        },
      ],
      stations: [{ macAddress: "aa:bb:cc:dd:ee:ff", hostname: "CPE-1", lastIp: "10.20.0.80", remoteName: "CPE-1" }],
      warnings: [],
    },
  })
  assert.equal(snapshot.vendor, "ubiquiti")
  assert.equal(snapshot.devices[0].manufacturer, "Ubiquiti")
  assert.equal(snapshot.devices[0].model, "NanoBeam 5AC")
  assert.equal(snapshot.devices[0].managementIp, "10.20.0.8")
  assert.equal(snapshot.devices[0].macAddress, "24:5a:4c:00:11:22")
  assert.equal(snapshot.devices[0].deviceType, "radio")
  const parsed = parseDiscoverySnapshot(snapshot)
  assert.equal(parsed.ok, true)
})

test("MonitoringSnapshot y métrica opcional ausente no implica OFFLINE", () => {
  const snapshot = mapUbiquitiFactsToMonitoring({
    host: "10.20.0.8",
    deviceId: "dev-1",
    targetId: "target-1",
    authenticated: true,
    facts: {
      hostname: "NBE-Torre",
      model: "NanoBeam 5AC",
      firmwareVersion: "WA.v8.7.11",
      serialNumber: null,
      macAddress: "24:5a:4c:00:11:22",
      uptime: "3600",
      cpuLoad: null,
      memoryTotal: null,
      memoryAvailable: null,
      interfaces: [],
      stations: [],
      warnings: [],
    },
  })
  assert.equal(snapshot.vendor, "ubiquiti")
  assert.equal(snapshot.cpuLoad, null)
  const parsed = parseMonitoringSnapshot(snapshot)
  assert.equal(parsed.ok, true)
  const next = nextMonitoringOperationalState({
    previousStatus: "online",
    consecutiveFailures: 0,
    success: true,
  })
  assert.equal(next.status, "online")
})

test("credenciales inválidas vs caída de conectividad", async () => {
  const connector = createUbiquitiConnector(
    { targetId: "t1", siteId: null },
    { httpClient: mockClient() }
  )
  await connector.testConnection(access)

  await assert.rejects(
    () =>
      connector.testConnection({ ...access, password: "bad" }),
    /Credenciales rechazadas/
  )

  const pollAuth = await connector.poll({ ...access, password: "bad" }, { deviceId: "dev-1" })
  assert.equal(pollAuth.vendor, "ubiquiti")
  assert.match(pollAuth.warnings.join(" "), /credenciales/)

  const down = createUbiquitiConnector(
    { targetId: "t1", siteId: null },
    {
      httpClient: async () => {
        throw new Error("ECONNREFUSED")
      },
    }
  )
  await assert.rejects(() => down.testConnection(access), /conectar/)
  await assert.rejects(() => down.poll(access, { deviceId: "dev-1" }), /conectar/)
})

test("auth fallida en poll no cuenta como OFFLINE para alarmas", async () => {
  const connector = createUbiquitiConnector(
    { targetId: "t1", siteId: null },
    { httpClient: mockClient() }
  )
  const snapshot = await connector.poll({ ...access, password: "bad" }, { deviceId: "dev-1" })
  const next = nextMonitoringOperationalState({
    previousStatus: "online",
    consecutiveFailures: 2,
    success: true,
  })
  assert.equal(next.status, "online")
  assert.equal(next.consecutiveFailures, 0)
  const actions = evaluateNetworkAlarmTransition({
    companyId: "co",
    deviceId: "dev-1",
    previousStatus: "online",
    nextStatus: "online",
    now: "2026-01-05T10:00:00.000Z",
    role: "ap",
    identity: snapshot.hostname,
    activeAlarm: null,
    offlineAncestorRootAlarm: null,
    dependentsOfThisRoot: [],
    descendantActiveRootAlarms: [],
    statusByDeviceId: new Map(),
    ancestorIdsByDeviceId: new Map(),
  })
  assert.deepEqual(actions, [])
})

test("recuperación ONLINE reutiliza el evaluador existente", () => {
  const actions = evaluateNetworkAlarmTransition({
    companyId: "co",
    deviceId: "dev-1",
    previousStatus: "offline",
    nextStatus: "online",
    now: "2026-01-05T10:00:00.000Z",
    role: "ap",
    identity: "NBE-Torre",
    activeAlarm: {
      id: "alarm-1",
      companyId: "co",
      deviceId: "dev-1",
      severity: "warning",
      status: "open",
      title: "AP offline",
      message: "x",
      rootAlarmId: null,
      isRoot: true,
      createdAt: "2026-01-05T09:00:00.000Z",
      seenAt: null,
      acknowledgedAt: null,
      acknowledgedBy: null,
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    },
    offlineAncestorRootAlarm: null,
    dependentsOfThisRoot: [],
    descendantActiveRootAlarms: [],
    statusByDeviceId: new Map(),
    ancestorIdsByDeviceId: new Map(),
  })
  assert.equal(actions[0]?.type, "resolve")
  assert.equal(actions[0]?.resolutionNote, NETWORK_ALARM_AUTO_RESOLVE_NOTE)
})

test("discovery real del conector con respuestas simuladas", async () => {
  const connector = createUbiquitiConnector(
    { targetId: "t1", siteId: "site-1" },
    { httpClient: mockClient() }
  )
  const snapshot = await connector.discover(access)
  assert.equal(snapshot.vendor, "ubiquiti")
  assert.equal(snapshot.devices[0].hostname, "NBE-Torre")
  assert.equal(snapshot.devices[0].manufacturer, "Ubiquiti")
})

test("persistencia de topología reutiliza placements", () => {
  const placement = createTopologyPlacement(
    {
      companyId: "co",
      deviceId: "nbe-1",
      parentDeviceId: "core-1",
      sortOrder: 1,
    },
    {
      placements: [
        {
          id: "p-core",
          companyId: "co",
          deviceId: "core-1",
          parentDeviceId: null,
          parentInterfaceId: null,
          childInterfaceId: null,
          sortOrder: 0,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
          deletedAt: null,
        },
      ],
      devices: [
        { id: "core-1", companyId: "co" },
        { id: "nbe-1", companyId: "co" },
      ],
    }
  )
  assert.equal(placement.parentDeviceId, "core-1")
  assert.equal(placement.deviceId, "nbe-1")
})

test("migración HTTPS y UI admiten fabricante Ubiquiti", () => {
  const migration = read(
    "supabase/migrations/20270125120000_network_discovery_targets_https.sql"
  )
  assert.match(migration, /https/)
  const screen = read("components/network/network-discovery-screen.tsx")
  const panel = read("components/network/network-discovery-targets-panel.tsx")
  assert.match(screen, /Ubiquiti/)
  assert.match(panel, /Ubiquiti/)
  assert.match(screen, /vendor === "ubiquiti"/)
})
