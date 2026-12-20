// In-browser stand-in for PC2's API (backend/README.md on pc2-backend).
// Same response shapes, so switching to the real API is only VITE_API_URL.
// Used until the backend is deployed, and as the recording fallback.
import seed from './seed.json'

const COLD = { Bahraich: 4.2, Sitapur: 5.1, Hisar: 3.8, Churu: 6.0, Kullu: 1.5 }
const WARM = { Gorakhpur: 9.4, Muzaffarpur: 10.8, Gaya: 11.6, Purnia: 12.1, Bathinda: 8.9, Gwalior: 10.2, Dehradun: 9.1 }
const STEP = 10 * 60e3
const RANK = { coach: 1, asha: 2, referral: 3 }
const DEMO_BABY = 'B01'
const DEMO_TEMPS = [36.6, 36.4, 36.2, 36.0, 35.8, 35.6, 35.3, 35.1, 34.9, 34.8]

const iso = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')
const r1 = (x) => Math.round(x * 10) / 10

function rng(s) {
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}

let babies = {}
let demoTimer = null

function reading(b, t, tempC, extra = {}) {
  return { babyId: b.babyId, ts: iso(t), tempC: r1(tempC), contact: true, battery: 0, ...extra }
}

function init() {
  const now = Date.now()
  babies = {}
  seed.forEach((s, i) => {
    const rand = rng(i * 7919 + 13)
    const min = COLD[s.district] ?? WARM[s.district] ?? 10
    const b = { ...s, coldNight: min <= 8, minTempC: min, audioUrl: null, readings: [], alerts: [] }
    const base = 36.7 + (rand() - 0.5) * 0.3
    let end = now
    if (s.babyId === 'B11') end = now - 45 * 60e3 // sensor went quiet
    for (let t = now - 24 * 3600e3, k = 0; t <= end; t += STEP, k++) {
      const hour = (new Date(t).getUTCHours() + 5.5) % 24
      const dip = hour < 6 ? -0.15 : 0
      b.readings.push(reading(b, t, base + dip + (rand() - 0.5) * 0.16, { battery: Math.round(96 - k * 0.15) }))
    }
    babies[s.babyId] = b
  })

  // B03 Ishani, 1.9 kg on a cold night: already slipping, family coached.
  const b3 = babies.B03
  ;[36.6, 36.4, 36.3].forEach((v, k) => {
    b3.readings[b3.readings.length - 3 + k].tempC = v
  })
  addAlert(b3, b3.readings.at(-1), 'coach', '2 readings below 36.5°C on a cold night')

  // B07 Saanvi: an ASHA alert earlier in the night, handled, recovered.
  const b7 = babies.B07
  const k7 = b7.readings.length - 30
  ;[36.3, 36.0, 35.9, 36.2, 36.5].forEach((v, k) => (b7.readings[k7 + k].tempC = v))
  addAlert(b7, b7.readings[k7 + 1], 'coach', 'Fell 0.5°C over 3 readings', 'acked')
  addAlert(b7, b7.readings[k7 + 2], 'asha', '2 readings below 36.0°C', 'acked')

  // B14 Atharv: probe slipped off the skin.
  const b14 = babies.B14
  b14.readings.at(-1).contact = false
  b14.readings.at(-1).tempC = 31.4
}

function addAlert(b, r, level, reason, status = 'open') {
  b.alerts.unshift({ babyId: b.babyId, ts: r.ts, level, reason, tempC: r.tempC, coldNight: b.coldNight, status })
}

// Demo-mode ladder, a simplified copy of PC2's backend/src/ladder.py.
function runLadder(b) {
  const v = b.readings.filter((r) => r.contact)
  const last = v.at(-1)
  if (!last) return
  let level = null
  let reason = ''
  const three = v.slice(-3)
  const two = v.slice(-2)
  if (three.length === 3 && three[0].tempC - last.tempC >= 0.3) {
    level = 'coach'
    reason = `Fell ${r1(three[0].tempC - last.tempC)}°C over 3 readings`
  }
  if (b.coldNight && two.length === 2 && two.every((r) => r.tempC < 36.5)) {
    level = 'coach'
    reason = '2 readings below 36.5°C on a cold night'
  }
  if (last.tempC < 36.0) {
    level = 'asha'
    reason = `Below 36.0°C (${last.tempC}°C)`
  }
  if (last.tempC < 35.0) {
    level = 'referral'
    reason = `Below 35.0°C (${last.tempC}°C)`
  }
  const open = Math.max(0, ...b.alerts.filter((a) => a.status === 'open').map((a) => RANK[a.level]))
  if (level && RANK[level] > open) addAlert(b, last, level, reason)
}

function tick() {
  const now = Date.now()
  for (const b of Object.values(babies)) {
    if (b.babyId === 'B11' || (b.babyId === DEMO_BABY && demoTimer)) continue
    const last = b.readings.at(-1)
    if (now - Date.parse(last.ts) >= STEP) {
      b.readings.push(reading(b, now, last.contact ? last.tempC + (Math.random() - 0.5) * 0.1 : 36.6, { battery: last.battery }))
    }
  }
}

const strip = ({ readings, alerts, ...b }) => b
const day = (b) => b.readings.filter((r) => Date.parse(r.ts) >= Date.now() - 24 * 3600e3)
const clone = (x) => JSON.parse(JSON.stringify(x))

export function list() {
  tick()
  return clone(
    Object.values(babies).map((b) => ({
      ...strip(b),
      latestReading: b.readings.at(-1) ?? null,
      openAlerts: b.alerts.filter((a) => a.status === 'open'),
    })),
  )
}

export function get(id) {
  tick()
  const b = babies[id]
  if (!b) return null
  return clone({ ...strip(b), readings: day(b), alerts: b.alerts })
}

export function ack(id, ts) {
  const b = babies[id]
  const acked = []
  const cutoff = Date.parse(ts)
  for (const a of b?.alerts ?? []) {
    if (a.status === 'open' && Date.parse(a.ts) <= cutoff) {
      a.status = 'acked'
      acked.push(a.ts)
    }
  }
  return { babyId: id, acked }
}

// Cools B01 step by step so coach -> asha -> referral fire on screen.
export function startDemo(stepMs = 2500) {
  stopDemo()
  const b = babies[DEMO_BABY]
  let i = 0
  // Each demo step stands for 5 minutes: older readings and alerts slide back so
  // the log shows real-looking times instead of one repeated minute.
  const step = () => {
    if (i >= DEMO_TEMPS.length) return stopDemo()
    const back = (ts) => iso(Date.parse(ts) - 5 * 60e3)
    if (i > 0) {
      b.readings.forEach((r) => (r.ts = back(r.ts)))
      b.alerts.forEach((a) => (a.ts = back(a.ts)))
    }
    b.readings.push(reading(b, Date.now(), DEMO_TEMPS[i++], { battery: b.readings.at(-1).battery }))
    runLadder(b)
  }
  step()
  demoTimer = setInterval(step, stepMs)
}

export function stopDemo() {
  clearInterval(demoTimer)
  demoTimer = null
}

export function reset() {
  stopDemo()
  init()
}

init()
