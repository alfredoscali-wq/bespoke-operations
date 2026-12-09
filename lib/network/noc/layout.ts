import type { NocTopologyNode } from "@/lib/network/noc/types"

export const NOC_CARD_WIDTH = 148
export const NOC_CARD_HEIGHT = 92
export const NOC_H_GAP = 18
export const NOC_V_GAP = 48
export const NOC_ANCHOR_WIDTH = 168
export const NOC_ANCHOR_HEIGHT = 36
export const NOC_ANCHOR_ID = "__noc_empresa__"
export const NOC_MIN_SCALE = 0.72
export const NOC_MAX_SCALE = 2.25
export const NOC_ZOOM_STEP = 1.15

export type NocLayoutBox = {
  id: string
  x: number
  y: number
  width: number
  height: number
}

export type NocLayoutEdge = {
  fromId: string
  toId: string
  x1: number
  y1: number
  x2: number
  y2: number
}

export type NocTreeLayout = {
  width: number
  height: number
  anchor: NocLayoutBox
  nodes: NocLayoutBox[]
  edges: NocLayoutEdge[]
}

export type NocZoom = "fit" | number

function subtreeWidth(
  node: NocTopologyNode,
  cache: Map<string, number>
): number {
  const cached = cache.get(node.deviceId)
  if (cached != null) return cached
  if (node.children.length === 0) {
    cache.set(node.deviceId, NOC_CARD_WIDTH)
    return NOC_CARD_WIDTH
  }
  let width = 0
  for (let index = 0; index < node.children.length; index += 1) {
    if (index > 0) width += NOC_H_GAP
    width += subtreeWidth(node.children[index], cache)
  }
  const result = Math.max(NOC_CARD_WIDTH, width)
  cache.set(node.deviceId, result)
  return result
}

function placeNode(
  node: NocTopologyNode,
  left: number,
  top: number,
  widths: Map<string, number>,
  nodes: NocLayoutBox[],
  edges: NocLayoutEdge[]
) {
  const subtree = widths.get(node.deviceId) ?? NOC_CARD_WIDTH
  const x = left + (subtree - NOC_CARD_WIDTH) / 2
  const y = top
  nodes.push({
    id: node.deviceId,
    x,
    y,
    width: NOC_CARD_WIDTH,
    height: NOC_CARD_HEIGHT,
  })
  if (node.children.length === 0) return

  let childrenWidth = 0
  for (let index = 0; index < node.children.length; index += 1) {
    if (index > 0) childrenWidth += NOC_H_GAP
    childrenWidth += widths.get(node.children[index].deviceId) ?? NOC_CARD_WIDTH
  }
  let cursor = left + (subtree - childrenWidth) / 2
  const childTop = top + NOC_CARD_HEIGHT + NOC_V_GAP
  for (const child of node.children) {
    const childSubtree = widths.get(child.deviceId) ?? NOC_CARD_WIDTH
    const childX = cursor + (childSubtree - NOC_CARD_WIDTH) / 2
    edges.push({
      fromId: node.deviceId,
      toId: child.deviceId,
      x1: x + NOC_CARD_WIDTH / 2,
      y1: y + NOC_CARD_HEIGHT,
      x2: childX + NOC_CARD_WIDTH / 2,
      y2: childTop,
    })
    placeNode(child, cursor, childTop, widths, nodes, edges)
    cursor += childSubtree + NOC_H_GAP
  }
}

/**
 * Top-down tidy layout. Parent/child edges follow the forest exactly.
 * Card centers connect; subtree width is the width of its descendants.
 */
export function layoutNocForest(
  roots: readonly NocTopologyNode[]
): NocTreeLayout {
  const widths = new Map<string, number>()
  for (const root of roots) subtreeWidth(root, widths)

  let forestWidth = 0
  for (let index = 0; index < roots.length; index += 1) {
    if (index > 0) forestWidth += NOC_H_GAP
    forestWidth += widths.get(roots[index].deviceId) ?? NOC_CARD_WIDTH
  }
  const width = Math.max(forestWidth, NOC_ANCHOR_WIDTH, 1)
  const anchor: NocLayoutBox = {
    id: NOC_ANCHOR_ID,
    x: (width - NOC_ANCHOR_WIDTH) / 2,
    y: 0,
    width: NOC_ANCHOR_WIDTH,
    height: NOC_ANCHOR_HEIGHT,
  }
  const nodes: NocLayoutBox[] = []
  const edges: NocLayoutEdge[] = []
  let cursor = (width - forestWidth) / 2
  const rootTop = NOC_ANCHOR_HEIGHT + NOC_V_GAP
  for (const root of roots) {
    const rootSubtree = widths.get(root.deviceId) ?? NOC_CARD_WIDTH
    const rootX = cursor + (rootSubtree - NOC_CARD_WIDTH) / 2
    edges.push({
      fromId: NOC_ANCHOR_ID,
      toId: root.deviceId,
      x1: anchor.x + anchor.width / 2,
      y1: anchor.height,
      x2: rootX + NOC_CARD_WIDTH / 2,
      y2: rootTop,
    })
    placeNode(root, cursor, rootTop, widths, nodes, edges)
    cursor += rootSubtree + NOC_H_GAP
  }

  const bottom = nodes.reduce(
    (max, node) => Math.max(max, node.y + node.height),
    anchor.height
  )
  return {
    width,
    height: Math.max(bottom, anchor.height),
    anchor,
    nodes,
    edges,
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function fitNocScale(input: {
  viewportWidth: number
  viewportHeight: number
  layoutWidth: number
  layoutHeight: number
}): number {
  if (input.layoutWidth <= 0 || input.layoutHeight <= 0) return 1
  const pad = 28
  const availableWidth = Math.max(input.viewportWidth - pad, 1)
  const availableHeight = Math.max(input.viewportHeight - pad, 1)
  return clamp(
    Math.min(
      availableWidth / input.layoutWidth,
      availableHeight / input.layoutHeight
    ),
    NOC_MIN_SCALE,
    NOC_MAX_SCALE
  )
}

export function stepNocScale(
  current: number,
  direction: "in" | "out"
): number {
  const next =
    direction === "in" ? current * NOC_ZOOM_STEP : current / NOC_ZOOM_STEP
  return clamp(next, NOC_MIN_SCALE, NOC_MAX_SCALE)
}

/**
 * Manual zoom is a number and ignores layout changes.
 * "fit" recomputes from the viewport.
 */
export function resolveNocViewportScale(input: {
  zoom: NocZoom
  viewportWidth: number
  viewportHeight: number
  layoutWidth: number
  layoutHeight: number
}): number {
  if (typeof input.zoom === "number") {
    return clamp(input.zoom, NOC_MIN_SCALE, NOC_MAX_SCALE)
  }
  if (input.viewportWidth < 8 || input.viewportHeight < 8) return 1
  return fitNocScale(input)
}
