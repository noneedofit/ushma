// One door to the data. With VITE_API_URL set it calls PC2's API Gateway;
// without it, the in-browser mock with the same shapes. On the live site a
// visitor can also switch to the mock (demo mode) to see an alert unfold.
import * as mock from './mock'

const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
export const hasApi = Boolean(BASE)
let demoMode = !hasApi

export const RANK = { coach: 1, asha: 2, referral: 3 }

async function call(path, opts) {
  const res = await fetch(BASE + path, opts)
  if (!res.ok) throw new Error(`${opts?.method || 'GET'} ${path}: ${res.status}`)
  return res.json()
}

function normalize(b) {
  return {
    ...b,
    weightKg: Number(b.weightKg),
    dayOfLife: Number(b.dayOfLife),
    minTempC: b.minTempC == null ? null : Number(b.minTempC),
    coldNight: Boolean(b.coldNight),
    latestReading: b.latestReading ?? null,
    openAlerts: b.openAlerts ?? [],
    readings: b.readings ?? [],
    alerts: b.alerts ?? [],
  }
}

export async function listBabies() {
  const data = !demoMode ? await call('/babies') : mock.list()
  return (Array.isArray(data) ? data : data.babies ?? []).map(normalize)
}

export async function getBaby(id) {
  if (!demoMode) return normalize(await call(`/babies/${encodeURIComponent(id)}`))
  const b = mock.get(id)
  if (!b) throw new Error(`GET /babies/${id}: 404`)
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
  localStorage.removeItem('ushma.notes.B01')
}

// Highest open level, or 0.
export const levelOf = (alerts) =>
  Math.max(0, ...alerts.filter((a) => a.status === 'open').map((a) => RANK[a.level] ?? 0))
