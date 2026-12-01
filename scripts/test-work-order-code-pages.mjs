/**
 * El código TSK-OT se calcula con todos los códigos de la empresa.
 * Una sola página de PostgREST reutiliza un número que ya existe.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import test from "node:test"

import { generateWorkOrderTaskCodeFromCodes } from "../lib/tasks/work-order.ts"

const root = resolve(import.meta.dirname, "..")

function read(relativePath) {
  return readFileSync(resolve(root, relativePath), "utf8")
}

test("una página incompleta propone un código que ya existe", () => {
  const visible = ["TSK-OT-001", "TSK-OT-1821"]
  const allCodes = [...visible, "TSK-OT-1822", "TSK-OT-1856"]
  const fromOnePage = generateWorkOrderTaskCodeFromCodes(visible)
  const fromAllCodes = generateWorkOrderTaskCodeFromCodes(allCodes)

  assert.equal(fromOnePage, "TSK-OT-1822")
  assert.equal(allCodes.includes(fromOnePage), true)
  assert.equal(fromAllCodes, "TSK-OT-1857")
})

test("la consulta de códigos recorre todas las páginas e incluye eliminadas", () => {
  const source = read("lib/supabase/tasks.queries.ts")
  const fn = source.slice(
    source.indexOf("export async function fetchOccupiedTaskCodesByPrefix("),
    source.indexOf("export async function findActiveTasksForProject(")
  )
  const createHook = read(
    "components/tareas/tasks-provider/hooks/use-tasks-create.ts"
  )

  assert.match(fn, /\.order\("code", \{ ascending: true \}\)/)
  assert.match(fn, /\.range\(from, from \+ OCCUPIED_TASK_CODE_PAGE_SIZE - 1\)/)
  assert.match(fn, /page\.length < OCCUPIED_TASK_CODE_PAGE_SIZE/)
  assert.doesNotMatch(fn, /deleted_at/)
  assert.match(createHook, /occupiedCodesResult\.error/)
  assert.doesNotMatch(
    createHook.slice(
      createHook.indexOf('payload.projectCode === "OT"'),
      createHook.indexOf("Enrich location")
    ),
    /occupiedCodesResult\.data \?\?/
  )
})
