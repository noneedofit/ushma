import { useEffect, useState } from 'react'
import { ackAlerts, getBaby, levelOf } from '../data/api'
import { useT, hhmm } from '../i18n'
import { locBaby } from '../names'
import TempChart from './TempChart'
import Ladder from './Filament'
import { skyOf } from './AshaList'
import { tempLevel } from './level'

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
    `रेफ़रल: ${b.name}, दिन ${b.dayOfLife}, ${Number(b.weightKg).toFixed(1)} किग्रा, तापमान ${last?.tempC.toFixed(1)}°C। लक्षण: ${signsHi.length ? signsHi.join(', ') : 'कोई नहीं'}।`,
  ]
    .filter((l) => l !== null)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
}

export default function BabyDetail({ id }) {
  const { t, lang } = useT()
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

  if (err && !b) return <p className="empty">{t.loadFail}</p>
  if (!b) return <div className="loading" />

  const level = levelOf(b.alerts)
  const probeOff = b.readings.at(-1)?.contact === false
  const v = b.readings.filter((r) => r.contact)
  const last = v.at(-1)
  const three = v.slice(-3)
  const fall = three.length === 3 ? +(three[0].tempC - last.tempC).toFixed(1) : 0
  const lastRaw = b.readings.at(-1)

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
    <section className="detail">
      <div className={`sky ${skyOf(Math.max(level, tempLevel(last?.tempC)))} detail-sky`}>
        <a className="back" href="#/">
          {t.all}
        </a>
        <div className="hero-row">
          <div>
            <h1>{locBaby(b, lang).name}</h1>
            <p className="sky-meta">{t.meta(locBaby(b, lang))}</p>
          </div>
          <p className="hero-temp d">
            <span>{last ? `${last.tempC.toFixed(1)}°` : '–'}</span>
          </p>
        </div>
        {level > 0 && <Ladder level={level} />}
        {(level > 0 || fall >= 0.3) && last && (
          <p className="finding">
            {last.tempC.toFixed(1)}°C{fall >= 0.3 ? `, ${t.fall(fall, 3)}` : ''}
            {b.coldNight && b.minTempC != null ? `. ${t.coldNight(b.minTempC)}` : ''}
          </p>
        )}
        <p className="sky-meta">
          {lastRaw && t.lastAt(hhmm(lastRaw.ts))}
          {lastRaw?.battery > 0 && `, ${t.battery(lastRaw.battery).toLowerCase()}`}
        </p>
        {probeOff && <p className="sky-warn">{t.probeOffLong}</p>}
        {level > 0 ? (
          <button className="cta" onClick={visit}>
            {t.visit}
          </button>
        ) : (
          notes.visitAt && <p className="visiting">{t.visitingSince(hhmm(notes.visitAt))}</p>
        )}
      </div>

      <div className="paper">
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
          <SlipBox key={JSON.stringify(notes)} initial={slipText(b, notes, STRen, STRhi)} />
          <button
            className="ghost"
            onClick={() => {
              const text = document.querySelector('.slip')?.value || ''
              const done = (ok) => {
                setCopied(ok ? 'ok' : 'fail')
                setTimeout(() => setCopied(false), 2200)
              }
              navigator.clipboard ? navigator.clipboard.writeText(text).then(() => done(true), () => done(false)) : done(false)
            }}
          >
            {copied === 'ok' ? t.copied : copied === 'fail' ? t.copyFail : t.copy}
          </button>
        </div>
      )}

      <a className="famlink" href={`#/family/${b.babyId}`}>
        {t.familyPage}
      </a>
      </div>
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
