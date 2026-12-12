"use client"

import { useEffect, useId, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { topologyCoreLabel } from "@/lib/network/topology/hidden-cores"
import type { LocalTopologyCoreOption } from "@/lib/network/topology/local-view"
import { cn } from "@/lib/utils"

export function NetworkTopologyCoreSelect({
  cores,
  hiddenCores,
  activeCoreId,
  activeLabel,
  busy,
  error,
  onSelect,
  onHide,
  onRestore,
}: {
  cores: readonly LocalTopologyCoreOption[]
  hiddenCores: readonly LocalTopologyCoreOption[]
  activeCoreId: string | null
  activeLabel: string | null
  busy: boolean
  error: string | null
  onSelect: (coreId: string) => void
  onHide: (coreId: string) => Promise<void>
  onRestore: (coreId: string) => Promise<void>
}) {
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const [pending, setPending] = useState<LocalTopologyCoreOption | null>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("mousedown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const closedLabel =
    activeLabel?.trim() ||
    cores.find((core) => core.id === activeCoreId)?.hostname ||
    "Core"

  async function confirmHide() {
    if (!pending || busy) return
    try {
      await onHide(pending.id)
      setPending(null)
    } catch {
      // The parent keeps the message next to the selector and in this dialog.
    }
  }

  return (
    <div ref={rootRef} className="relative w-fit space-y-1 text-sm">
      <span className="text-muted-foreground">Core</span>
      <button
        type="button"
        className="flex h-9 min-w-64 items-center justify-between rounded-md border bg-background px-3 text-left"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="truncate">{closedLabel}</span>
      </button>
      {open ? (
        <div
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 w-80 rounded-md border bg-background p-1 shadow-md"
        >
          {cores.length === 0 ? (
            <p className="px-2 py-1.5 text-muted-foreground">
              No hay Core visibles.
            </p>
          ) : (
            cores.map((core) => {
              const label = topologyCoreLabel(core)
              const selected = core.id === activeCoreId
              return (
                <div
                  key={core.id}
                  className={cn(
                    "flex items-center gap-2 rounded-sm px-2 py-1",
                    selected && "bg-muted"
                  )}
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className="min-w-0 flex-1 truncate text-left"
                    onClick={() => {
                      onSelect(core.id)
                      setOpen(false)
                    }}
                  >
                    {label}
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={busy}
                    onClick={() => setPending(core)}
                  >
                    Ocultar
                  </Button>
                </div>
              )
            })
          )}
          <div className="mt-1 border-t pt-1">
            <button
              type="button"
              className="w-full rounded-sm px-2 py-1.5 text-left text-muted-foreground hover:bg-muted"
              onClick={() => setShowHidden((current) => !current)}
            >
              Equipos ocultos ({hiddenCores.length})
            </button>
            {showHidden ? (
              hiddenCores.length === 0 ? (
                <p className="px-2 py-1.5 text-muted-foreground">
                  No hay equipos ocultos.
                </p>
              ) : (
                hiddenCores.map((core) => (
                  <div
                    key={core.id}
                    className="flex items-center gap-2 px-2 py-1"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {topologyCoreLabel(core)}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={busy}
                      onClick={() => void onRestore(core.id)}
                    >
                      Restaurar
                    </Button>
                  </div>
                ))
              )
            ) : null}
          </div>
        </div>
      ) : null}
      {error ? <p className="text-destructive">{error}</p> : null}
      <Dialog
        open={pending != null}
        onOpenChange={(next) => {
          if (!next && !busy) setPending(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ocultar Core</DialogTitle>
            <DialogDescription>
              {pending
                ? `¿Ocultar ${topologyCoreLabel(pending)} del selector de Core? El equipo sigue en Discovery, el inventario y la topología. La ocultación vale para todos los usuarios.`
                : "¿Ocultar este Core del selector?"}
            </DialogDescription>
          </DialogHeader>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setPending(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy || pending == null}
              onClick={() => void confirmHide()}
            >
              Ocultar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
