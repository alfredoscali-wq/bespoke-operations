/**
 * NOC wall layout: coordinates follow the curated forest.
 * Does not change placements, alarms, or traffic.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import test from "node:test"

import {
  NOC_ANCHOR_ID,
  NOC_CARD_WIDTH,
  fitNocScale,
  layoutNocForest,
  resolveNocViewportScale,
} from "../lib/network/noc/layout.ts"

const ROOT = resolve(import.meta.dirname, "..")

function read(relativePath) {
  return readFileSync(resolve(ROOT, relativePath), "utf8")
}

function node(deviceId, children = []) {
  return {
    deviceId,
    label: deviceId,
    ipAddress: null,
    health: "online",
    children,
  }
}

function box(layout, id) {
  return layout.nodes.find((item) => item.id === id)
}

function centerX(item) {
  return item.x + item.width / 2
}

test("un Core con pocos hijos queda centrado sobre ellos", () => {
  const layout = layoutNocForest([
    node("core", [node("a"), node("b"), node("c")]),
  ])
  const core = box(layout, "core")
  const children = ["a", "b", "c"].map((id) => box(layout, id))
  assert.ok(core)
  for (const child of children) {
    assert.ok(child)
    assert.ok(child.y > core.y)
    assert.equal(child.y, children[0].y)
  }
  const midpoint =
    (centerX(children[0]) + centerX(children[2])) / 2
  assert.equal(centerX(core), midpoint)
  const childEdges = layout.edges.filter((edge) => edge.fromId === "core")
  assert.deepEqual(
    childEdges.map((edge) => edge.toId),
    ["a", "b", "c"]
  )
  for (const edge of childEdges) {
    const child = box(layout, edge.toId)
    assert.equal(edge.x1, centerX(core))
    assert.equal(edge.y1, core.y + core.height)
    assert.equal(edge.x2, centerX(child))
    assert.equal(edge.y2, child.y)
  }
})

test("varias ramas conservan solo las relaciones padre/hijo", () => {
  const layout = layoutNocForest([
    node("malagueno", [node("powerbox")]),
    node("rio", [node("as")]),
  ])
  assert.equal(box(layout, "malagueno").y, box(layout, "rio").y)
  assert.ok(box(layout, "malagueno").x < box(layout, "rio").x)
  const pairs = layout.edges
    .filter((edge) => edge.fromId !== NOC_ANCHOR_ID)
    .map((edge) => `${edge.fromId}->${edge.toId}`)
  assert.deepEqual(pairs, ["malagueno->powerbox", "rio->as"])
  assert.equal(
    layout.edges.filter((edge) => edge.fromId === NOC_ANCHOR_ID).length,
    2
  )
})

test("ramas de distinta profundidad no comparten la hoja profunda", () => {
  const layout = layoutNocForest([
    node("core", [node("powerbox", [node("as5")]), node("leaf")]),
  ])
  const powerbox = box(layout, "powerbox")
  const leaf = box(layout, "leaf")
  const as5 = box(layout, "as5")
  assert.equal(leaf.y, powerbox.y)
  assert.ok(as5.y > powerbox.y)
  assert.ok(as5.y > leaf.y)
})

test("un árbol ancho es más ancho y uno profundo es más alto", () => {
  const narrow = layoutNocForest([node("core", [node("a")])])
  const wide = layoutNocForest([
    node("core", [node("a"), node("b"), node("c"), node("d"), node("e"), node("f")]),
  ])
  const shallow = layoutNocForest([node("core")])
  let deepNode = node("n6")
  for (let index = 5; index >= 0; index -= 1) {
    deepNode = node(`n${index}`, [deepNode])
  }
  const deep = layoutNocForest([deepNode])
  assert.ok(wide.width > narrow.width)
  assert.ok(deep.height > shallow.height)
  assert.equal(box(wide, "a").width, NOC_CARD_WIDTH)
  assert.ok(NOC_CARD_WIDTH < 176)
})

test("un árbol ancho o profundo se escala para entrar en 1920x1080", () => {
  const wide = layoutNocForest([
    node(
      "core",
      Array.from({ length: 14 }, (_, index) => node(`child-${index}`))
    ),
  ])
  const wideScale = fitNocScale({
    viewportWidth: 1920,
    viewportHeight: 1080,
    layoutWidth: wide.width,
    layoutHeight: wide.height,
  })
  assert.ok(wideScale < 1)
  assert.ok(wide.width * wideScale <= 1920)

  let deepNode = node("n8")
  for (let index = 7; index >= 0; index -= 1) {
    deepNode = node(`n${index}`, [deepNode])
  }
  const deep = layoutNocForest([deepNode])
  const deepScale = fitNocScale({
    viewportWidth: 1920,
    viewportHeight: 1080,
    layoutWidth: deep.width,
    layoutHeight: deep.height,
  })
  assert.ok(deepScale < 1)
  assert.ok(deep.height * deepScale <= 1080)
})

test("el zoom manual no cambia cuando el árbol se actualiza", () => {
  const before = resolveNocViewportScale({
    zoom: 1.4,
    viewportWidth: 1920,
    viewportHeight: 1080,
    layoutWidth: 640,
    layoutHeight: 420,
  })
  const after = resolveNocViewportScale({
    zoom: 1.4,
    viewportWidth: 3840,
    viewportHeight: 2160,
    layoutWidth: 1800,
    layoutHeight: 900,
  })
  assert.equal(before, 1.4)
  assert.equal(after, 1.4)
  const tree = read("components/network/noc-topology-tree.tsx")
  assert.match(tree, /useState<NocZoom>\("fit"\)/)
  assert.doesNotMatch(tree, /useEffect\(\(\) => \{\s*setZoom/)
  assert.doesNotMatch(tree, /TX\/RX/)
  assert.match(tree, /ResizeObserver/)
})

test("las alarmas siguen pintando el nodo y la empresa sigue siendo el ancla", () => {
  const tree = read("components/network/noc-topology-tree.tsx")
  const screen = read("components/network/noc-monitor-screen.tsx")
  assert.match(tree, /ALARMA CRÍTICA/)
  assert.match(tree, /ADVERTENCIA/)
  assert.match(tree, /RED \/ EMPRESA/)
  assert.match(tree, /nodes=\{forest\.roots\}/)
  assert.match(screen, /Modo TV/)
  assert.match(screen, /fixed inset-0 z-\[80\]/)
  assert.match(screen, /onSelectDevice=\{setSelectedDeviceId\}/)
  assert.doesNotMatch(tree, /selectCuratedForestForCore/)
  assert.doesNotMatch(screen, /\/api\/network\/topology\/placements/)
})
