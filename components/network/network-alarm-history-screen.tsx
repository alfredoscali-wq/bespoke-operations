"use client"

import Link from "next/link"
import { useMemo } from "react"

import { NetworkSubnav } from "@/components/network/network-subnav"
import { Button } from "@/components/ui/button"
import type { NetworkAlarmDto } from "@/lib/network/alarms/contract"
import { networkAlarmMttrMs } from "@/lib/network/alarms/metrics"
import {
  formatNetworkHistoryDuration,
  formatNetworkTimestamp,
} from "@/lib/network/labels"
import { useNetworkAlarmsQuery } from "@/lib/network/react-query/use-network-alarms-query"
import { useNetworkDevicesQuery } from "@/lib/network/react-query/use-network-devices-query"
import type { NetworkDevice } from "@/lib/network/types"
import { cn } from "@/lib/utils"

function deviceLabel(device: NetworkDevice | undefined, deviceId: string): string {
  if (!device) return deviceId
  return device.hostname?.trim() || device.managementIp?.trim() || deviceId
}

function severityLabel(severity: string): string {
  if (severity === "critical") return "Crítica"
  if (severity === "warning") return "Advertencia"
  return "Alarma"
}

function ResolvedAlarmCard({
  alarm,
  device,
}: {
  alarm: NetworkAlarmDto
  device: NetworkDevice | undefined
}) {
  const critical = alarm.severity === "critical"
  const name = deviceLabel(device, alarm.deviceId)
  const ip = device?.managementIp
  const showIp = Boolean(ip) && ip !== name
  const mttrMs = networkAlarmMttrMs(alarm)
  const duration = formatNetworkHistoryDuration(
    mttrMs == null ? null : Math.floor(mttrMs / 1000)
  )

  return (
    <article className="rounded-lg border bg-card px-4 py-3 shadow-sm">
      <div className="min-w-0 space-y-1">
        <p className="text-[11px] font-medium uppercase tracking-wide">
          <span className={cn(critical ? "text-red-700" : "text-amber-700")}>
            {severityLabel(alarm.severity)}
          </span>
          <span className="ml-2 text-muted-foreground">Resuelta</span>
        </p>
        <h3 className="text-base font-semibold">{alarm.title}</h3>
        <p className="text-sm font-medium">{name}</p>
        {showIp ? <p className="text-xs text-muted-foreground">{ip}</p> : null}
        <p className="text-sm text-muted-foreground">{alarm.message}</p>
      </div>
      <div className="mt-3 space-y-1 text-xs text-muted-foreground">
        <p>Creada: {formatNetworkTimestamp(alarm.createdAt)}</p>
        {alarm.resolvedAt ? (
          <p>Resuelta: {formatNetworkTimestamp(alarm.resolvedAt)}</p>
        ) : null}
        {duration !== "abierta" ? <p>Duración: {duration}</p> : null}
      </div>
    </article>
  )
}

export function NetworkAlarmHistoryScreen() {
  const alarmsQuery = useNetworkAlarmsQuery()
  const devicesQuery = useNetworkDevicesQuery()

  const devicesById = useMemo(() => {
    const map = new Map<string, NetworkDevice>()
    for (const device of devicesQuery.data ?? []) {
      map.set(device.id, device)
    }
    return map
  }, [devicesQuery.data])

  const history = useMemo(
    () =>
      (alarmsQuery.data ?? [])
        .filter((alarm) => alarm.status === "resolved")
        .sort(
          (left, right) =>
            Date.parse(right.resolvedAt ?? right.createdAt) -
            Date.parse(left.resolvedAt ?? left.createdAt)
        ),
    [alarmsQuery.data]
  )

  const loadError =
    alarmsQuery.error instanceof Error
      ? alarmsQuery.error.message
      : alarmsQuery.error
        ? "No se pudieron cargar las alarmas"
        : null

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <Link
          href="/network/alarms"
          className="inline-flex text-sm text-muted-foreground hover:text-foreground"
        >
          ← Volver a Alarmas
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Historial de alarmas</h1>
        <p className="text-sm text-muted-foreground">Alarmas resueltas</p>
        <NetworkSubnav current="alarms" />
      </header>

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
      ) : alarmsQuery.isPending && !alarmsQuery.data ? (
        <div className="space-y-3">
          <div className="h-28 animate-pulse rounded-lg border bg-muted/40" />
          <div className="h-28 animate-pulse rounded-lg border bg-muted/40" />
        </div>
      ) : history.length === 0 ? (
        <div className="rounded-lg border px-4 py-6 text-center">
          <p className="text-sm font-medium">No hay alarmas resueltas</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {history.map((alarm) => (
            <ResolvedAlarmCard
              key={alarm.id}
              alarm={alarm}
              device={devicesById.get(alarm.deviceId)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
