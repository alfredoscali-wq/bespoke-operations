/**
 * El selector de Core puede ocultar un destino para toda la empresa.
 * Discovery, inventario y la topología no se borran.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import test from "node:test"

import {
  partitionSelectableTopologyCores,
  resolveActiveTopologyCoreId,
  resolveDisplayedTopologyCoreId,
} from "../lib/network/topology/hidden-cores.ts"

const root = resolve(import.meta.dirname, "..")

function read(relativePath) {
  return readFileSync(resolve(root, relativePath), "utf8")
}

const PILAR = { id: "pilar", hostname: "RB1100x2 - Pilar", managementIp: "177.53.120.17" }
const RIO = { id: "rio", hostname: "RB3011 - Core Rio Segundo", managementIp: "177.53.120.12" }
const DUPLICATE = { id: "pilar-2", hostname: "RB1100x2 - Pilar", managementIp: "10.0.0.8" }
const SELECTABLE = [PILAR, RIO, DUPLICATE]
const INVENTORY = [
  { id: PILAR.id, table: "network_devices" },
  { id: RIO.id, table: "network_devices" },
  { id: "ap", table: "network_devices" },
]
const DISCOVERY_TARGETS = [
  { id: "target-pilar", host: PILAR.managementIp },
  { id: "target-rio", host: RIO.managementIp },
  { id: "target-ap", host: "10.100.102.15" },
]

test("ocultar un Core lo saca del selector compartido y lo deja en Discovery", () => {
  const hiddenByCompany = new Set()
  const before = partitionSelectableTopologyCores(SELECTABLE, hiddenByCompany)
  assert.deepEqual(before.visible.map((core) => core.id), ["pilar", "rio", "pilar-2"])

  hiddenByCompany.add(PILAR.id)
  const userA = partitionSelectableTopologyCores(SELECTABLE, hiddenByCompany)
  const userB = partitionSelectableTopologyCores(SELECTABLE, hiddenByCompany)
  assert.deepEqual(userA.visible.map((core) => core.id), ["rio", "pilar-2"])
  assert.deepEqual(userB.visible.map((core) => core.id), ["rio", "pilar-2"])
  assert.deepEqual(userA.hidden.map((core) => core.id), ["pilar"])
  assert.deepEqual(
    INVENTORY.map((device) => device.id),
    ["pilar", "rio", "ap"]
  )
  assert.equal(DISCOVERY_TARGETS.length, 3)
  assert.equal(
    DISCOVERY_TARGETS.some((target) => target.id === "target-pilar"),
    true
  )
})

test("un nombre repetido oculta solo el device id elegido", () => {
  const hidden = new Set([DUPLICATE.id])
  const parts = partitionSelectableTopologyCores(SELECTABLE, hidden)
  assert.deepEqual(parts.visible.map((core) => core.id), ["pilar", "rio"])
  assert.deepEqual(parts.hidden.map((core) => core.id), ["pilar-2"])
})

test("restaurar reincorpora el Core si sigue siendo seleccionable", () => {
  const hidden = new Set([PILAR.id])
  hidden.delete(PILAR.id)
  const restored = partitionSelectableTopologyCores(SELECTABLE, hidden)
  assert.deepEqual(restored.visible.map((core) => core.id), ["pilar", "rio", "pilar-2"])
  assert.deepEqual(restored.hidden, [])
})

test("ocultar el Core abierto no cambia la selección ni el resto de la topología", () => {
  const visible = [RIO, DUPLICATE]
  assert.equal(
    resolveActiveTopologyCoreId({
      requestedDeviceId: PILAR.id,
      selectableCores: SELECTABLE,
      visibleCores: visible,
    }),
    PILAR.id
  )
  assert.equal(
    resolveDisplayedTopologyCoreId({
      selectedCoreId: PILAR.id,
      visibleCores: visible,
      hiddenCores: [PILAR],
    }),
    PILAR.id
  )
  assert.equal(
    resolveActiveTopologyCoreId({
      requestedDeviceId: null,
      selectableCores: SELECTABLE,
      visibleCores: visible,
    }),
    RIO.id
  )
})

test("la persistencia es de la empresa y no borra Discovery ni inventario", () => {
  const migration = read(
    "supabase/migrations/20270122120000_network_topology_hidden_cores.sql"
  )
  const store = read("lib/network/topology/hidden-cores.ts")
  const route = read("app/api/network/topology/hidden-cores/route.ts")
  const screen = read("components/network/network-topology-screen.tsx")
  const selector = read("components/network/network-topology-core-select.tsx")
  const queries = read("lib/network/topology/queries.ts")

  assert.match(migration, /CREATE TABLE public\.network_topology_hidden_cores/)
  assert.match(migration, /company_id, device_id/)
  assert.doesNotMatch(migration, /user_id|localStorage/)
  assert.doesNotMatch(
    migration,
    /ALTER TABLE public\.network_devices|ALTER TABLE public\.network_discovery_targets|DROP TABLE/
  )
  assert.match(store, /from\("network_topology_hidden_cores"\)/)
  assert.match(store, /\.insert\(/)
  assert.match(store, /\.delete\(/)
  assert.doesNotMatch(store, /from\("network_discovery_targets"\)/)
  assert.doesNotMatch(store, /from\("network_topology_placements"\)/)
  assert.doesNotMatch(store, /from\("network_links"\)/)
  assert.doesNotMatch(store, /\.update\(/)
  assert.match(queries, /partitionSelectableTopologyCores/)
  assert.match(queries, /resolveActiveTopologyCoreId/)
  assert.match(queries, /selectSelectableTopologyCores/)
  assert.match(route, /requireNetworkWriteContext/)
  assert.match(route, /NOT_SELECTABLE_CORE/)
  assert.match(selector, /Ocultar/)
  assert.match(selector, /Restaurar/)
  assert.match(selector, /Equipos ocultos/)
  assert.doesNotMatch(selector, /localStorage/)
  assert.doesNotMatch(screen, /localStorage/)
  const updater = screen.slice(
    screen.indexOf("async function updateHiddenCore"),
    screen.indexOf("async function postManagedAction")
  )
  assert.doesNotMatch(updater, /setSelectedCoreId/)
  assert.match(updater, /networkQueryKeys\.topology\(\)/)
})
