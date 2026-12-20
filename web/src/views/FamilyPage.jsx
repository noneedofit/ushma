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
  const [playing, setPlaying] = useState(false)
  const audio = useRef(null)

  useEffect(() => {
    let alive = true
    const load = () => getBaby(id).then((x) => alive && setB(x)).catch(() => {})
    load()
    const iv = setInterval(load, 3000)
    return () => {
      alive = false
      clearInterval(iv)
      speechSynthesis?.cancel()
      audio.current?.pause()
    }
  }, [id])

  if (!b) return <div className="sky jamun fam-sky loading" />
  const skin = lastSkin(b.readings)
  const level = Math.max(levelOf(b.alerts), tempLevel(skin?.tempC))
  const key = KEYS[level]

  const play = () => {
    if (playing) {
      audio.current?.pause()
      speechSynthesis?.cancel()
      setPlaying(false)
      return
    }
    setPlaying(true)
    if (b.audioUrl) {
      audio.current = new Audio(b.audioUrl)
      audio.current.onended = () => setPlaying(false)
      audio.current.play().catch(() => setPlaying(false))
    } else {
      const u = new SpeechSynthesisUtterance(SPEECH[level ? key : 'coach'])
      u.lang = 'hi-IN'
      u.rate = 0.92
      u.onend = () => setPlaying(false)
      speechSynthesis.cancel()
      speechSynthesis.speak(u)
    }
  }

  return (
    <section className={`family lvl${level}`}>
      <div className={`sky ${level === 3 ? 'rani' : level ? 'ochre' : 'jamun'} fam-sky`}>
        <p className="sky-meta">{locWord(b.name, lang)}</p>
        <h1 className="fam-status">{t.fam[key]}</h1>
        {skin && <p className="fam-temp">{skin.tempC.toFixed(1)}°</p>}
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
    </section>
  )
}
