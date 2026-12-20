import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ackAlerts, listBabies, levelOf } from '../data/api'
import { useT, hhmm } from '../i18n'
import { locBaby, locWord } from '../names'
import Ladder from './Filament'
import { newestOpen, readItem, readJson, tempLevel, visitOf, writeItem } from './level'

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
  const { t, lang } = useT()
  let [babies, setBabies] = useState(null)
  const [swap, setSwap] = useState(false)
  const [down, setDown] = useState(false)
  const [ackErr, setAckErr] = useState(false)
  // The ASHA sees her own babies; the block nurse (ANM) can widen to every ASHA.
  const [scope, setScope] = useState(() => readItem('ushmaScope', 'mine'))
  useEffect(() => { writeItem('ushmaScope', scope) }, [scope])
  const rows = useRef({})
  const tops = useRef({})
  const reqId = useRef(0)

  const load = async (isAlive = () => true) => {
    const id = ++reqId.current
    const list = (await listBabies()).sort(order)
    if (isAlive() && id === reqId.current) {
      setBabies(list)
      setDown(false)
    }
    return id === reqId.current
  }

  useEffect(() => {
    let alive = true
    const run = () => {
      const started = reqId.current + 1
      load(() => alive).catch(() => {
        if (alive && reqId.current === started) setDown(true)
      })
    }
    run()
    const iv = setInterval(run, 3000)
    return () => {
      alive = false
      clearInterval(iv)
    }
  }, [])

  // FLIP: a row that moves glides instead of jumping. Runs only when the data changes.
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
  }, [babies])

  if (!babies) return <div className="sky jamun loading">{down && <p className="sky-warn">{t.loadFail}</p>}</div>
  const me = babies.find((b) => b.babyId === 'B01')?.ashaName
  const all = babies
  babies = (scope === 'mine' && me ? all.filter((b) => b.ashaName === me) : all).map((b) => locBaby(b, lang))

  const urgent = babies.filter((b) => rowState(b).level >= 2)
  // A cold baby the ASHA is already visiting stays in the sky, calmed.
  const visited = !urgent.length && babies.find((b) => visitOf(b.babyId) && tempLevel(b.latestReading?.tempC) >= 2 && Date.now() - Date.parse(visitOf(b.babyId)) < 3 * 3600e3)
  if (swap && urgent.length > 1) urgent.reverse()
  const hero = urgent[0]
  const second = urgent[1]
  const rest = babies.filter((b) => b !== hero && b !== second && b !== visited)
  const heroLevel = hero ? rowState(hero).level : 0
  const cold = babies.filter((b) => b.coldNight)
  const coldLine = [...new Map([...cold].sort((a, b) => a.minTempC - b.minTempC).map((b) => [b.district, `${b.district} ${Number(b.minTempC).toFixed(1)}°`])).values()].join(', ')

  const heroTop = hero && newestOpen(hero.openAlerts)
  const onVisit = async () => {
    if (!heroTop) return
    setAckErr(false)
    try {
      await ackAlerts(hero.babyId, heroTop.ts)
      const key = `ushma.notes.${hero.babyId}`
      writeItem(key, JSON.stringify({ ...readJson(key, {}), visitAt: new Date().toISOString() }))
      await load()
    } catch {
      setAckErr(true)
    }
  }

  const vr = hero && hero.latestReading
  const vrOff = vr && vr.contact === false
  const sr = second && second.latestReading
  const srOff = sr && sr.contact === false

  return (
    <section className="list">
      <div className={`sky ${skyOf(heroLevel)}`}>
        {me && (
          <div className="scope" role="tablist">
            <button role="tab" aria-selected={scope === 'mine'} className={scope === 'mine' ? 'on' : ''} onClick={() => setScope('mine')}>{locWord(me, lang)}</button>
            <button role="tab" aria-selected={scope === 'all'} className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>{t.allAsha}</button>
          </div>
        )}
        {down && <p className="sky-warn">{t.offline}</p>}
        {coldLine && <p className="sky-cold">{t.coldLine(coldLine)}</p>}

        {hero ? (
          <div className="hero-alert" key={hero.babyId}>
            <a className="hero-row" href={`#/b/${hero.babyId}`}>
              <div>
                <h1>{hero.name}</h1>
                <p className="sky-meta">{t.meta(hero)}</p>
                {heroTop && <p className="sky-meta">{t.alertAt(hhmm(heroTop.ts))}</p>}
              </div>
              <div className="hero-temp">
                <span>{vr && !vrOff ? `${vr.tempC.toFixed(1)}°` : '–'}</span>
              </div>
            </a>
            {vrOff && <p className="sky-warn">{t.probeOffLong}</p>}
            {ackErr && <p className="sky-warn">{t.offline}</p>}
            <Ladder level={heroLevel} />
            <button className="cta" onClick={onVisit}>
              {t.visit}
            </button>
            {second && (
              <button className="second" onClick={() => setSwap((s) => !s)}>
                <span>
                  <b>{second.name}</b> {t.meta(second)}{srOff ? ` · ${t.probeOff}` : ''}
                </span>
                <span className="t">{sr && !srOff ? `${sr.tempC.toFixed(1)}°` : '–'}</span>
              </button>
            )}
          </div>
        ) : visited ? (
          <a className="hero-row" href={`#/b/${visited.babyId}`}>
            <div>
              <h1>{visited.name}</h1>
              <p className="sky-meta">{t.meta(visited)}</p>
              <p className="visiting">{t.visitingSince(hhmm(visitOf(visited.babyId)))}</p>
            </div>
            <div className="hero-temp">
              <span>{visited.latestReading && visited.latestReading.contact !== false ? `${visited.latestReading.tempC.toFixed(1)}°` : '–'}</span>
            </div>
          </a>
        ) : (
          <div className="calm">
            <h1>{(() => {
              const warm = babies.filter((b) => { const x = rowState(b); return x.level === 0 && !x.warn && x.r?.tempC >= 36.5 }).length
              if (!babies.some((b) => b.latestReading)) return t.waiting
              return warm === babies.length ? t.calm(warm) : t.calmOf(warm, babies.length)
            })()}</h1>
          </div>
        )}
      </div>

      <ol className="sheet">
        {rest.map((b) => {
          const s = rowState(b)
          const topOpen = s.level === 1 ? newestOpen(b.openAlerts) : null
          const note =
            s.probeOff
              ? { c: 'alarm', x: topOpen ? `${t.probeOff} · ${t.coachedAt(hhmm(topOpen.ts))}` : t.probeOff }
              : !s.r
                ? { c: 'muted', x: t.noReading }
                : s.stale
                  ? { c: 'muted', x: t.stale(s.mins) }
                  : topOpen
                    ? { c: 'genda', x: t.coachedAt(hhmm(topOpen.ts)) }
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
