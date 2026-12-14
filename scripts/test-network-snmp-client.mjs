/**
 * SNMP client transport tests:
 * - local UDP mock (always)
 * - optional live OLT via env (never logs community)
 *
 * Live:
 *   NETWORK_SNMP_IT_HOST=10.100.105.100
 *   NETWORK_SNMP_IT_COMMUNITY=...
 *   NETWORK_SNMP_IT_OID=1.3.6.1.2.1.1.1.0   (optional)
 *   NETWORK_SNMP_IT_TIMEOUT_MS=3000         (optional)
 */
import assert from "node:assert/strict"
import dgram from "node:dgram"
import test from "node:test"

import {
  decodeSnmpV2cGetResponse,
  encodeSnmpV2cGetRequest,
  encodeSnmpV2cGetResponse,
  snmpValueAsString,
} from "../network-agent/src/connectors/snmp/ber.ts"
import { createUdpSnmpV2cClient } from "../network-agent/src/connectors/snmp/client.ts"
import { SNMP_SYS_DESCR } from "../network-agent/src/connectors/snmp/oids.ts"

const LIVE_HOST = process.env.NETWORK_SNMP_IT_HOST?.trim() || ""
const LIVE_COMMUNITY = process.env.NETWORK_SNMP_IT_COMMUNITY ?? ""
const LIVE_OID = process.env.NETWORK_SNMP_IT_OID?.trim() || SNMP_SYS_DESCR
const LIVE_TIMEOUT_MS = Number(process.env.NETWORK_SNMP_IT_TIMEOUT_MS ?? 3000)

test("BER GetRequest sysDescr coincide con el layout Net-SNMP (v2c)", () => {
  const encoded = encodeSnmpV2cGetRequest({
    community: "public",
    requestId: 1,
    oids: [SNMP_SYS_DESCR],
  })
  // 30 26 02 01 01 04 06 "public" a0 19 ... oid 1.3.6.1.2.1.1.1.0 NULL
  assert.equal(
    encoded.toString("hex"),
    "302602010104067075626c6963a019020101020100020100300e300c06082b060102010101000500"
  )
})

test("cliente UDP recibe GetResponse de un mock local (sysDescr)", async () => {
  const community = "bespoke_monitoring"
  const sysDescr = "V1600G1"
  const server = dgram.createSocket("udp4")
  const port = await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.bind(0, "127.0.0.1", () => {
      server.removeListener("error", reject)
      resolve(server.address().port)
    })
  })

  server.on("message", (msg, rinfo) => {
    const request = decodeSnmpV2cGetResponse(
      // decodeSnmpV2cGetResponse accepts GetRequest too (pdu 0xa0)
      msg
    )
    assert.equal(request.bindings[0]?.oid, SNMP_SYS_DESCR.replace(/^\./, "") || SNMP_SYS_DESCR)
    const response = encodeSnmpV2cGetResponse({
      community,
      requestId: request.requestId,
      bindings: [{ oid: SNMP_SYS_DESCR, value: sysDescr }],
    })
    server.send(response, rinfo.port, rinfo.address)
  })

  try {
    const client = createUdpSnmpV2cClient({
      host: "127.0.0.1",
      port,
      community,
      timeoutMs: 2000,
      retries: 0,
      sourceAddress: "127.0.0.1",
    })
    const rows = await client.get([SNMP_SYS_DESCR])
    assert.equal(snmpValueAsString(rows[0]?.value ?? { type: "null" }), sysDescr)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test("cliente UDP reintenta una vez ante timeout (como snmpget -r 1)", async () => {
  let hits = 0
  const community = "public"
  const server = dgram.createSocket("udp4")
  const port = await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.bind(0, "127.0.0.1", () => {
      server.removeListener("error", reject)
      resolve(server.address().port)
    })
  })

  server.on("message", (msg, rinfo) => {
    hits += 1
    if (hits === 1) return // drop first attempt
    const request = decodeSnmpV2cGetResponse(msg)
    const response = encodeSnmpV2cGetResponse({
      community,
      requestId: request.requestId,
      bindings: [{ oid: SNMP_SYS_DESCR, value: "V1600G1" }],
    })
    server.send(response, rinfo.port, rinfo.address)
  })

  try {
    const client = createUdpSnmpV2cClient({
      host: "127.0.0.1",
      port,
      community,
      timeoutMs: 200,
      retries: 1,
      sourceAddress: "127.0.0.1",
    })
    const rows = await client.get([SNMP_SYS_DESCR])
    assert.equal(snmpValueAsString(rows[0]?.value ?? { type: "null" }), "V1600G1")
    assert.equal(hits, 2)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test(
  "live OLT SNMPv2c sysDescr (opt-in por env; sin loguear community)",
  { skip: !LIVE_HOST || !LIVE_COMMUNITY },
  async () => {
    const client = createUdpSnmpV2cClient({
      host: LIVE_HOST,
      port: 161,
      community: LIVE_COMMUNITY,
      timeoutMs: Number.isFinite(LIVE_TIMEOUT_MS) ? LIVE_TIMEOUT_MS : 3000,
      retries: 1,
    })
    const rows = await client.get([LIVE_OID])
    const value = snmpValueAsString(rows[0]?.value ?? { type: "null" })
    assert.ok(value, `Sin valor SNMP desde ${LIVE_HOST} oid=${LIVE_OID}`)
    // Do not print community or full payload.
    assert.equal(typeof value, "string")
    assert.ok(value.length > 0)
  }
)

test(
  "live diagnostic job V-SOL (executeDiagnosticJob con config OLT; sin loguear community)",
  { skip: !LIVE_HOST || !LIVE_COMMUNITY },
  async () => {
    const { executeDiagnosticJob } = await import(
      "../network-agent/src/discovery/run-job.ts"
    )
    await executeDiagnosticJob({
      targetId: "it-olt-vsol",
      siteId: null,
      execution: {
        vendor: "vsol",
        host: LIVE_HOST,
        port: 161,
        protocol: "snmp",
        username: "public",
        password: LIVE_COMMUNITY,
      },
    })
  }
)
