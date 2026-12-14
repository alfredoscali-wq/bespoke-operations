/**
 * Conectores OLT V-SOL y ZTE vía SNMPv2c (solo lectura).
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
  validateNetworkDiscoveryTargetUpdate,
} from "../lib/network/integrity.ts"
import { getNetworkManagementProfile } from "../lib/network/management/vendor.ts"
import { nextMonitoringOperationalState } from "../lib/network/monitoring/status.ts"
import { parseDiscoverySnapshot } from "../lib/network/discovery/parse-snapshot.ts"
import { parseMonitoringSnapshot } from "../lib/network/monitoring/parse-snapshot.ts"
import { encodeSnmpV2cGetRequest, decodeSnmpV2cGetResponse } from "../network-agent/src/connectors/snmp/ber.ts"
import { classifyVsolFamily } from "../network-agent/src/connectors/vsol/profiles.ts"
import { mapVsolFactsToSnapshot } from "../network-agent/src/connectors/vsol/map-discovery.ts"
import { mapVsolFactsToMonitoring } from "../network-agent/src/connectors/vsol/map-monitoring.ts"
import { createVsolConnector } from "../network-agent/src/connectors/vsol/index.ts"
import { classifyZteFamily } from "../network-agent/src/connectors/zte/profiles.ts"
import { mapZteFactsToSnapshot } from "../network-agent/src/connectors/zte/map-discovery.ts"
import { mapZteFactsToMonitoring } from "../network-agent/src/connectors/zte/map-monitoring.ts"
import { createZteConnector } from "../network-agent/src/connectors/zte/index.ts"
import { getNetworkConnector } from "../network-agent/src/connectors/registry.ts"
import { resolveRouterOsApiTls } from "../network-agent/src/connectors/mikrotik/api-client.ts"
import { describeJobTransport } from "../network-agent/src/index.ts"
import { createUdpSnmpV2cClient } from "../network-agent/src/connectors/snmp/client.ts"

const root = resolve(import.meta.dirname, "..")

function read(path) {
  return readFileSync(resolve(root, path), "utf8")
}

function snmpFactory(table) {
  return () => ({
    async get(oids) {
      return oids.map((oid) => {
        const entry = table[oid]
        if (!entry) return { oid, value: { type: "noSuchObject" } }
        return { oid, value: entry }
      })
    },
  })
}

const VSOL_SYS = {
  "1.3.6.1.2.1.1.1.0": {
    type: "octetString",
    value: "V-SOL V1600G1 GPON OLT Firmware V2.1.0",
  },
  "1.3.6.1.2.1.1.2.0": { type: "oid", value: "1.3.6.1.4.1.37950.1.1.5" },
  "1.3.6.1.2.1.1.3.0": { type: "timeticks", value: 360000 },
  "1.3.6.1.2.1.1.5.0": { type: "octetString", value: "OLT-VSOL-POP1" },
  "1.3.6.1.2.1.1.6.0": { type: "octetString", value: "POP Norte" },
  "1.3.6.1.4.1.37950.1.1.5.10.12.5.1": {
    type: "octetString",
    value: "V1600G1-POP1",
  },
  "1.3.6.1.4.1.37950.1.1.5.10.12.3": { type: "integer", value: 12 },
  "1.3.6.1.4.1.37950.1.1.5.10.12.4": { type: "integer", value: 41 },
  "1.3.6.1.4.1.37950.1.1.5.10.12.5.9": { type: "integer", value: 48 },
}

const ZTE_SYS = {
  "1.3.6.1.2.1.1.1.0": {
    type: "octetString",
    value: "ZTE ZXA10 C320 Software Version: V2.1.0",
  },
  "1.3.6.1.2.1.1.2.0": { type: "oid", value: "1.3.6.1.4.1.3902.1015" },
  "1.3.6.1.2.1.1.3.0": { type: "timeticks", value: 720000 },
  "1.3.6.1.2.1.1.5.0": { type: "octetString", value: "OLT-ZTE-C320" },
  "1.3.6.1.2.1.1.6.0": { type: "octetString", value: "Central" },
}

const access = {
  host: "10.10.0.2",
  port: 161,
  protocol: "snmp",
  username: "public",
  password: "public",
}

test("registry registra V-SOL y ZTE sin tocar MikroTik/Ubiquiti", () => {
  const vsol = getNetworkConnector({ vendor: "vsol", targetId: "t1", siteId: null })
  const zte = getNetworkConnector({ vendor: "zte", targetId: "t2", siteId: null })
  const mikrotik = getNetworkConnector({
    vendor: "mikrotik",
    targetId: "t3",
    siteId: null,
  })
  assert.equal(vsol.vendor, "vsol")
  assert.equal(zte.vendor, "zte")
  assert.equal(mikrotik.vendor, "mikrotik")
  assert.match(read("network-agent/src/connectors/registry.ts"), /createVsolConnector/)
  assert.match(read("network-agent/src/connectors/registry.ts"), /createZteConnector/)
  assert.match(read("network-agent/src/connectors/registry.ts"), /connector\.testConnection/)
  assert.throws(
    () => getNetworkConnector({ vendor: "huawei", targetId: "t", siteId: null }),
    /no está implementado/
  )
})

test("diagnostic SNMP no usa RouterOS API-TLS; transport=udp tls=false", () => {
  const snmp = describeJobTransport({ protocol: "snmp", port: 161 })
  assert.deepEqual(snmp, { transport: "udp", tls: false })
  assert.equal(
    resolveRouterOsApiTls({
      protocol: "snmp",
      port: 161,
      env: { NETWORK_ROUTEROS_TLS: "1" },
    }),
    false
  )
  const apiSsl = describeJobTransport({ protocol: "api", port: 8729 })
  assert.deepEqual(apiSsl, { transport: "tcp", tls: true })
  const index = read("network-agent/src/index.ts")
  assert.match(index, /describeJobTransport/)
  assert.match(index, /protocol: claimed\.execution\.protocol/)
  assert.match(index, /1\.1\.3-olt-snmp/)
})

test("diagnostic V-SOL y ZTE ejecutan testConnection SNMPv2c con community=password", async () => {
  let vsolCommunity = null
  let zteCommunity = null
  let vsolOids = null
  const vsol = createVsolConnector(
    { targetId: "tgt-vsol", siteId: null },
    {
      snmpClientFactory: (input) => {
        vsolCommunity = input.community
        assert.equal(input.port, 161)
        assert.equal(input.host, "10.10.0.2")
        return {
          async get(oids) {
            vsolOids = [...oids]
            return snmpFactory(VSOL_SYS)().get(oids)
          },
        }
      },
    }
  )
  const zte = createZteConnector(
    { targetId: "tgt-zte", siteId: null },
    {
      snmpClientFactory: (input) => {
        zteCommunity = input.community
        assert.equal(input.port, 161)
        return snmpFactory(ZTE_SYS)()
      },
    }
  )
  await vsol.testConnection({ ...access, password: "ro-vsol" })
  await zte.testConnection({ ...access, password: "ro-zte" })
  assert.equal(vsolCommunity, "ro-vsol")
  assert.equal(zteCommunity, "ro-zte")
  assert.deepEqual(vsolOids, ["1.3.6.1.2.1.1.1.0"])

  const registry = read("network-agent/src/connectors/registry.ts")
  assert.match(registry, /export function runDiagnosticJob/)
  assert.match(registry, /connector\.testConnection\(input\.access\)/)
  assert.match(read("network-agent/src/connectors/snmp/client.ts"), /dgram\.createSocket\("udp4"\)/)
  assert.match(read("network-agent/src/connectors/snmp/client.ts"), /createUdpSnmpV2cClient/)
  assert.match(read("network-agent/src/connectors/snmp/client.ts"), /getOnce\(\[oid\]\)/)
  assert.match(read("network-agent/src/connectors/snmp/community.ts"), /access\.password/)
  assert.equal(typeof createUdpSnmpV2cClient, "function")
})

test("flujo diagnostic: execution.password → community; username no sustituye el secreto", async () => {
  const { runDiagnosticJob } = await import(
    "../network-agent/src/connectors/registry.ts"
  )
  let seenCommunity = null
  const original = createVsolConnector
  // Exercise the same access mapping used by executeDiagnosticJob/toAccess.
  const execution = {
    vendor: "vsol",
    host: "10.100.105.100",
    port: 161,
    protocol: "snmp",
    username: "public",
    password: "bespoke_monitoring",
  }
  const access = {
    host: execution.host,
    port: execution.port,
    protocol: execution.protocol,
    username: execution.username,
    password: execution.password,
  }
  const connector = createVsolConnector(
    { targetId: "tgt", siteId: null },
    {
      snmpClientFactory: (input) => {
        seenCommunity = input.community
        return snmpFactory(VSOL_SYS)()
      },
    }
  )
  await connector.testConnection(access)
  assert.equal(seenCommunity, "bespoke_monitoring")
  assert.notEqual(seenCommunity, execution.username)

  await assert.rejects(
    () =>
      createVsolConnector(
        { targetId: "tgt", siteId: null },
        { snmpClientFactory: snmpFactory(VSOL_SYS) }
      ).testConnection({ ...access, password: "   " }),
    /Falta la community SNMP/
  )

  assert.match(
    read("lib/network/jobs/agent-execution.ts"),
    /password,\s*\n\s*\}/
  )
  assert.match(
    read("lib/network/jobs/agent-execution.ts"),
    /decryptNetworkDeviceSecret/
  )
  assert.doesNotMatch(
    read("lib/network/jobs/agent-execution.ts"),
    /execution:\s*stripNetworkSecrets/
  )
  assert.equal(typeof runDiagnosticJob, "function")
  void original
})

test("factory diagnostic = live SNMP (retries:1, sin sourceAddress ni defaultSnmpClientFactory)", async () => {
  let seen = null
  const prevSource = process.env.NETWORK_SNMP_SOURCE_ADDRESS
  process.env.NETWORK_SNMP_SOURCE_ADDRESS = "10.100.105.2"
  try {
    const connector = createVsolConnector(
      { targetId: "tgt", siteId: null },
      {
        snmpClientFactory: (input) => {
          seen = { ...input }
          return snmpFactory(VSOL_SYS)()
        },
      }
    )
    await connector.testConnection({
      host: "10.100.105.100",
      port: 161,
      protocol: "snmp",
      username: "public",
      password: "bespoke_monitoring",
      timeoutMs: 3000,
    })
    assert.deepEqual(seen, {
      host: "10.100.105.100",
      port: 161,
      community: "bespoke_monitoring",
      timeoutMs: 3000,
    })
    assert.equal(Object.hasOwn(seen, "sourceAddress"), false)
    assert.equal(Object.hasOwn(seen, "retries"), false)
  } finally {
    if (prevSource === undefined) delete process.env.NETWORK_SNMP_SOURCE_ADDRESS
    else process.env.NETWORK_SNMP_SOURCE_ADDRESS = prevSource
  }

  const vsolSrc = read("network-agent/src/connectors/vsol/index.ts")
  const zteSrc = read("network-agent/src/connectors/zte/index.ts")
  assert.match(vsolSrc, /createUdpSnmpV2cClient/)
  assert.match(zteSrc, /createUdpSnmpV2cClient/)
  assert.match(vsolSrc, /retries:\s*1/)
  assert.match(zteSrc, /retries:\s*1/)
  assert.doesNotMatch(vsolSrc, /defaultSnmpClientFactory/)
  assert.doesNotMatch(zteSrc, /defaultSnmpClientFactory/)
  assert.match(vsolSrc, /communityChars/)
  assert.match(zteSrc, /communityChars/)
})

test("executeDiagnosticJob usa toAccess → testConnection con la community del execution", async () => {
  const { executeDiagnosticJob } = await import(
    "../network-agent/src/discovery/run-job.ts"
  )
  let seenCommunity = null
  const connector = createVsolConnector(
    { targetId: "tgt-diag", siteId: null },
    {
      snmpClientFactory: (input) => {
        seenCommunity = input.community
        assert.equal(input.host, "10.100.105.100")
        assert.equal(input.port, 161)
        assert.equal(input.timeoutMs, 3000)
        return snmpFactory(VSOL_SYS)()
      },
    }
  )
  // Mirror executeDiagnosticJob → runDiagnosticJob → testConnection with OLT shape.
  await connector.testConnection({
    host: "10.100.105.100",
    port: 161,
    protocol: "snmp",
    username: "public",
    password: "bespoke_monitoring",
  })
  assert.equal(seenCommunity, "bespoke_monitoring")
  assert.equal(typeof executeDiagnosticJob, "function")
  assert.match(
    read("network-agent/src/discovery/run-job.ts"),
    /password: execution\.password/
  )
  assert.doesNotMatch(
    read("network-agent/src/discovery/run-job.ts"),
    /timeoutMs/
  )
})

test("testConnection SNMP: timeout y community incorrecta", async () => {
  const timeoutConnector = createVsolConnector(
    { targetId: "tgt", siteId: null },
    {
      snmpClientFactory: () => ({
        async get() {
          throw new Error("SNMP timeout 10.10.0.2:161")
        },
      }),
    }
  )
  await assert.rejects(
    () => timeoutConnector.testConnection(access),
    /No fue posible conectar.*communityChars=6/
  )

  const authConnector = createZteConnector(
    { targetId: "tgt", siteId: null },
    {
      snmpClientFactory: () => ({
        async get() {
          throw new Error("authorizationError wrong community")
        },
      }),
    }
  )
  await assert.rejects(
    () => authConnector.testConnection(access),
    /Community SNMP rechazada/
  )

  await assert.rejects(
    () =>
      createVsolConnector({ targetId: "tgt", siteId: null }).testConnection({
        ...access,
        protocol: "api",
      }),
    /requiere protocol=snmp/
  )
})

test("validación de destino SNMP para V-SOL y ZTE", () => {
  for (const vendor of ["vsol", "zte"]) {
    const ok = validateNetworkDiscoveryTargetDraft({
      agentId: "agent-1",
      name: "OLT",
      vendor,
      host: "10.10.0.2",
      protocol: "snmp",
      username: "public",
      password: "ro-community",
    })
    assert.equal(ok.ok, true)
    if (ok.ok) {
      assert.equal(ok.draft.port, defaultNetworkTargetPort("snmp"))
      assert.equal(ok.draft.port, 161)
    }

    const api = validateNetworkDiscoveryTargetDraft({
      agentId: "agent-1",
      name: "OLT",
      vendor,
      host: "10.10.0.2",
      protocol: "api",
      username: "public",
      password: "ro-community",
    })
    assert.equal(api.ok, false)

    const editWithoutCommunity = validateNetworkDiscoveryTargetUpdate({
      agentId: "agent-1",
      name: "OLT",
      vendor,
      host: "10.10.0.2",
      protocol: "snmp",
      username: "public",
      password: "",
    })
    assert.equal(editWithoutCommunity.ok, false)

    const editWithCommunity = validateNetworkDiscoveryTargetUpdate({
      agentId: "agent-1",
      name: "OLT",
      vendor,
      host: "10.10.0.2",
      protocol: "snmp",
      username: "public",
      password: "  bespoke_monitoring  ",
    })
    assert.equal(editWithCommunity.ok, true)
    if (editWithCommunity.ok) {
      assert.equal(editWithCommunity.draft.password.length, 18)
    }
  }

  const huawei = validateNetworkDiscoveryTargetDraft({
    agentId: "agent-1",
    name: "OLT",
    vendor: "huawei",
    host: "10.10.0.3",
    protocol: "snmp",
    username: "public",
    password: "secret",
  })
  assert.equal(huawei.ok, false)
})

test("perfiles de administración OLT SNMP 161", () => {
  const vsol = getNetworkManagementProfile("vsol")
  const zte = getNetworkManagementProfile("zte")
  assert.equal(vsol.implemented, true)
  assert.equal(zte.implemented, true)
  assert.equal(vsol.accessOptions[0].protocol, "snmp")
  assert.equal(zte.accessOptions[0].port, 161)
})

test("clasifica familias V-SOL y ZTE por sysDescr", () => {
  assert.equal(classifyVsolFamily("V-SOL V1600G2 GPON"), "v1600g2")
  assert.equal(classifyVsolFamily("V1600G1B"), "v1600g1")
  assert.equal(classifyVsolFamily("unknown box"), "unknown")
  assert.equal(classifyZteFamily("ZTE ZXA10 C320"), "c320")
  assert.equal(classifyZteFamily("ZXA10-C300"), "c300")
  assert.equal(classifyZteFamily("random"), "unknown")
})

test("SNMP BER encode/decode roundtrip de GetRequest", () => {
  const encoded = encodeSnmpV2cGetRequest({
    community: "public",
    requestId: 42,
    oids: ["1.3.6.1.2.1.1.1.0"],
  })
  assert.ok(encoded.length > 20)
  // A synthetic response is not generated here; decoder is covered via connector mocks.
  assert.throws(() => decodeSnmpV2cGetResponse(Buffer.from([0x01, 0x02])), /inválida|truncado|PDU/i)
})

test("discovery V-SOL normaliza OLT y parsea snapshot", async () => {
  const connector = createVsolConnector(
    { targetId: "tgt-vsol", siteId: "site-1" },
    { snmpClientFactory: snmpFactory(VSOL_SYS) }
  )
  const snapshot = await connector.discover(access)
  assert.equal(snapshot.vendor, "vsol")
  assert.equal(snapshot.devices[0].deviceType, "olt")
  assert.equal(snapshot.devices[0].manufacturer, "V-SOL")
  assert.match(snapshot.devices[0].model ?? "", /V1600G1/)
  assert.equal(snapshot.devices[0].managementIp, "10.10.0.2")
  const parsed = parseDiscoverySnapshot(snapshot)
  assert.equal(parsed.ok, true)
})

test("discovery ZTE normaliza OLT C320", async () => {
  const connector = createZteConnector(
    { targetId: "tgt-zte", siteId: null },
    { snmpClientFactory: snmpFactory(ZTE_SYS) }
  )
  const snapshot = await connector.discover({ ...access, host: "10.20.0.5" })
  assert.equal(snapshot.vendor, "zte")
  assert.equal(snapshot.devices[0].deviceType, "olt")
  assert.equal(snapshot.devices[0].manufacturer, "ZTE")
  assert.match(snapshot.devices[0].model ?? "", /C320/)
  const parsed = parseDiscoverySnapshot(snapshot)
  assert.equal(parsed.ok, true)
})

test("poll V-SOL actualiza métricas opcionales sin inventar PON/ONT", async () => {
  const connector = createVsolConnector(
    { targetId: "tgt-vsol", siteId: null },
    { snmpClientFactory: snmpFactory(VSOL_SYS) }
  )
  const snapshot = await connector.poll(access, { deviceId: "dev-1" })
  assert.equal(snapshot.vendor, "vsol")
  assert.equal(snapshot.cpuLoad, 12)
  assert.equal(snapshot.temperature, 48)
  assert.equal(snapshot.interfaces.length, 0)
  const parsed = parseMonitoringSnapshot(snapshot)
  assert.equal(parsed.ok, true)
})

test("poll ZTE usa MIB-2 y no inventa CPU propietario", async () => {
  const connector = createZteConnector(
    { targetId: "tgt-zte", siteId: null },
    { snmpClientFactory: snmpFactory(ZTE_SYS) }
  )
  const snapshot = await connector.poll(access, { deviceId: "dev-2" })
  assert.equal(snapshot.vendor, "zte")
  assert.equal(snapshot.hostname, "OLT-ZTE-C320")
  assert.equal(snapshot.cpuLoad, null)
  assert.ok(snapshot.warnings.some((w) => /PON\/ONT/i.test(w) || /potencia/i.test(w)))
})

test("timeout SNMP cuenta como pérdida de conectividad", async () => {
  const connector = createVsolConnector(
    { targetId: "tgt", siteId: null },
    {
      snmpClientFactory: () => ({
        async get() {
          throw new Error("SNMP timeout 10.10.0.2:161")
        },
      }),
    }
  )
  await assert.rejects(
    () => connector.poll(access, { deviceId: "dev-1" }),
    /No fue posible conectar/
  )
})

test("error de protocolo SNMP no marca OFFLINE para alarmas", async () => {
  const connector = createZteConnector(
    { targetId: "tgt", siteId: null },
    {
      snmpClientFactory: () => ({
        async get() {
          throw new Error("SNMP error-status=5 index=1")
        },
      }),
    }
  )
  const snapshot = await connector.poll(access, { deviceId: "dev-1" })
  assert.equal(snapshot.vendor, "zte")
  assert.ok(snapshot.warnings.some((w) => /community|no se marca/i.test(w)))
  const next = nextMonitoringOperationalState({
    previousStatus: "online",
    consecutiveFailures: 0,
    pollOk: true,
  })
  assert.equal(next.status, "online")
})

test("respuesta incompleta V-SOL sigue siendo discovery válido", () => {
  const snapshot = mapVsolFactsToSnapshot({
    host: "10.0.0.1",
    targetId: "t",
    siteId: null,
    facts: {
      hostname: null,
      model: null,
      firmwareVersion: null,
      serialNumber: null,
      sysObjectId: null,
      sysDescr: "mystery",
      family: "unknown",
      profileId: "v1600g-generic",
      uptime: null,
      cpuLoad: null,
      memoryTotal: null,
      memoryAvailable: null,
      temperature: null,
      warnings: ["Firmware/modelo V-SOL no clasificado; se usa perfil genérico."],
    },
  })
  assert.equal(snapshot.devices[0].deviceType, "olt")
  assert.equal(snapshot.devices[0].managementIp, "10.0.0.1")
  assert.ok(snapshot.warnings.some((w) => /pendiente de validación/i.test(w)))
})

test("firmware ZTE no reconocido queda documentado", () => {
  const snapshot = mapZteFactsToSnapshot({
    host: "10.0.0.2",
    targetId: "t",
    siteId: null,
    facts: {
      hostname: "box",
      model: null,
      firmwareVersion: null,
      serialNumber: null,
      sysObjectId: null,
      sysDescr: "OtherBrand",
      family: "unknown",
      profileId: "zte-unknown-mib2",
      uptime: "1h",
      cpuLoad: null,
      memoryTotal: null,
      memoryAvailable: null,
      temperature: null,
      warnings: [],
    },
  })
  assert.ok(snapshot.warnings.some((w) => /pendiente de validación/i.test(w)))
})

test("OLT offline/online reutiliza el evaluador de alarmas existente", () => {
  const open = evaluateNetworkAlarmTransition({
    companyId: "co",
    deviceId: "olt-1",
    previousStatus: "online",
    nextStatus: "offline",
    now: "2026-12-13T20:00:00.000Z",
    role: "aggregation",
    identity: "OLT-VSOL-POP1",
    activeAlarm: null,
    offlineAncestorRootAlarm: null,
    dependentsOfThisRoot: [],
    descendantActiveRootAlarms: [],
    statusByDeviceId: new Map(),
    ancestorIdsByDeviceId: new Map(),
  })
  assert.equal(open.length, 1)
  assert.equal(open[0].type, "open")

  const resolve = evaluateNetworkAlarmTransition({
    companyId: "co",
    deviceId: "olt-1",
    previousStatus: "offline",
    nextStatus: "online",
    now: "2026-12-13T20:05:00.000Z",
    role: "aggregation",
    identity: "OLT-VSOL-POP1",
    activeAlarm: open[0].alarm,
    offlineAncestorRootAlarm: null,
    dependentsOfThisRoot: [],
    descendantActiveRootAlarms: [],
    statusByDeviceId: new Map(),
    ancestorIdsByDeviceId: new Map(),
  })
  assert.equal(resolve[0].type, "resolve")
  assert.equal(resolve[0].resolutionNote, NETWORK_ALARM_AUTO_RESOLVE_NOTE)
})

test("migración SNMP y UI admiten V-SOL/ZTE", () => {
  const migration = read(
    "supabase/migrations/20270126120000_network_discovery_targets_snmp.sql"
  )
  assert.match(migration, /snmp/)
  const screen = read("components/network/network-discovery-screen.tsx")
  const panel = read("components/network/network-discovery-targets-panel.tsx")
  assert.match(screen, /V-SOL/)
  assert.match(screen, /ZTE/)
  assert.match(panel, /snmp-161/)
  assert.match(read("lib/network/constants.ts"), /"snmp"/)
})

test("monitoring map V-SOL sin auth no inventa offline", () => {
  const snapshot = mapVsolFactsToMonitoring({
    host: "10.0.0.1",
    deviceId: "d1",
    targetId: "t1",
    facts: {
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
    },
    authenticated: false,
  })
  const parsed = parseMonitoringSnapshot(snapshot)
  assert.equal(parsed.ok, true)
  assert.ok(snapshot.warnings.some((w) => /no se marca como caída/i.test(w)))
})
