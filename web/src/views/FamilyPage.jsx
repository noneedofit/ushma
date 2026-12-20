import { useEffect, useRef, useState } from 'react'
import { getBaby } from '../data/api'
import { levelOf, tempLevel, lastSkin } from './level'
import { useT, SPEECH } from '../i18n'
import { locWord } from '../names'
import skin from '../assets/art/kmc-skin-to-skin.svg'
import cap from '../assets/art/kmc-cap-blanket.svg'
import feed from '../assets/art/kmc-breastfeed.svg'

const ART = [skin, cap, feed]
const KEYS = ['ok', 'coach', 'asha', 'referral']

// The page the SMS links to: hear first, then three pictures.
export default function FamilyPage({ id }) {
  const { t, lang } = useT()
  const [b, setB] = useState(null)
  const [err, setErr] = useState(false)
  const [playing, setPlaying] = useState(false)
  const audio = useRef(null)

  useEffect(() => {
    let alive = true
    let iv = null
    const stopSpeech = () => {
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
    }
    let gone = false
    const load = () =>
      !gone &&
      getBaby(id)
        .then((x) => {
          if (!alive) return
          setErr(false)
          setB(x)
        })
        .catch((e) => {
          if (!alive) return
          // An unknown baby will not appear by retrying: say so and stop asking.
          if (e?.status === 404) {
            gone = true
            setErr('missing')
            if (iv) clearInterval(iv)
            iv = null
          } else setErr(true)
        })
    load()
    if (!gone) iv = setInterval(load, 3000)
    return () => {
      alive = false
      if (iv) clearInterval(iv)
      stopSpeech()
      audio.current?.pause()
    }
  }, [id])

  const stepsBlock = (
    <>
      <ol className="steps">
        {t.steps.map(([title, body], i) => (
          <li key={title}>
            <img src={ART[i]} alt="" />
            <div>
              <h2>
                {i + 1}. {title}
              </h2>
              <p>{body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="fam-check">{t.check}</p>
    </>
  )

  if (!b && err) {
    return (
      <section className="family lvl0">
        <div className="sky jamun fam-sky">
          <h1 className="fam-status">{err === 'missing' ? t.notFound : t.loadFail}</h1>
        </div>
        <a className="sos" href="tel:108">{t.call108}</a>
        {stepsBlock}
      </section>
    )
  }
  if (!b) return <div className="sky jamun fam-sky loading" />
  const probeOff = b.readings.at(-1)?.contact === false
  const skin = lastSkin(b.readings)
  const level = Math.max(levelOf(b.alerts), tempLevel(skin?.tempC))
  const key = KEYS[level]

  const play = () => {
    const hasSpeech = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'
    if (playing) {
      audio.current?.pause()
      if (hasSpeech) speechSynthesis.cancel()
      setPlaying(false)
      return
    }
    setPlaying(true)
    if (b.audioUrl) {
      audio.current = new Audio(b.audioUrl)
      audio.current.onended = () => setPlaying(false)
      audio.current.onerror = () => setPlaying(false)
      audio.current.play().catch(() => setPlaying(false))
    } else if (hasSpeech) {
      const u = new SpeechSynthesisUtterance(SPEECH[level ? key : 'coach'])
      u.lang = 'hi-IN'
      u.rate = 0.92
      u.onend = () => setPlaying(false)
      u.onerror = () => setPlaying(false)
      speechSynthesis.cancel()
      speechSynthesis.speak(u)
    } else {
      setPlaying(false)
    }
  }

  return (
    <section className={`family lvl${level}`}>
      <div className={`sky ${level === 3 ? 'rani' : level ? 'ochre' : 'jamun'} fam-sky`}>
        <p className="sky-meta">{locWord(b.name, lang)}</p>
        <h1 className="fam-status">{probeOff && level === 0 ? t.probeOffLong : t.fam[key]}</h1>
        {probeOff ? (
          <>
            <p className="fam-temp">–</p>
            {level > 0 && <p className="sky-warn">{t.probeOffLong}</p>}
          </>
        ) : (
          skin && <p className="fam-temp">{skin.tempC.toFixed(1)}°</p>
        )}
        {err && <p className="sky-warn">{t.offline}</p>}
      </div>

      {level === 3 && (
        <a className="sos" href="tel:108">
          {t.call108}
        </a>
      )}

      <button className={`voice ${playing ? 'on' : ''}`} onClick={play}>
        <span className="disc">{playing ? '❚❚' : '▶'}</span>
        <span>{playing ? t.stop : t.listen}</span>
      </button>

      {stepsBlock}
    </section>
  )
}
