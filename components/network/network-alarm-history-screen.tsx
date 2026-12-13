"use client"

import Link from "next/link"
import { useMemo } from "react"

import { NetworkAlarmEpisodeSummary } from "@/components/network/network-alarm-episode-summary"
import { NetworkSubnav } from "@/components/network/network-subnav"
import { Button } from "@/components/ui/button"
import { useNetworkAlarmsQuery } from "@/lib/network/react-query/use-network-alarms-query"
import { useNetworkDevicesQuery } from "@/lib/network/react-query/use-network-devices-query"
import type { NetworkDevice } from "@/lib/network/types"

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
        <p className="text-sm text-muted-foreground">
          Cada registro incluye la caída y la recuperación del mismo episodio.
        </p>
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
            <article
              key={alarm.id}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 shadow-sm"
            >
              <NetworkAlarmEpisodeSummary
                alarm={alarm}
                device={devicesById.get(alarm.deviceId)}
              />
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
