"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"

import { NetworkSubnav } from "@/components/network/network-subnav"
import {
  deviceLabelForAlarm,
  NetworkAlarmEpisodeSummary,
} from "@/components/network/network-alarm-episode-summary"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  isActiveNetworkAlarmStatus,
  type NetworkAlarmDto,
} from "@/lib/network/alarms/contract"
import { formatNetworkTimestamp } from "@/lib/network/labels"
import {
  useNetworkAlarmMutations,
  useNetworkAlarmQuery,
  useNetworkAlarmsQuery,
} from "@/lib/network/react-query/use-network-alarms-query"
import { useNetworkDevicesQuery } from "@/lib/network/react-query/use-network-devices-query"
import type { NetworkDevice } from "@/lib/network/types"
import { cn } from "@/lib/utils"

function severityRank(severity: string): number {
  if (severity === "critical") return 0
  if (severity === "warning") return 1
  return 2
}

function sortActive(alarms: readonly NetworkAlarmDto[]): NetworkAlarmDto[] {
  return [...alarms].sort((left, right) => {
    const bySeverity = severityRank(left.severity) - severityRank(right.severity)
    if (bySeverity !== 0) return bySeverity
    return Date.parse(right.createdAt) - Date.parse(left.createdAt)
  })
}

function statusLabel(status: string): string {
  if (status === "open") return "Activa"
  if (status === "acknowledged") return "Reconocida"
  if (status === "resolved") return "Resuelta"
  return status
}

function Counter({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone?: "critical" | "warning" | "neutral"
}) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p
        className={cn(
          "mt-1 text-2xl font-semibold tabular-nums",
          tone === "critical" && "text-red-600",
          tone === "warning" && "text-amber-600"
        )}
      >
        {value}
      </p>
    </div>
  )
}

