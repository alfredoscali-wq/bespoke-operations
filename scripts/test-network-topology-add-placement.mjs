/**
 * Alta curada: el primer hijo de un Core sin placement crea antes la raíz.
 * Topología y NOC leen el mismo bosque de placements.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import test from "node:test"

import {
  CuratedAddPlacementError,
  isDuplicateActivePlacementError,
  listCuratedAddParentOptions,
  listUnplacedTopologyCores,
  planCuratedAddCoreRoot,
  planCuratedAddPlacements,
  resolveAddDeviceId,
  runCuratedAddCoreRoot,
  runCuratedAddPlacements,
} from "../lib/network/topology/add-placement-plan.ts"
import { selectCuratedForestForCore } from "../lib/network/topology/curated-select.ts"
import { buildCuratedTopologyForest } from "../lib/network/topology/curated-view.ts"

const ROOT = resolve(import.meta.dirname, "..")

function read(relativePath) {
  return readFileSync(resolve(ROOT, relativePath), "utf8")
}

const COMPANY = "company-liceo"
const CORE = "core-liceo"
const CHILD = "powerbox-liceo"
const OTHER = "as5-liceo"

function placement(deviceId, parentDeviceId) {
  return {
    id: `placement-${deviceId}`,
    companyId: COMPANY,
    deviceId,
    parentDeviceId,
    parentInterfaceId: null,
    childInterfaceId: null,
    sortOrder: 0,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
    deletedAt: null,
  }
}

const devices = [
  { id: CORE, hostname: "Core Liceo", managementIp: "10.0.0.1" },
  { id: CHILD, hostname: "PowerBox Liceo", managementIp: "10.0.0.2" },
  { id: OTHER, hostname: "AS5", managementIp: "10.0.0.5" },
]

test("Core sin placement: el primer hijo crea la raíz y después el hijo", () => {
  const steps = planCuratedAddPlacements({
    mode: "child",
    deviceId: CHILD,
    parentDeviceId: CORE,
    coreDeviceId: CORE,
    placedDeviceIds: new Set(),
  })
  assert.deepEqual(steps, [
    { deviceId: CORE, parentDeviceId: null },
    { deviceId: CHILD, parentDeviceId: CORE },
  ])
})

test("Core que ya tiene placement: no se duplica la raíz", () => {
  const steps = planCuratedAddPlacements({
    mode: "child",
    deviceId: OTHER,
    parentDeviceId: CHILD,
    coreDeviceId: CORE,
    placedDeviceIds: new Set([CORE, CHILD]),
  })
  assert.deepEqual(steps, [{ deviceId: OTHER, parentDeviceId: CHILD }])
})

test("alta como raíz no crea el Core ni lo usa como padre", () => {
  const steps = planCuratedAddPlacements({
    mode: "root",
    deviceId: OTHER,
    parentDeviceId: CORE,
    coreDeviceId: CORE,
    placedDeviceIds: new Set(),
  })
  assert.deepEqual(steps, [{ deviceId: OTHER, parentDeviceId: null }])
})

test("Agregar Core: coloca el Core solo como raíz sin hijos", () => {
  const steps = planCuratedAddCoreRoot({
    coreDeviceId: CORE,
    placedDeviceIds: new Set(),
  })
  assert.deepEqual(steps, [{ deviceId: CORE, parentDeviceId: null }])

  const forest = buildCuratedTopologyForest([placement(CORE, null)], devices)
  const topology = selectCuratedForestForCore(forest, CORE)
  assert.equal(topology.roots.length, 1)
  assert.equal(topology.roots[0].deviceId, CORE)
  assert.equal(topology.roots[0].children.length, 0)

  const nocRoot = forest.roots.find((node) => node.deviceId === CORE)
  assert.ok(nocRoot)
  assert.equal(nocRoot.children.length, 0)
})

test("Agregar Core: no duplica un Core ya colocado", () => {
  assert.deepEqual(
    planCuratedAddCoreRoot({
      coreDeviceId: CORE,
      placedDeviceIds: new Set([CORE]),
    }),
    []
  )
  assert.deepEqual(
    listUnplacedTopologyCores({
      cores: [
        { id: CORE, hostname: "Core Liceo", managementIp: "10.0.0.1" },
        { id: "olt-vsol", hostname: "OLT V-SOL", managementIp: "10.100.105.100" },
      ],
      placedDeviceIds: new Set([CORE]),
    }),
    [{ deviceId: "olt-vsol", label: "OLT V-SOL" }]
  )
})

test("Agregar Core: run idempotente ante DUPLICATE_ACTIVE", async () => {
  const posts = []
  const duplicate = new Error("El dispositivo ya está colocado en la topología.")
  duplicate.code = "DUPLICATE_ACTIVE"
  const result = await runCuratedAddCoreRoot({
    coreDeviceId: CORE,
    placedDeviceIds: new Set(),
    post: async (write) => {
      posts.push(write)
      throw duplicate
    },
  })
  assert.deepEqual(posts, [{ deviceId: CORE, parentDeviceId: null }])
  assert.equal(result.ensuredCoreIds.has(CORE), true)

  const noop = await runCuratedAddCoreRoot({
    coreDeviceId: CORE,
    placedDeviceIds: new Set([CORE]),
    post: async () => {
      throw new Error("no debería postear")
    },
  })
  assert.equal(noop.ensuredCoreIds.has(CORE), true)
})

test("UI ofrece Agregar Core y el Core activo sin placement", () => {
  const editor = read("components/network/curated-topology-editor.tsx")
  assert.match(editor, /Agregar Core/)
  assert.match(editor, /listUnplacedTopologyCores/)
  assert.match(editor, /runCuratedAddCoreRoot/)
  assert.match(editor, /Agregar este Core a la topología/)
  assert.match(editor, /selectableCores/)
  const screen = read("components/network/network-topology-screen.tsx")
  assert.match(screen, /selectableCores=\{cores\}/)
  assert.match(screen, /onCorePlaced/)
})

test("el selector toma el primer dispositivo si todavía no hay uno elegido", () => {
  const devices = [{ id: "a" }, { id: "b" }]
  assert.equal(resolveAddDeviceId("", devices), "a")
  assert.equal(resolveAddDeviceId("   ", devices), "a")
  assert.equal(resolveAddDeviceId("b", devices), "b")
  assert.equal(resolveAddDeviceId("ausente", devices), "a")
  assert.equal(resolveAddDeviceId("", []), "")
})

test("un árbol vacío igual ofrece el Core como padre y no como candidato", () => {
  const parents = listCuratedAddParentOptions({
    coreDeviceId: CORE,
    coreLabel: "Core Liceo",
    placedNodes: [],
    excludeDeviceId: CHILD,
  })
  assert.deepEqual(parents, [{ deviceId: CORE, label: "Core Liceo" }])
  const editor = read("components/network/curated-topology-editor.tsx")
  assert.match(editor, /device\.id === coreDeviceId/)
  assert.doesNotMatch(editor, /disabled=\{placedNodes\.length === 0\}/)
})

test("si el alta del hijo falla después de crear el Core, el reintento no lo duplica", async () => {
  const posts = []
  await assert.rejects(
    () =>
      runCuratedAddPlacements({
        mode: "child",
        deviceId: CHILD,
        parentDeviceId: CORE,
        coreDeviceId: CORE,
        placedDeviceIds: new Set(),
        post: async (write) => {
          posts.push(write)
          if (write.deviceId === CHILD) {
            throw new Error("No se pudo crear el hijo.")
          }
        },
      }),
    (error) => {
      assert.equal(error instanceof CuratedAddPlacementError, true)
      assert.equal(error.message, "No se pudo crear el hijo.")
      assert.equal(error.ensuredCoreIds.has(CORE), true)
      return true
    }
  )
  assert.deepEqual(posts, [
    { deviceId: CORE, parentDeviceId: null },
    { deviceId: CHILD, parentDeviceId: CORE },
  ])

  const retry = []
  const result = await runCuratedAddPlacements({
    mode: "child",
    deviceId: CHILD,
    parentDeviceId: CORE,
    coreDeviceId: CORE,
    placedDeviceIds: new Set([CORE]),
    ensuredCoreIds: new Set([CORE]),
    post: async (write) => {
      retry.push(write)
    },
  })
  assert.deepEqual(retry, [{ deviceId: CHILD, parentDeviceId: CORE }])
  assert.equal(result.ensuredCoreIds.has(CORE), true)
})

test("un Core duplicado en el alta se acepta y el hijo sigue adelante", async () => {
  const posts = []
  const duplicate = new Error("El dispositivo ya está colocado en la topología.")
  duplicate.code = "DUPLICATE_ACTIVE"
  assert.equal(isDuplicateActivePlacementError(duplicate), true)

  const result = await runCuratedAddPlacements({
    mode: "child",
    deviceId: CHILD,
    parentDeviceId: CORE,
    coreDeviceId: CORE,
    placedDeviceIds: new Set(),
    post: async (write) => {
      posts.push(write)
      if (write.deviceId === CORE) throw duplicate
    },
  })
  assert.deepEqual(posts, [
    { deviceId: CORE, parentDeviceId: null },
    { deviceId: CHILD, parentDeviceId: CORE },
  ])
  assert.equal(result.ensuredCoreIds.has(CORE), true)
})

test("Topología y NOC muestran el mismo padre/hijo del Core", () => {
  const forest = buildCuratedTopologyForest(
    [
      placement(CORE, null),
      placement(CHILD, CORE),
      placement(OTHER, null),
    ],
    devices
  )
  const topology = selectCuratedForestForCore(forest, CORE)
  assert.equal(topology.roots.length, 1)
  assert.equal(topology.roots[0].deviceId, CORE)
  assert.equal(topology.roots[0].label, "Core Liceo")
  assert.equal(topology.roots[0].children.length, 1)
  assert.equal(topology.roots[0].children[0].deviceId, CHILD)
  assert.equal(topology.roots[0].children[0].label, "PowerBox Liceo")

  const nocRoot = forest.roots.find((node) => node.deviceId === CORE)
  assert.ok(nocRoot)
  assert.equal(nocRoot.children[0].deviceId, CHILD)
  assert.equal(nocRoot.children[0].deviceId, topology.roots[0].children[0].deviceId)

  const nocView = read("lib/network/noc/view.ts")
  assert.match(nocView, /getCuratedTopologyForest/)
  assert.match(nocView, /children: node\.children\.map/)
  assert.doesNotMatch(nocView, /selectCuratedForestForCore/)
  const editor = read("components/network/curated-topology-editor.tsx")
  assert.match(editor, /networkQueryKeys\.noc\(\)/)
})
