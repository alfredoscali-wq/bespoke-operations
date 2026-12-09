"use client"

import { useEffect, useMemo, useRef, useState } from "react"

import type { NocAlarmOverlay } from "@/lib/network/noc/alarm-visual"
import {
  layoutNocForest,
  resolveNocViewportScale,
  stepNocScale,
  type NocZoom,
} from "@/lib/network/noc/layout"
import type { NocHealthState, NocTopologyForest, NocTopologyNode } from "@/lib/network/noc/types"
import { cn } from "@/lib/utils"

export type { NocAlarmOverlay }

function healthClass(health: NocHealthState | null): string {
  if (health === "online") return "border-emerald-500/70 bg-emerald-500/10"
  if (health === "attention") return "border-amber-500/70 bg-amber-500/10"
  if (health === "offline") return "border-red-500/70 bg-red-500/10"
  return "border-border bg-background"
}

function overlayClass(overlay: NocAlarmOverlay | undefined): string | null {
  if (overlay?.severity === "critical") {
    return "border-red-600 bg-red-600/20 ring-2 ring-red-600/80"
  }
  if (overlay?.severity === "warning") {
    return "border-amber-500 bg-amber-400/20 ring-2 ring-amber-500/70"
  }
  return null
}

function healthDotClass(health: NocHealthState | null): string {
  if (health === "online") return "bg-emerald-500"
  if (health === "attention") return "bg-amber-500"
  if (health === "offline") return "bg-red-500"
  return "bg-slate-400"
}

function healthLabel(health: NocHealthState | null): string {
  if (health === "online") return "Online"
  if (health === "attention") return "Atención"
  if (health === "offline") return "Offline"
  return "Sin estado"
}

function NocNodeCard({
  node,
  overlay,
  selected,
  onSelect,
}: {
  node: NocTopologyNode
  overlay?: NocAlarmOverlay
  selected?: boolean
  onSelect?: (deviceId: string) => void
}) {
  const showIp = Boolean(node.ipAddress) && node.ipAddress !== node.label
  const visual = overlayClass(overlay) ?? healthClass(node.health)
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect?.(node.deviceId)}
      className={cn(
        "flex h-full w-full flex-col justify-between rounded-md border px-2 py-1.5 text-center",
        visual,
        overlay?.isNew && overlay.severity === "critical" && "noc-alarm-pulse",
        selected && "ring-2 ring-foreground/30 ring-offset-1 ring-offset-background"
      )}
    >
      <span className="line-clamp-2 text-sm font-semibold leading-tight">
        {node.label}
      </span>
      <span className="truncate text-[11px] leading-tight text-muted-foreground">
        {showIp ? node.ipAddress : "Sin IP"}
      </span>
      <span className="flex items-center justify-center gap-1.5 text-[11px] font-medium leading-none">
        <span
          className={cn(
            "inline-block size-2.5 shrink-0 rounded-full",
            healthDotClass(node.health)
          )}
        />
        {healthLabel(node.health)}
      </span>
      {overlay ? (
        <span
          className={cn(
            "text-[10px] font-semibold uppercase tracking-wide",
            overlay.severity === "critical" ? "text-red-700" : "text-amber-700"
          )}
        >
          {overlay.severity === "critical" ? "ALARMA CRÍTICA" : "ADVERTENCIA"}
          {overlay.isNew ? (
            <span className="noc-nueva-badge ml-1 rounded bg-red-600 px-1 py-px text-[9px] text-white">
              NUEVA
            </span>
          ) : null}
        </span>
      ) : (
        <span className="text-[10px] leading-none text-transparent" aria-hidden>
          estado
        </span>
      )}
    </button>
  )
}

function ZoomControls({
  onZoomIn,
  onZoomOut,
  onFit,
}: {
  onZoomIn: () => void
  onZoomOut: () => void
  onFit: () => void
}) {
  const buttonClass =
    "h-8 min-w-8 rounded-md border bg-background/95 px-2 text-sm font-semibold shadow-sm hover:bg-muted"
  return (
    <div className="absolute right-3 bottom-3 z-10 flex items-center gap-1">
      <button type="button" className={buttonClass} onClick={onZoomIn} aria-label="Acercar">
        +
      </button>
      <button type="button" className={buttonClass} onClick={onZoomOut} aria-label="Alejar">
        −
      </button>
      <button type="button" className={buttonClass} onClick={onFit}>
        Ajustar
      </button>
    </div>
  )
}

