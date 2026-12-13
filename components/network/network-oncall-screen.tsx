"use client"

import { useCallback, useEffect, useMemo, useState } from "react"

import { NetworkSubnav } from "@/components/network/network-subnav"
import { Button } from "@/components/ui/button"

type DirectoryPerson = {
  id: string
  name: string
  email: string | null
  jobTitle: string
  systemRole: string
  employmentStatus: string
}

type Staff = {
  employeeId: string
  enabled: boolean
  canPrimary: boolean
  canSecondary: boolean
}

type Participant = { employeeId: string; role: "member" | "primary" | "secondary" }

type Assignment = {
  id: string
  mode: "individual" | "group" | "primary_secondary"
  recurrence: "once" | "weekly"
  startsAt: string
  endsAt: string | null
  weekdays: number[]
  coverageStartMinute: number | null
  coverageEndMinute: number | null
  escalationMinutes: number
  status: "active" | "finished"
  participants: Participant[]
}

type Override = {
  id: string
  assignmentId: string
  kind: "replacement" | "exception"
  replacedEmployeeId: string
  replacementEmployeeId: string | null
  startsAt: string
  endsAt: string
}

type HistoryEvent = {
  id: string
  event_type: string
  actor_id: string | null
  employee_id: string | null
  assignment_id: string | null
  alarm_id: string | null
  detail: unknown
  created_at: string
}

type CalendarEntry = {
  assignmentId: string
  startsAt: string
  endsAt: string
  mode: string
  slots: { employeeId: string; role: string; source: string }[]
}

type Payload = {
  canManage: boolean
  directory: DirectoryPerson[]
  staff: Staff[]
  assignments: Assignment[]
  overrides: Override[]
  events: HistoryEvent[]
  calendar: CalendarEntry[]
}

const TABS = ["personal", "planificacion", "calendario", "historial"] as const
const WEEKDAYS = [
  [1, "Lun"],
  [2, "Mar"],
  [3, "Mié"],
  [4, "Jue"],
  [5, "Vie"],
  [6, "Sáb"],
  [7, "Dom"],
] as const

