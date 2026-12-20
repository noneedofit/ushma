import { levelOf } from '../data/api'

export function readItem(key, fallback = null) {
  try {
    const v = localStorage.getItem(key)
    return v == null ? fallback : v
  } catch {
    return fallback
  }
}

export function writeItem(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // storage unavailable
  }
}

export function readJson(key, fallback = {}) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : fallback
  } catch {
    return fallback
  }
}

// Newest open alert by timestamp (handles ascending or descending API order).
export function newestOpen(alerts = []) {
  return alerts
    .filter((a) => a.status === 'open')
    .reduce((best, a) => (!best || Date.parse(a.ts) > Date.parse(best.ts) ? a : best), null)
}

// Alert level, but never calmer than the latest skin reading says.
export const tempLevel = (c) => (c == null ? 0 : c < 35 ? 3 : c < 36 ? 2 : c < 36.5 ? 1 : 0)
export const lastSkin = (readings = []) => readings.filter((r) => r.contact).at(-1)
export const visitOf = (id) => readJson(`ushma.notes.${id}`, {}).visitAt
export { levelOf }
