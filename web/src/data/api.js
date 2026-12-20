// One door to the data. With VITE_API_URL set it calls PC2's API Gateway;
// without it, the in-browser mock with the same shapes. On the live site a
// visitor can also switch to the mock (demo mode) to see an alert unfold.
import * as mock from './mock'

const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
export const hasApi = Boolean(BASE)
let demoMode = !hasApi

export const RANK = { coach: 1, asha: 2, referral: 3 }

async function call(path, opts) {
  const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined
  const res = await fetch(BASE + path, signal ? { ...opts, signal } : opts)
  if (!res.ok) {
    const err = new Error(`${opts?.method || 'GET'} ${path}: ${res.status}`)
    err.status = res.status
    throw err
  }
  return res.json()
}

function normNum(x) {
  return x == null ? x : Number(x)
}

function normReading(r) {
  if (!r) return null
  return { ...r, tempC: normNum(r.tempC), battery: normNum(r.battery) }
}

function normAlert(a) {
  return { ...a, tempC: normNum(a.tempC) }
}

function normalize(b) {
  return {
    ...b,
    weightKg: Number(b.weightKg),
    dayOfLife: Number(b.dayOfLife),
    minTempC: b.minTempC == null ? null : Number(b.minTempC),
    coldNight: Boolean(b.coldNight),
    latestReading: normReading(b.latestReading ?? null),
    openAlerts: (b.openAlerts ?? []).map(normAlert),
    readings: (b.readings ?? []).map(normReading),
    alerts: (b.alerts ?? []).map(normAlert),
  }
}

export async function listBabies() {
  const data = !demoMode ? await call('/babies') : mock.list()
  return (Array.isArray(data) ? data : data.babies ?? []).map(normalize)
}

export async function getBaby(id) {
  if (!demoMode) return normalize(await call(`/babies/${encodeURIComponent(id)}`))
  const b = mock.get(id)
  if (!b) {
    const err = new Error(`GET /babies/${id}: 404`)
    err.status = 404
    throw err
  }
  return normalize(b)
}

export async function ackAlerts(babyId, ts) {
  if (!demoMode) {
    return call(`/alerts/${encodeURIComponent(babyId)}/${encodeURIComponent(ts)}/ack`, { method: 'POST' })
  }
  return mock.ack(babyId, ts)
}

export const demo = {
  start() {
    demoMode = true
    mock.reset()
    forgetVisits()
    mock.startDemo()
  },
  // Back to AWS when there is one, else to the calm mock.
  stop() {
    mock.reset()
    forgetVisits()
    demoMode = !hasApi
  },
}

// Visits ticked during a demo must not leak into the next run or the live list.
function forgetVisits() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('ushma.notes.')) localStorage.removeItem(k)
    }
  } catch {
    // storage unavailable
  }
}

// Highest open level, or 0.
export const levelOf = (alerts) =>
  Math.max(0, ...alerts.filter((a) => a.status === 'open').map((a) => RANK[a.level] ?? 0))
