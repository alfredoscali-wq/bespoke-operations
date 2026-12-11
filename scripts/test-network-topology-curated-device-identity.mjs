import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import test from "node:test"

import {
  completeCuratedDeviceIdentity,
  curatedDeviceDetailQueryId,
  firstDefined,
} from "../lib/network/topology/curated-device-identity.ts"

const root = resolve(import.meta.dirname, "..")

function read(relativePath) {
  return readFileSync(resolve(root, relativePath), "utf8")
}

const CORE_RIO = "core-rio-segundo"
const ASE2 = "ase2"
const MANTBOX_NOROESTE = "mantbox-noroeste"
const VEGA2 = "mantbox-vega-2"
const MALAGUENO = "malagueno-managed"

const managedInventory = [CORE_RIO, MALAGUENO]

test("sin nodo curado la consulta individual queda deshabilitada", () => {
  assert.equal(
    curatedDeviceDetailQueryId({
      curatedDeviceId: null,
      inventoryReady: true,
      inventoryDeviceIds: managedInventory,
    }),
    ""
  )
})

test("un Core o un destino de Malagueño no dispara la consulta individual", () => {
  assert.equal(
    curatedDeviceDetailQueryId({
      curatedDeviceId: CORE_RIO,
      inventoryReady: true,
      inventoryDeviceIds: managedInventory,
    }),
    ""
  )
  assert.equal(
    curatedDeviceDetailQueryId({
      curatedDeviceId: MALAGUENO,
      inventoryReady: true,
      inventoryDeviceIds: managedInventory,
    }),
    ""
  )
})

test("un hijo ausente del inventario sí pide la ficha individual", () => {
  assert.equal(
    curatedDeviceDetailQueryId({
      curatedDeviceId: ASE2,
      inventoryReady: true,
      inventoryDeviceIds: managedInventory,
    }),
    ASE2
  )
  assert.equal(
    curatedDeviceDetailQueryId({
      curatedDeviceId: VEGA2,
      inventoryReady: true,
      inventoryDeviceIds: managedInventory,
    }),
    VEGA2
  )
})

test("no consulta hasta saber si el equipo ya está en el inventario", () => {
  assert.equal(
    curatedDeviceDetailQueryId({
      curatedDeviceId: ASE2,
      inventoryReady: false,
      inventoryDeviceIds: [],
    }),
    ""
  )
})

test("Río Segundo: ASE2 y otro AP muestran MikroTik y modelo sin volverse administrados", () => {
  for (const [id, model] of [
    [ASE2, "RB921GS-5HPacD r2"],
    [MANTBOX_NOROESTE, "RB921GS-5HPacD"],
  ]) {
    assert.equal(
      curatedDeviceDetailQueryId({
        curatedDeviceId: id,
        inventoryReady: true,
        inventoryDeviceIds: managedInventory,
      }),
      id
    )
    const identity = completeCuratedDeviceIdentity({
      inventory: null,
      detail: {
        manufacturer: "MikroTik",
        model,
        macAddress: "AA:BB:CC:DD:EE:01",
        firmwareVersion: "6.49.19",
        managementIp: "10.100.50.10",
        agentId: "agent-rio",
      },
      graph: null,
      curatedIp: "10.100.50.10",
    })
    assert.equal(identity.manufacturer, "MikroTik")
    assert.equal(identity.model, model)
    assert.equal(identity.macAddress, "AA:BB:CC:DD:EE:01")
    assert.equal(identity.firmwareVersion, "6.49.19")
    assert.equal(identity.agentId, "agent-rio")
    assert.equal("managed" in identity, false)
  }
})

test("Pilar: MantBox Vega 2 recupera fabricante y modelo", () => {
  const identity = completeCuratedDeviceIdentity({
    inventory: null,
    detail: {
      manufacturer: "MikroTik",
      model: "RB921GS-5HPacD r2",
      macAddress: "AA:BB:CC:DD:EE:02",
      firmwareVersion: "6.49.19",
      managementIp: "10.100.60.2",
      agentId: "agent-pilar",
    },
    graph: null,
    curatedIp: null,
  })
  assert.equal(identity.manufacturer, "MikroTik")
  assert.equal(identity.model, "RB921GS-5HPacD r2")
  assert.equal(identity.managementIp, "10.100.60.2")
})