export function NocTopologyTree({
  forest,
  alarmByDeviceId,
  selectedDeviceId,
  onSelectDevice,
}: {
  forest: NocTopologyForest
  alarmByDeviceId?: ReadonlyMap<string, NocAlarmOverlay>
  selectedDeviceId?: string | null
  onSelectDevice?: (deviceId: string) => void
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState<NocZoom>("fit")
  const layout = useMemo(() => layoutNocForest(forest.roots), [forest])
  const nodesById = useMemo(() => {
    const map = new Map<string, NocTopologyNode>()
    const walk = (nodes: readonly NocTopologyNode[]) => {
      for (const node of nodes) {
        map.set(node.deviceId, node)
        walk(node.children)
      }
    }
    walk(forest.roots)
    return map
  }, [forest])
  const scale = resolveNocViewportScale({
    zoom,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    layoutWidth: layout.width,
    layoutHeight: layout.height,
  })

  useEffect(() => {
    const element = viewportRef.current
    if (!element) return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect) return
      const width = Math.round(rect.width)
      const height = Math.round(rect.height)
      setViewport((current) =>
        current.width === width && current.height === height
          ? current
          : { width, height }
      )
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const fitted = resolveNocViewportScale({
    zoom: "fit",
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    layoutWidth: layout.width,
    layoutHeight: layout.height,
  })

  return (
    <div className="relative h-full min-h-[24rem] w-full">
    <div
      ref={viewportRef}
      className="h-full w-full overflow-auto"
      aria-label="Topología global NOC"
    >
      {forest.roots.length === 0 ? (
        <p className="p-8 text-center text-sm text-muted-foreground">
          Todavía no hay una topología curada
        </p>
      ) : (
      <div className="flex min-h-full min-w-full items-center justify-center">
      <div style={{ width: layout.width * scale, height: layout.height * scale }}>
        <div
          className="relative"
          style={{
            width: layout.width,
            height: layout.height,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        >
          <svg
            className="pointer-events-none absolute top-0 left-0 text-slate-400"
            width={layout.width}
            height={layout.height}
            aria-hidden
          >
            {layout.edges.map((edge) => (
              <line
                key={`${edge.fromId}-${edge.toId}`}
                x1={edge.x1}
                y1={edge.y1}
                x2={edge.x2}
                y2={edge.y2}
                stroke="currentColor"
                strokeWidth={1.5}
              />
            ))}
          </svg>
          <div
            className="absolute flex items-center justify-center rounded-md border-2 border-foreground/25 bg-muted/50 text-sm font-semibold tracking-wide"
            style={{
              left: layout.anchor.x,
              top: layout.anchor.y,
              width: layout.anchor.width,
              height: layout.anchor.height,
            }}
          >
            RED / EMPRESA
          </div>
          <NocPlacedNodes
            nodes={forest.roots}
            nodesById={nodesById}
            layout={layout}
            alarmByDeviceId={alarmByDeviceId}
            selectedDeviceId={selectedDeviceId}
            onSelectDevice={onSelectDevice}
          />
        </div>
      </div>
      </div>
      )}
    </div>
      {forest.roots.length > 0 ? (
      <ZoomControls
        onZoomIn={() =>
          setZoom((current) =>
            stepNocScale(typeof current === "number" ? current : fitted, "in")
          )
        }
        onZoomOut={() =>
          setZoom((current) =>
            stepNocScale(typeof current === "number" ? current : fitted, "out")
          )
        }
        onFit={() => setZoom("fit")}
      />
      ) : null}
    </div>
  )
}

function NocPlacedNodes({
  nodes,
  nodesById,
  layout,
  alarmByDeviceId,
  selectedDeviceId,
  onSelectDevice,
}: {
  nodes: readonly NocTopologyNode[]
  nodesById: ReadonlyMap<string, NocTopologyNode>
  layout: ReturnType<typeof layoutNocForest>
  alarmByDeviceId?: ReadonlyMap<string, NocAlarmOverlay>
  selectedDeviceId?: string | null
  onSelectDevice?: (deviceId: string) => void
}) {
  const boxes = new Map(layout.nodes.map((box) => [box.id, box]))
  return (
    <>
      {nodes.map((listed) => {
        const node = nodesById.get(listed.deviceId)
        const box = boxes.get(listed.deviceId)
        if (!node || !box) return null
        return (
          <div
            key={node.deviceId}
            className="absolute"
            style={{
              left: box.x,
              top: box.y,
              width: box.width,
              height: box.height,
            }}
          >
            <NocNodeCard
              node={node}
              overlay={alarmByDeviceId?.get(node.deviceId)}
              selected={selectedDeviceId === node.deviceId}
              onSelect={onSelectDevice}
            />
          </div>
        )
      })}
      {nodes.map((node) => (
        <NocPlacedNodes
          key={`${node.deviceId}-children`}
          nodes={node.children}
          nodesById={nodesById}
          layout={layout}
          alarmByDeviceId={alarmByDeviceId}
          selectedDeviceId={selectedDeviceId}
          onSelectDevice={onSelectDevice}
        />
      ))}
    </>
  )
}
