import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ackAlerts, listBabies, levelOf } from '../data/api'
import { useT, hhmm } from '../i18n'
import Ladder from './Filament'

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

export const skyOf = (level) => (level === 3 ? 'rani' : level === 2 ? 'ochre' : 'jamun')

export default function AshaList() {
  const { t } = useT()
  const [babies, setBabies] = useState(null)
  const [visit, setVisit] = useState(null)
  const [swap, setSwap] = useState(false)
  const prev = useRef({})
  const rows = useRef({})
  const tops = useRef({})

  const load = async () => {
    const list = (await listBabies()).sort(order)
    for (const b of list) prev.current[b.babyId] = levelOf(b.openAlerts)
    setBabies(list)
  }

  useEffect(() => {
    load().catch(console.error)
    const iv = setInterval(() => load().catch(console.error), 3000)
    return () => clearInterval(iv)
  }, [])

  // FLIP: a row that moves glides instead of jumping.
  useLayoutEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const [id, el] of Object.entries(rows.current)) {
      if (!el) continue
      const top = el.getBoundingClientRect().top + scrollY
      const before = tops.current[id]
      tops.current[id] = top
      if (before != null && before !== top)
        el.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], {
          duration: 480,
          easing: 'cubic-bezier(.05,.7,.1,1)',
        })
    }
  })

  if (!babies) return <div className="sky jamun loading" />

  const urgent = babies.filter((b) => rowState(b).level >= 2)
  if (swap && urgent.length > 1) urgent.reverse()
  const hero = urgent[0]
  const second = urgent[1]
  const rest = babies.filter((b) => b !== hero && b !== second)
  const heroLevel = hero ? rowState(hero).level : 0
  const cold = babies.filter((b) => b.coldNight)
  const coldLine = [...new Map(cold.map((b) => [b.district, `${b.district} ${b.minTempC}°`])).values()].join(', ')

  const onVisit = async () => {
    const top = hero.openAlerts[0]
    const at = new Date().toISOString()
    localStorage[`ushma.notes.${hero.babyId}`] = JSON.stringify({
      ...JSON.parse(localStorage[`ushma.notes.${hero.babyId}`] || '{}'),
      visitAt: at,
    })
    setVisit({ name: hero.name, asha: hero.ashaName, at })
    await ackAlerts(hero.babyId, top.ts)
    await load()
  }

  const vr = hero && hero.latestReading
  const first = hero && hero.openAlerts.at(-1)
  const mins = first && vr ? Math.max(1, Math.round((Date.parse(vr.ts) - Date.parse(first.ts)) / 60e3)) : 0
  const drop = first && vr && first.tempC != null ? +(first.tempC - vr.tempC).toFixed(1) : 0

  return (
    <section className="list">
      <div className={`sky ${skyOf(heroLevel)}`}>
        {coldLine && <p className="sky-cold">{t.coldLine(coldLine)}</p>}

        {hero ? (
          <div className="hero-alert" key={hero.babyId}>
            <a className="hero-row" href={`#/b/${hero.babyId}`}>
              <div>
                <h1>{hero.name}</h1>
                <p className="sky-meta">{t.meta(hero)}</p>
                <p className="sky-meta">{t.alertAt(hhmm(hero.openAlerts[0].ts))}</p>
              </div>
              <div className="hero-temp">
                <span>{vr.tempC.toFixed(1)}°</span>
                {drop > 0 && <small>{t.drop(drop, mins)}</small>}
              </div>
            </a>
            <Ladder level={heroLevel} />
            <button className="cta" onClick={onVisit}>
              {t.visit}
            </button>
            {second && (
              <button className="second" onClick={() => setSwap((s) => !s)}>
                <span>
                  <b>{second.name}</b> {t.meta(second)}
                </span>
                <span className="t">{second.latestReading.tempC.toFixed(1)}°</span>
              </button>
            )}
          </div>
        ) : (
          <div className="calm">
            {visit && <p className="visiting">✓ {t.visitingBy(visit.asha, visit.name, hhmm(visit.at))}</p>}
            <h1>{(() => {
              const warm = babies.filter((b) => { const x = rowState(b); return x.level === 0 && !x.warn }).length
              return warm === babies.length ? t.calm(warm) : t.calmOf(warm, babies.length)
            })()}</h1>
          </div>
        )}
      </div>

      <ol className="sheet">
        {rest.map((b) => {
          const s = rowState(b)
          const note =
            s.level === 1
              ? { c: 'genda', x: t.coachedAt(hhmm(b.openAlerts[0].ts)) }
              : !s.r
                ? { c: 'muted', x: t.noReading }
                : s.probeOff
                  ? { c: 'muted', x: t.probeOff }
                  : s.stale
                    ? { c: 'muted', x: t.stale(s.mins) }
                    : null
          return (
            <li key={b.babyId} ref={(el) => (rows.current[b.babyId] = el)}>
              <a href={`#/b/${b.babyId}`}>
                <div className="who">
                  <span className="name">{b.name}</span>
                  <span className="meta">{t.meta(b)}</span>
                  {note && <span className={`note ${note.c}`}>{note.x}</span>}
                </div>
                <span className={`temp ${s.level === 1 ? 'genda' : ''} ${s.warn ? 'muted' : ''}`}>
                  {s.r && !s.probeOff ? `${s.r.tempC.toFixed(1)}°` : '–'}
                </span>
              </a>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export { LEVELS }
