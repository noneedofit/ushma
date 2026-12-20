import { useEffect, useState } from 'react'
import { ackAlerts, getBaby, levelOf } from '../data/api'
import { useT, hhmm } from '../i18n'
import TempChart from './TempChart'
import Filament from './Filament'
import coreWarm from '../assets/art/thermal-core-warm.svg'
import coreCold from '../assets/art/thermal-core-cooling.svg'

const SIGNS = ['feed', 'lethargic', 'coldFeet', 'breath']
const DEMO_PHONE = import.meta.env.VITE_DEMO_FAMILY_PHONE

// Per-baby notes the ASHA taps (kept on the phone; the API has no field for them).
function useNotes(id) {
  const key = `ushma.notes.${id}`
  const [notes, set] = useState(() => JSON.parse(localStorage[key] || '{}'))
  const save = (patch) =>
    set((n) => {
      const next = { ...n, ...patch }
      localStorage[key] = JSON.stringify(next)
      return next
    })
  return [notes, save]
}

function slipText(b, notes, en, hi) {
  const v = b.readings.filter((r) => r.contact)
  const last = v.at(-1)
  const min = Math.min(...v.map((r) => r.tempC))
  const steps = [...b.alerts].reverse().map((a) => `${en.rung[a.level]} ${hhmm(a.ts)}`)
  const signsEn = SIGNS.filter((s) => notes.signs?.includes(s)).map((s) => en.sign[s])
  const signsHi = SIGNS.filter((s) => notes.signs?.includes(s)).map((s) => hi.sign[s])
  return [
    `Ushma referral, ${new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })} ${hhmm(Date.now())}`,
    `Baby ${b.name}, day ${b.dayOfLife}, ${b.weightKg} kg, ${b.district}. ASHA ${b.ashaName}.`,
    `Temperature now ${last?.tempC.toFixed(1)}°C, lowest in 24 h ${min.toFixed(1)}°C.`,
    steps.length ? `Alerts: ${steps.join(', ')}.` : '',
    b.coldNight ? `Cold night, forecast low ${b.minTempC}°C.` : '',
    `Danger signs: ${signsEn.length ? signsEn.join(', ') : 'none noted'}.`,
    `Skin-to-skin started: ${notes.kmc ? 'yes' : 'not recorded'}.`,
    '',
    `रेफ़रल: ${b.name}, दिन ${b.dayOfLife}, ${b.weightKg} किग्रा, तापमान ${last?.tempC.toFixed(1)}°C। लक्षण: ${signsHi.length ? signsHi.join(', ') : 'कोई नहीं'}।`,
  ]
    .filter((l) => l !== null)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
}

