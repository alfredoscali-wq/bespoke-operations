/**
 * Nombre visible (alias) de network_devices: persistencia y resolución
 * sin exponer ni sobrescribir identidad técnica.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import test from "node:test"

import {
  normalizeNetworkDeviceDisplayName,
  resolveNetworkDeviceDisplayName,
} from "../lib/network/devices/display-name.ts"
import { deviceLabelForAlarm } from "../components/network/network-alarm-episode-summary.tsx"
import { curatedTopologyDeviceLabel } from "../lib/network/topology/available-devices.ts"
import { buildCuratedTopologyForest } from "../lib/network/topology/curated-view.ts"
import { topologyCoreLabel } from "../lib/network/topology/hidden-cores.ts"

const root = resolve(import.meta.dirname, "..")

function read(path) {
  return readFileSync(resolve(root, path), "utf8")
}

test("resolver prioriza alias sobre hostname e IP", () => {
  assert.equal(
    resolveNetworkDeviceDisplayName({
      displayName: "OLT Tirolesa 1",
      hostname: "V1600G1",
      managementIp: "10.100.105.100",
      id: "dev-1",
    }),
    "OLT Tirolesa 1"
  )
  assert.equal(
    resolveNetworkDeviceDisplayName({
      displayName: "  ",
      hostname: null,
      managementIp: "10.100.105.100",
      id: "dev-1",
    }),
    "10.100.105.100"
  )
  assert.equal(
    resolveNetworkDeviceDisplayName({
      displayName: null,
      hostname: "box",
      managementIp: "10.0.0.1",
      id: "dev-1",
    }),
    "box"
  )
})

test("normalización: vacío limpia alias; trim; límite de longitud", () => {
  assert.deepEqual(normalizeNetworkDeviceDisplayName("  OLT Tirolesa 1  "), {
    ok: true,
    displayName: "OLT Tirolesa 1",
  })
  assert.deepEqual(normalizeNetworkDeviceDisplayName(""), {
    ok: true,
    displayName: null,
  })
  assert.deepEqual(normalizeNetworkDeviceDisplayName("   "), {
    ok: true,
    displayName: null,
  })
  const tooLong = normalizeNetworkDeviceDisplayName("x".repeat(81))
  assert.equal(tooLong.ok, false)
})

test("Topología/NOC/Alarmas usan el alias cuando existe", () => {
  assert.equal(
    curatedTopologyDeviceLabel({
      id: "olt-1",
      displayName: "OLT Tirolesa 1",
      hostname: null,
      managementIp: "10.100.105.100",
    }),
    "OLT Tirolesa 1"
  )
  assert.equal(
    topologyCoreLabel({
      id: "olt-1",
      displayName: "OLT Tirolesa 1",
      hostname: null,
      managementIp: "10.100.105.100",
    }),
    "OLT Tirolesa 1"
  )
  assert.equal(
    deviceLabelForAlarm(
      {
        id: "olt-1",
        companyId: "c1",
        agentId: null,
        agentName: null,
        siteId: null,
        siteName: null,
        fingerprint: "fp",
        hostname: null,
        displayName: "OLT Tirolesa 1",
        manufacturer: "V-SOL",
        model: "V1600G1",
        serialNumber: null,
        deviceType: "olt",
        managementIp: "10.100.105.100",
        macAddress: null,
        firmwareVersion: null,
        status: "unknown",
        origin: "discovery",
        firstSeenAt: "2026-01-01T00:00:00.000Z",
        lastSeenAt: "2026-01-01T00:00:00.000Z",
        lastPollAt: null,
        operationalStatus: "online",
      },
      "olt-1"
    ),
    "OLT Tirolesa 1"
  )

  const forest = buildCuratedTopologyForest(
    [
      {
        id: "p1",
        companyId: "c1",
        deviceId: "olt-1",
        parentDeviceId: null,
        parentInterfaceId: null,
        childInterfaceId: null,
        sortOrder: 0,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        deletedAt: null,
      },
    ],
    [
      {
        id: "olt-1",
        displayName: "OLT Tirolesa 1",
        hostname: null,
        managementIp: "10.100.105.100",
      },
    ]
  )
  assert.equal(forest.roots[0]?.label, "OLT Tirolesa 1")
  assert.equal(forest.roots[0]?.hostname, null)
  assert.equal(forest.roots[0]?.ipAddress, "10.100.105.100")
})

test("Discovery no escribe display_name; API PATCH y UI editan el alias", () => {
  const persist = read("lib/network/discovery/persist-snapshot.ts")
  assert.doesNotMatch(persist, /display_name/)
  assert.doesNotMatch(persist, /displayName/)

  const monitoring = read("lib/network/monitoring/persist-snapshot.ts")
  assert.doesNotMatch(monitoring, /display_name/)
  assert.doesNotMatch(monitoring, /displayName/)

  const route = read("app/api/network/devices/[deviceId]/route.ts")
  assert.match(route, /export async function PATCH/)
  assert.match(route, /normalizeNetworkDeviceDisplayName/)
  assert.match(route, /updateNetworkDeviceDisplayName/)
  assert.match(route, /recordNetworkDeviceDisplayNameChangedAudit/)
  assert.doesNotMatch(route, /console\.(log|info|debug).*displayName/)

  const queries = read("lib/network/devices/queries.ts")
  assert.match(queries, /display_name: displayName/)

  const detail = read("components/network/network-device-detail-screen.tsx")
  assert.match(detail, /Editar nombre/)
  assert.match(detail, /displayName: renameValue/)
  assert.match(detail, /resolveNetworkDeviceDisplayName/)

  const list = read("components/network/network-devices-screen.tsx")
  assert.match(list, /resolveNetworkDeviceDisplayName/)

  const migration = read(
    "supabase/migrations/20270127120000_network_devices_display_name.sql"
  )
  assert.match(migration, /ADD COLUMN IF NOT EXISTS display_name text/)
  assert.match(migration, /Not overwritten by Discovery or Monitoring/)
})