function clock(minute: number | null) {
  if (minute == null) return ""
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`
}

function personName(directory: DirectoryPerson[], id: string) {
  return directory.find((person) => person.id === id)?.name ?? id
}

function weekRange(offset: number) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() + offset * 7)
  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  return { from: start.toISOString(), to: end.toISOString() }
}

export function NetworkOnCallScreen() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("personal")
  const [weekOffset, setWeekOffset] = useState(0)
  const range = useMemo(() => weekRange(weekOffset), [weekOffset])
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    const response = await fetch(`/api/network/v1/oncall?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`)
    const body = (await response.json()) as Payload & { message?: string; success?: boolean }
    if (!response.ok || body.success === false) {
      setError(body.message ?? "No se pudo cargar Guardias.")
      return
    }
    setData(body)
    setError(null)
  }, [range.from, range.to])

  useEffect(() => {
    void load().catch(() => setError("No se pudo cargar Guardias."))
  }, [load])

  const names = data?.directory ?? []
  const staffById = useMemo(() => new Map((data?.staff ?? []).map((member) => [member.employeeId, member])), [data])

  async function submit(url: string, method: string, payload: unknown) {
    setMessage(null)
    const response = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    })
    const body = (await response.json()) as { message?: string }
    if (!response.ok) {
      setMessage(body.message ?? "No se pudo guardar.")
      return
    }
    setMessage("Guardado.")
    await load()
  }

  return (
    <div className="space-y-6">
      <NetworkSubnav current="oncall" />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Guardias</h1>
        <p className="text-sm text-muted-foreground">
          Una planificación para toda la empresa. Define quién recibe las alarmas de Network.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {TABS.map((item) => (
          <Button key={item} type="button" variant={tab === item ? "default" : "outline"} onClick={() => setTab(item)}>
            {item === "personal" ? "Personal" : item === "planificacion" ? "Planificación" : item === "calendario" ? "Calendario" : "Historial"}
          </Button>
        ))}
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      {!data ? <p className="text-sm text-muted-foreground">Cargando…</p> : null}
      {data && tab === "personal" ? (
        <section className="space-y-3">
          {data.directory.length === 0 ? <p className="text-sm text-muted-foreground">No hay personal para administrar.</p> : null}
          {data.directory.map((person) => {
            const staff = staffById.get(person.id)
            return (
              <form
                key={person.id}
                className="grid gap-3 rounded-md border p-3 md:grid-cols-[1fr_auto_auto_auto]"
                onSubmit={(event) => {
                  event.preventDefault()
                  const form = new FormData(event.currentTarget)
                  void submit("/api/network/v1/oncall/staff", "PUT", {
                    employeeId: person.id,
                    enabled: form.get("enabled") === "on",
                    canPrimary: form.get("canPrimary") === "on",
                    canSecondary: form.get("canSecondary") === "on",
                  })
                }}
              >
                <div>
                  <p className="font-medium">{person.name}</p>
                  <p className="text-sm text-muted-foreground">{person.jobTitle} · {person.email ?? "Sin correo"} · {person.employmentStatus}</p>
                </div>
                <label className="text-sm"><input name="enabled" type="checkbox" defaultChecked={staff?.enabled ?? false} disabled={!data.canManage} /> Habilitada</label>
                <label className="text-sm"><input name="canPrimary" type="checkbox" defaultChecked={staff?.canPrimary ?? false} disabled={!data.canManage} /> Principal</label>
                <label className="text-sm"><input name="canSecondary" type="checkbox" defaultChecked={staff?.canSecondary ?? false} disabled={!data.canManage} /> Secundaria</label>
                {data.canManage ? <Button type="submit">Guardar</Button> : null}
              </form>
            )
          })}
          {!data.canManage ? <OwnAssignments assignments={data.assignments} directory={names} /> : null}
        </section>
      ) : null}
      {data && tab === "planificacion" ? (
        <section className="space-y-4">
          {data.canManage ? <AssignmentForm directory={data.directory} onSubmit={(payload) => submit("/api/network/v1/oncall/assignments", "POST", payload)} /> : null}
          {data.assignments.map((assignment) => (
            <article key={assignment.id} className="space-y-2 rounded-md border p-3">
              <p className="font-medium">{assignment.mode} · {assignment.recurrence} · {assignment.status}</p>
              <p className="text-sm text-muted-foreground">
                {assignment.startsAt} → {assignment.endsAt ?? "hasta finalizar"} · {clock(assignment.coverageStartMinute)}–{clock(assignment.coverageEndMinute)} · escala {assignment.escalationMinutes} min
              </p>
              <p className="text-sm">
                {assignment.participants.map((participant) => `${personName(names, participant.employeeId)} (${participant.role})`).join(", ")}
              </p>
              {data.canManage && assignment.status === "active" ? (
                <Button type="button" variant="outline" onClick={() => void submit(`/api/network/v1/oncall/assignments/${assignment.id}`, "POST", { action: "finish" })}>
                  Finalizar
                </Button>
              ) : null}
            </article>
          ))}
          {data.canManage ? <OverrideForm assignments={data.assignments} directory={data.directory} onSubmit={(payload) => submit("/api/network/v1/oncall/overrides", "POST", payload)} /> : null}
          {data.overrides.map((override) => (
            <p key={override.id} className="text-sm">
              {override.kind}: {personName(names, override.replacedEmployeeId)} → {override.replacementEmployeeId ? personName(names, override.replacementEmployeeId) : "sin reemplazo"} · {override.startsAt} → {override.endsAt}
            </p>
          ))}
        </section>
      ) : null}
      {data && tab === "calendario" ? (
        <section className="space-y-3">
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setWeekOffset((current) => current - 1)}>Período anterior</Button>
            <Button type="button" variant="outline" onClick={() => setWeekOffset((current) => current + 1)}>Período siguiente</Button>
          </div>
          {data.calendar.length === 0 ? <p className="text-sm text-muted-foreground">No hay guardias en el período.</p> : null}
          {data.calendar.map((entry) => (
            <article key={`${entry.assignmentId}-${entry.startsAt}`} className="rounded-md border p-3 text-sm">
              <p className="font-medium">{entry.startsAt} → {entry.endsAt}</p>
              <p>{entry.slots.map((slot) => `${personName(names, slot.employeeId)} (${slot.role}, ${slot.source})`).join(", ") || "Sin cobertura"}</p>
            </article>
          ))}
        </section>
      ) : null}
      {data && tab === "historial" ? (
        <section className="space-y-2">
          {data.events.length === 0 ? <p className="text-sm text-muted-foreground">No hay movimientos.</p> : null}
          {data.events.map((event) => (
            <article key={event.id} className="rounded-md border p-3 text-sm">
              <p className="font-medium">{event.event_type}</p>
              <p className="text-muted-foreground">{event.created_at} · actor {event.actor_id ?? "sistema"} · persona {event.employee_id ?? "—"}</p>
              <p>{JSON.stringify(event.detail)}</p>
            </article>
          ))}
        </section>
      ) : null}
    </div>
  )
}

function OwnAssignments({ assignments, directory }: { assignments: Assignment[]; directory: DirectoryPerson[] }) {
  if (assignments.length === 0) return <p className="text-sm text-muted-foreground">No tenés asignaciones de guardia.</p>
  return (
    <div className="space-y-2">
      {assignments.map((assignment) => (
        <p key={assignment.id} className="text-sm">
          {assignment.mode} · {assignment.participants.map((participant) => personName(directory, participant.employeeId)).join(", ")}
        </p>
      ))}
    </div>
  )
}

function AssignmentForm({
  directory,
  onSubmit,
}: {
  directory: DirectoryPerson[]
  onSubmit: (payload: unknown) => Promise<void>
}) {
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5])
  return (
    <form
      className="grid gap-3 rounded-md border p-3"
      onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const mode = String(form.get("mode"))
        const primary = String(form.get("primary") ?? "")
        const secondary = String(form.get("secondary") ?? "")
        const member = String(form.get("member") ?? "")
        const participants = mode === "primary_secondary"
          ? [{ employeeId: primary, role: "primary" }, { employeeId: secondary, role: "secondary" }]
          : mode === "individual"
            ? [{ employeeId: primary, role: "member" }]
            : member.split(",").map((id) => id.trim()).filter(Boolean).map((employeeId) => ({ employeeId, role: "member" }))
        void onSubmit({
          mode,
          recurrence: form.get("recurrence"),
          startsAt: new Date(String(form.get("startsAt"))).toISOString(),
          endsAt: form.get("endsAt") ? new Date(String(form.get("endsAt"))).toISOString() : null,
          weekdays,
          coverageStart: form.get("coverageStart"),
          coverageEnd: form.get("coverageEnd"),
          escalationMinutes: Number(form.get("escalationMinutes") || 5),
          participants,
        })
      }}
    >
      <p className="font-medium">Nueva asignación</p>
      <select name="mode" className="rounded-md border bg-background px-2 py-1" defaultValue="individual">
        <option value="individual">Individual</option>
        <option value="group">Grupal</option>
        <option value="primary_secondary">Principal y secundaria</option>
      </select>
      <select name="recurrence" className="rounded-md border bg-background px-2 py-1" defaultValue="weekly">
        <option value="weekly">Semanal</option>
        <option value="once">Puntual</option>
      </select>
      <input name="startsAt" type="datetime-local" required className="rounded-md border bg-background px-2 py-1" />
      <input name="endsAt" type="datetime-local" className="rounded-md border bg-background px-2 py-1" />
      <div className="flex flex-wrap gap-2 text-sm">
        {WEEKDAYS.map(([day, label]) => (
          <label key={day}>
            <input
              type="checkbox"
              checked={weekdays.includes(day)}
              onChange={(event) => {
                setWeekdays((current) => event.target.checked ? [...current, day] : current.filter((item) => item !== day))
              }}
            /> {label}
          </label>
        ))}
      </div>
      <input name="coverageStart" placeholder="08:00" className="rounded-md border bg-background px-2 py-1" />
      <input name="coverageEnd" placeholder="18:00" className="rounded-md border bg-background px-2 py-1" />
      <input name="escalationMinutes" type="number" min={1} defaultValue={5} className="rounded-md border bg-background px-2 py-1" />
      <select name="primary" className="rounded-md border bg-background px-2 py-1">
        <option value="">Principal</option>
        {directory.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
      <select name="secondary" className="rounded-md border bg-background px-2 py-1">
        <option value="">Secundaria</option>
        {directory.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
      <input name="member" placeholder="Ids separados por coma para individual o grupal" className="rounded-md border bg-background px-2 py-1" />
      <Button type="submit">Crear asignación</Button>
    </form>
  )
}

function OverrideForm({
  assignments,
  directory,
  onSubmit,
}: {
  assignments: Assignment[]
  directory: DirectoryPerson[]
  onSubmit: (payload: unknown) => Promise<void>
}) {
  return (
    <form
      className="grid gap-3 rounded-md border p-3"
      onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        void onSubmit({
          assignmentId: form.get("assignmentId"),
          kind: form.get("kind"),
          replacedEmployeeId: form.get("replacedEmployeeId"),
          replacementEmployeeId: form.get("replacementEmployeeId") || null,
          startsAt: new Date(String(form.get("startsAt"))).toISOString(),
          endsAt: new Date(String(form.get("endsAt"))).toISOString(),
          reason: form.get("reason") || null,
        })
      }}
    >
      <p className="font-medium">Reemplazo o excepción</p>
      <select name="assignmentId" required className="rounded-md border bg-background px-2 py-1">
        {assignments.filter((assignment) => assignment.status === "active").map((assignment) => (
          <option key={assignment.id} value={assignment.id}>{assignment.mode} · {assignment.startsAt}</option>
        ))}
      </select>
      <select name="kind" className="rounded-md border bg-background px-2 py-1" defaultValue="replacement">
        <option value="replacement">Reemplazo</option>
        <option value="exception">Excepción</option>
      </select>
      <select name="replacedEmployeeId" required className="rounded-md border bg-background px-2 py-1">
        {directory.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
      <select name="replacementEmployeeId" className="rounded-md border bg-background px-2 py-1">
        <option value="">Sin reemplazante</option>
        {directory.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
      <input name="startsAt" type="datetime-local" required className="rounded-md border bg-background px-2 py-1" />
      <input name="endsAt" type="datetime-local" required className="rounded-md border bg-background px-2 py-1" />
      <input name="reason" placeholder="Motivo opcional" className="rounded-md border bg-background px-2 py-1" />
      <Button type="submit">Cargar cambio</Button>
    </form>
  )
}