export default function BabyDetail({ id }) {
  const { t } = useT()
  const [b, setB] = useState(null)
  const [err, setErr] = useState(null)
  const [notes, save] = useNotes(id)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let alive = true
    const load = () =>
      getBaby(id)
        .then((x) => alive && setB(x))
        .catch((e) => alive && setErr(e.message))
    load()
    const iv = setInterval(load, 3000)
    return () => {
      alive = false
      clearInterval(iv)
    }
  }, [id])

  if (err) return <p className="empty">{err}</p>
  if (!b) return <div className="loading" />

  const level = levelOf(b.alerts)
  const v = b.readings.filter((r) => r.contact)
  const last = v.at(-1)
  const three = v.slice(-3)
  const fall = three.length === 3 ? +(three[0].tempC - last.tempC).toFixed(1) : 0
  const lastRaw = b.readings.at(-1)
  const handledAll = b.alerts.length > 0 && level === 0

  const visit = async () => {
    const top = b.alerts.find((a) => a.status === 'open')
    if (!top) return
    save({ visitAt: new Date().toISOString() })
    await ackAlerts(b.babyId, top.ts)
    setB(await getBaby(id))
  }

  const toggleSign = (s) => {
    const cur = notes.signs || []
    save({ signs: cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s] })
  }

  return (
    <section className={`detail ${level === 3 ? 'is-referral' : ''}`}>
      <a className="back" href="#/">
        ‹ {t.back}
      </a>

      <div className="hero">
        <img className="core" src={level ? coreCold : coreWarm} alt="" />
        <div className="hero-text">
          <h1>{b.name}</h1>
          <p className="meta">{t.meta(b)}</p>
          <p className={`big lvl${level}`}>{last ? `${last.tempC.toFixed(1)}°` : '–'}</p>
          {level > 0 && <Filament level={level} />}
        </div>
      </div>

      <p className="facts">
        {lastRaw && <span>{t.lastAt(hhmm(lastRaw.ts))}</span>}
        {lastRaw?.battery > 0 && <span>{t.battery(lastRaw.battery)}</span>}
        {b.coldNight && b.minTempC != null && <span className="frosty">{t.coldNight(b.minTempC)}</span>}
      </p>

      {(level > 0 || fall >= 0.3) && last && (
        <p className="why">
          <b>{t.trigger}</b> {last.tempC.toFixed(1)}°C{fall >= 0.3 ? `, ${t.fall(fall, 3)}` : ''}
          {b.alerts[0] ? `. ${b.alerts[0].reason}` : ''}
        </p>
      )}

      <TempChart readings={b.readings} alerts={b.alerts} />

      {b.alerts.length > 0 && (
        <div className="block">
          <h2>{t.log}</h2>
          <ol className="log">
            {[...b.alerts].reverse().map((a) => (
              <li key={a.ts + a.level} className={`${a.level} ${a.status}`}>
                <time>{hhmm(a.ts)}</time>
                <span>{t.sent[a.level]}</span>
              </li>
            ))}
            {notes.visitAt && (
              <li className="visit">
                <time>{hhmm(notes.visitAt)}</time>
                <span>{t.visiting(hhmm(notes.visitAt))}</span>
              </li>
            )}
          </ol>

          {level > 0 ? (
            <button className="go" onClick={visit}>
              {t.visit}
            </button>
          ) : (
            handledAll && <p className="done">✓ {notes.visitAt ? t.visiting(hhmm(notes.visitAt)) : t.handled}</p>
          )}

          {id === 'B01' && DEMO_PHONE && (
            <a className="call" href={`tel:${DEMO_PHONE}`}>
              {t.callFamily}
            </a>
          )}
        </div>
      )}

      {b.alerts.length > 0 && (
        <div className="block">
          <h2>{t.outcome}</h2>
          <div className="checks">
            <label>
              <input type="checkbox" checked={!!notes.kmc} onChange={(e) => save({ kmc: e.target.checked })} />
              {t.kmc}
            </label>
            <label>
              <input type="checkbox" checked={!!notes.referred} onChange={(e) => save({ referred: e.target.checked })} />
              {t.referred}
            </label>
          </div>

          <h2>{t.signs}</h2>
          <div className="checks">
            {SIGNS.map((s) => (
              <label key={s}>
                <input type="checkbox" checked={!!notes.signs?.includes(s)} onChange={() => toggleSign(s)} />
                {t.sign[s]}
              </label>
            ))}
          </div>

          <h2>{t.slip}</h2>
          <SlipBox key={JSON.stringify(notes) + b.alerts.length} initial={slipText(b, notes, STRen, STRhi)} />
          <button
            className="ghost"
            onClick={() => {
              navigator.clipboard?.writeText(document.querySelector('.slip')?.value || '')
              setCopied(true)
              setTimeout(() => setCopied(false), 1800)
            }}
          >
            {copied ? t.copied : t.copy}
          </button>
        </div>
      )}

      <a className="famlink" href={`#/family/${b.babyId}`}>
        {t.familyPage} ›
      </a>
    </section>
  )
}

import { STR } from '../i18n'
const STRen = STR.en
const STRhi = STR.hi

function SlipBox({ initial }) {
  const [v, setV] = useState(initial)
  return <textarea className="slip" value={v} onChange={(e) => setV(e.target.value)} rows={9} spellCheck={false} />
}