test("Malagueño y el Core conservan los datos del inventario", () => {
  const identity = completeCuratedDeviceIdentity({
    inventory: {
      manufacturer: "MikroTik",
      model: "CCR1009-7G-1C-1S+",
      macAddress: "AA:BB:CC:DD:EE:03",
      firmwareVersion: "6.49.19",
      managementIp: "192.168.250.1",
      agentId: "agent-liceo",
    },
    detail: {
      manufacturer: "Otro",
      model: "distinto",
      macAddress: "00:00:00:00:00:00",
      firmwareVersion: "0",
      managementIp: "1.1.1.1",
      agentId: "otro-agente",
    },
    graph: { managementIp: "9.9.9.9", agentId: "grafo" },
    curatedIp: "8.8.8.8",
  })
  assert.equal(identity.manufacturer, "MikroTik")
  assert.equal(identity.model, "CCR1009-7G-1C-1S+")
  assert.equal(identity.macAddress, "AA:BB:CC:DD:EE:03")
  assert.equal(identity.firmwareVersion, "6.49.19")
  assert.equal(identity.managementIp, "192.168.250.1")
  assert.equal(identity.agentId, "agent-liceo")
})

test("un texto vacío o en blanco del inventario cede ante la ficha", () => {
  const identity = completeCuratedDeviceIdentity({
    inventory: {
      manufacturer: "",
      model: "   ",
      macAddress: "",
      firmwareVersion: " \t ",
      managementIp: "192.168.250.1",
      agentId: "agent-liceo",
    },
    detail: {
      manufacturer: "MikroTik",
      model: "RB921GS-5HPacD r2",
      macAddress: "AA:BB:CC:DD:EE:04",
      firmwareVersion: "6.49.19",
      managementIp: "1.1.1.1",
      agentId: "otro-agente",
    },
    graph: null,
    curatedIp: null,
  })
  assert.equal(identity.manufacturer, "MikroTik")
  assert.equal(identity.model, "RB921GS-5HPacD r2")
  assert.equal(identity.macAddress, "AA:BB:CC:DD:EE:04")
  assert.equal(identity.firmwareVersion, "6.49.19")
  assert.equal(identity.managementIp, "192.168.250.1")
  assert.equal(identity.agentId, "agent-liceo")
})

test("0 y false siguen siendo valores presentes", () => {
  assert.equal(firstDefined(0, 1), 0)
  assert.equal(firstDefined(false, true), false)
  assert.equal(firstDefined(null, undefined, "", "  ", "MikroTik"), "MikroTik")
})

test("la pantalla no marca administrado al completar la ficha", () => {
  const screen = read("components/network/network-topology-screen.tsx")
  const hookAt = screen.indexOf("useNetworkDeviceQuery(curatedDetailId)")
  const memoAt = screen.indexOf("const selectedCuratedDevice = useMemo")
  assert.ok(hookAt > 0)
  assert.ok(hookAt < memoAt)
  const managedBlock = screen.slice(
    screen.indexOf("const host = (inventory?.managementIp"),
    screen.indexOf("return toObservedDeviceFromInventory")
  )
  assert.match(managedBlock, /managementTargets\.some/)
  assert.doesNotMatch(managedBlock, /curatedDeviceRecord/)
  assert.doesNotMatch(managedBlock, /detail\?/)
  assert.match(screen, /detail: curatedDeviceRecord/)
  const queries = read("lib/network/devices/queries.ts")
  const managed = read("lib/network/devices/managed.ts")
  assert.match(queries, /buildManagedNetworkDeviceOrFilter/)
  assert.match(managed, /agent_id\.eq\./)
})