function AlarmCard({
  alarm,
  device,
  isNew,
  nowMs,
  busy,
  onView,
  onAcknowledge,
  onResolve,
}: {
  alarm: NetworkAlarmDto
  device: NetworkDevice | undefined
  isNew: boolean
  nowMs: number
  busy: boolean
  onView: () => void
  onAcknowledge: () => void
  onResolve: () => void
}) {
  const critical = alarm.severity === "critical"

  return (
    <article
      className={cn(
        "rounded-lg border px-4 py-3 shadow-sm",
        critical
          ? "border-red-500/70 bg-red-500/10"
          : "border-amber-500/70 bg-amber-500/10",
        isNew && "network-alarm-enter ring-2 ring-red-500/50"
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <NetworkAlarmEpisodeSummary alarm={alarm} device={device} nowMs={nowMs} />
        <div className="text-right text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          <p className={critical ? "text-red-700" : "text-amber-700"}>
            {critical ? "Crítica" : "Advertencia"}
          </p>
          <p>{statusLabel(alarm.status)}</p>
          {isNew ? (
            <p className="mt-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              NUEVA
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onView} disabled={busy}>
          Ver
        </Button>
        {alarm.status === "open" ? (
          <Button size="sm" variant="secondary" onClick={onAcknowledge} disabled={busy}>
            Reconocer
          </Button>
        ) : null}
        {isActiveNetworkAlarmStatus(alarm.status) ? (
          <Button size="sm" variant="destructive" onClick={onResolve} disabled={busy}>
            Resolver
          </Button>
        ) : null}
      </div>
    </article>
  )
}

export function NetworkAlarmsScreen() {
  const alarmsQuery = useNetworkAlarmsQuery()
  const devicesQuery = useNetworkDevicesQuery()
  const mutations = useNetworkAlarmMutations()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const knownIds = useRef<Set<string> | null>(null)
  const [newCriticalIds, setNewCriticalIds] = useState<Set<string>>(() => new Set())
  const detailQuery = useNetworkAlarmQuery(selectedId)

  const alarms = alarmsQuery.data ?? []
  const nowMs = alarmsQuery.dataUpdatedAt || Date.now()
  const devicesById = useMemo(() => {
    const map = new Map<string, NetworkDevice>()
    for (const device of devicesQuery.data ?? []) {
      map.set(device.id, device)
    }
    return map
  }, [devicesQuery.data])

  useEffect(() => {
    if (!alarmsQuery.data) return
    if (knownIds.current == null) {
      knownIds.current = new Set(alarms.map((alarm) => alarm.id))
      return
    }
    const incoming = new Set<string>()
    for (const alarm of alarms) {
      if (
        !knownIds.current.has(alarm.id) &&
        alarm.severity === "critical" &&
        alarm.status === "open"
      ) {
        incoming.add(alarm.id)
      }
      knownIds.current.add(alarm.id)
    }
    if (incoming.size === 0) return
    setNewCriticalIds((current) => {
      const next = new Set(current)
      for (const id of incoming) next.add(id)
      return next
    })
  }, [alarms, alarmsQuery.data])

  const active = useMemo(
    () =>
      sortActive(alarms.filter((alarm) => isActiveNetworkAlarmStatus(alarm.status))),
    [alarms]
  )
  const history = useMemo(
    () =>
      alarms
        .filter((alarm) => alarm.status === "resolved")
        .sort(
          (left, right) =>
            Date.parse(right.resolvedAt ?? right.createdAt) -
            Date.parse(left.resolvedAt ?? left.createdAt)
        ),
    [alarms]
  )

  const criticalActive = active.filter((alarm) => alarm.severity === "critical").length
  const warningActive = active.filter((alarm) => alarm.severity === "warning").length
  const acknowledged = active.filter((alarm) => alarm.status === "acknowledged").length

  const loadError =
    alarmsQuery.error instanceof Error
      ? alarmsQuery.error.message
      : alarmsQuery.error
        ? "No se pudieron cargar las alarmas"
        : null

  const busy = mutations.acknowledge.isPending || mutations.resolve.isPending

  async function runAction(action: "acknowledge" | "resolve", alarmId: string) {
    setActionError(null)
    try {
      if (action === "acknowledge") await mutations.acknowledge.mutateAsync(alarmId)
      if (action === "resolve") {
        await mutations.resolve.mutateAsync(alarmId)
        setSelectedId(null)
        setNewCriticalIds((current) => {
          if (!current.has(alarmId)) return current
          const next = new Set(current)
          next.delete(alarmId)
          return next
        })
      }
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "No se pudo completar la acción."
      )
    }
  }

  function openDetail(alarmId: string) {
    setSelectedId(alarmId)
    setNewCriticalIds((current) => {
      if (!current.has(alarmId)) return current
      const next = new Set(current)
      next.delete(alarmId)
      return next
    })
    void mutations.seen.mutateAsync(alarmId).catch(() => undefined)
  }

  const selectedAlarm = alarms.find((alarm) => alarm.id === selectedId) ?? null
  const detail = detailQuery.data ?? selectedAlarm
  const selectedDevice = detail ? devicesById.get(detail.deviceId) : undefined

  return (
    <div className="space-y-6">
      <style>{`
        @keyframes network-alarm-enter {
          from { opacity: 0; transform: translateY(-6px); }
          to { opacity: 1; transform: none; }
        }
        .network-alarm-enter {
          animation: network-alarm-enter 0.35s ease-out;
        }
      `}</style>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Alarmas</h1>
        <p className="text-sm text-muted-foreground">Estado operativo de la red</p>
        <NetworkSubnav current="alarms" />
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Counter label="🔴 Críticas activas" value={criticalActive} tone="critical" />
        <Counter label="🟡 Advertencias activas" value={warningActive} tone="warning" />
        <Counter label="Total activas" value={active.length} />
        <Counter label="Reconocidas" value={acknowledged} />
      </div>

      {loadError && !alarmsQuery.data ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3">
          <p className="text-sm text-destructive">No se pudieron cargar las alarmas</p>
          <Button
            className="mt-2"
            size="sm"
            variant="outline"
            onClick={() => void alarmsQuery.refetch()}
          >
            Reintentar
          </Button>
        </div>
      ) : null}

      {actionError ? <p className="text-sm text-destructive">{actionError}</p> : null}

      <Link
        href="/network/alarms/historial"
        className="flex items-center justify-between rounded-lg border bg-card px-4 py-3 transition-colors hover:bg-muted/40"
      >
        <span>
          <span className="block text-sm font-medium">Historial de alarmas</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Alarmas resueltas
          </span>
        </span>
        {alarmsQuery.data ? (
          <span className="text-lg font-semibold tabular-nums">{history.length}</span>
        ) : null}
      </Link>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-tight">Alarmas activas</h2>
        {alarmsQuery.isPending && !alarmsQuery.data ? (
          <div className="space-y-3">
            <div className="h-28 animate-pulse rounded-lg border bg-muted/40" />
            <div className="h-28 animate-pulse rounded-lg border bg-muted/40" />
          </div>
        ) : active.length === 0 ? (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-6 text-center">
            <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">
              No hay alarmas activas
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              La red no tiene incidentes abiertos en este momento.
            </p>
          </div>
        ) : (
          <div className="grid gap-3">
            {active.map((alarm) => (
              <AlarmCard
                key={alarm.id}
                alarm={alarm}
                device={devicesById.get(alarm.deviceId)}
                isNew={newCriticalIds.has(alarm.id)}
                nowMs={nowMs}
                busy={busy}
                onView={() => openDetail(alarm.id)}
                onAcknowledge={() => void runAction("acknowledge", alarm.id)}
                onResolve={() => void runAction("resolve", alarm.id)}
              />
            ))}
          </div>
        )}
      </section>

      <Dialog open={selectedId != null} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{detail ? "Episodio de alarma" : "Alarma"}</DialogTitle>
            <DialogDescription>
              {detail
                ? deviceLabelForAlarm(selectedDevice, detail.deviceId)
                : "Detalle de alarma"}
            </DialogDescription>
          </DialogHeader>
          {detail ? (
            <div className="space-y-3 text-sm">
              <NetworkAlarmEpisodeSummary
                alarm={detail}
                device={selectedDevice}
                nowMs={nowMs}
              />
              <p>
                <span className="text-muted-foreground">Severidad:</span>{" "}
                {detail.severity === "critical" ? "Crítica" : "Advertencia"}
              </p>
              <p>
                <span className="text-muted-foreground">Estado:</span> {statusLabel(detail.status)}
              </p>
              {detail.acknowledgedAt ? (
                <p className="text-xs text-muted-foreground">
                  Reconocida: {formatNetworkTimestamp(detail.acknowledgedAt)}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Cargando detalle…</p>
          )}
          <DialogFooter>
            {detail?.status === "open" ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void runAction("acknowledge", detail.id)}
              >
                Reconocer
              </Button>
            ) : null}
            {detail && isActiveNetworkAlarmStatus(detail.status) ? (
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => void runAction("resolve", detail.id)}
              >
                Resolver
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
