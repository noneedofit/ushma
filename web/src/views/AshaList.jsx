import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { listBabies, levelOf } from '../data/api'
import { useT } from '../i18n'
import Filament from './Filament'
import horizon from '../assets/art/winter-night-horizon.svg'
import frost from '../assets/art/frost-crystal.svg'

const LEVELS = ['coach', 'asha', 'referral']
const STALE_MIN = 15

export function rowState(b, now = Date.now()) {
  const level = levelOf(b.openAlerts)
  const r = b.latestReading
  const mins = r ? Math.round((now - Date.parse(r.ts)) / 60e3) : null
  const probeOff = r && r.contact === false
  const stale = r && !probeOff && mins > STALE_MIN
  return { level, r, mins, probeOff, stale, warn: probeOff || stale || !r }
}

function order(a, b) {
  const x = rowState(a)
  const y = rowState(b)
  if (x.level !== y.level) return y.level - x.level
  if (x.warn !== y.warn) return x.warn ? -1 : 1
  return (x.r?.tempC ?? 99) - (y.r?.tempC ?? 99)
}

export default function AshaList() {
  const { t } = useT()
  const [babies, setBabies] = useState(null)
  const [toast, setToast] = useState(null)
  const prev = useRef({})
  const rows = useRef({})
  const tops = useRef({})

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const list = (await listBabies()).sort(order)
        if (!alive) return
        for (const b of list) {
          const lvl = levelOf(b.openAlerts)
          if (prev.current[b.babyId] != null && lvl > prev.current[b.babyId]) {
            setToast({ key: Date.now(), name: b.name, level: LEVELS[lvl - 1] })
          }
          prev.current[b.babyId] = lvl
        }
        setBabies(list)
      } catch (e) {
        console.error(e)
      }
    }
    load()
    const iv = setInterval(load, 3000)
    return () => {
      alive = false
      clearInterval(iv)
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 4200)
    return () => clearTimeout(id)
  }, [toast])

  // FLIP: a row that moves up glides there instead of jumping.
  useLayoutEffect(() => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const [id, el] of Object.entries(rows.current)) {
      if (!el) continue
      const top = el.getBoundingClientRect().top + scrollY
      const before = tops.current[id]
      tops.current[id] = top
      if (before == null || before === top || reduce) continue
      el.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], {
        duration: 520,
        easing: 'cubic-bezier(.2,1.2,.3,1)',
      })
    }
  })

  if (!babies) return <div className="loading" />

  const cold = [...new Set(babies.filter((b) => b.coldNight).map((b) => b.district))]

  return (
    <section className="list">
      <div className="sky" style={{ backgroundImage: `url(${horizon})` }}>
        <h1>{t.tonight}</h1>
        {cold.length > 0 && (
          <p className="coldwave">
            <img src={frost} alt="" width="16" height="16" />
            {t.coldWave(cold.join(', '))}
          </p>
        )}
      </div>

      <ol className="rows">
        {babies.map((b) => {
          const s = rowState(b)
          const open = b.openAlerts[0]
          const cls = s.level === 3 ? 'referral' : s.level === 2 ? 'asha' : s.level === 1 ? 'coach' : ''
          return (
            <li key={b.babyId} ref={(el) => (rows.current[b.babyId] = el)} className={`row ${cls}`}>
              <a href={`#/b/${b.babyId}`}>
                <div className="who">
                  <span className="name">
                    {b.name}
                    {b.coldNight && <img className="flake" src={frost} alt="" width="13" height="13" />}
                  </span>
                  <span className="meta">{t.meta(b)}</span>
                  {s.level > 0 && <Filament level={s.level} />}
                  {s.warn && (
                    <span className="warn">{!s.r ? t.noReading : s.probeOff ? t.probeOff : t.stale(s.mins)}</span>
                  )}
                </div>
                <div className="temp">
                  {s.r && !s.probeOff ? (
                    <>
                      {s.r.tempC.toFixed(1)}°{open && <span className="arrow">↓</span>}
                    </>
                  ) : (
                    <span className="dash">–</span>
                  )}
                </div>
              </a>
            </li>
          )
        })}
      </ol>

      {toast && (
        <div key={toast.key} className={`toast ${toast.level}`} role="status">
          <strong>{toast.name}</strong> {t.sent[toast.level]}
        </div>
      )}
    </section>
  )
}
