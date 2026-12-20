import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n'
import { WOKWI_URL } from '../band/config'
import { play } from '../band/play'
import Poster from '../band/Poster'
import { createStage } from '../band/stage'
import { TEXT } from '../band/text'
import Village from '../band/Village'
import './band.css'

// A breath of noise over the night, so the soft gradient never shows steps
function noise() {
  const c = document.createElement('canvas')
  c.width = c.height = 160
  const g = c.getContext('2d')
  const d = g.createImageData(160, 160)
  for (let i = 0; i < d.data.length; i += 4) {
    d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() < 0.5 ? 0 : 255
    d.data[i + 3] = Math.random() * 7
  }
  g.putImageData(d, 0, 0)
  return `url(${c.toDataURL()})`
}

export default function Band({ langs, record }) {
  const { lang } = useT()
  const t = TEXT[lang]
  const host = useRef(null)
  const area = useRef(null)
  const player = useRef(null)
  const [s, setS] = useState({ moment: 0, phase: 'idle', part: 'all' })
  const [flat, setFlat] = useState(false) // no 3D here: the still picture stays

  useEffect(() => {
    let stage
    let dead = false
    const el = host.current
    const canvas = document.createElement('canvas')
    area.current.append(canvas)
    el.style.setProperty('--grain', noise())
    const phone = matchMedia('(pointer: coarse)').matches || innerWidth < 700
    const fail = () => {
      if (dead) return
      dead = true
      el.classList.remove('ready')
      player.current?.stop()
      player.current = null
      stage?.dispose()
      stage = null
      setFlat(true)
    }
    canvas.addEventListener('webglcontextlost', fail)
    createStage(canvas, { high: !phone, dead: () => dead })
      .then((made) => {
        if (!made) return
        if (dead) return made.dispose()
        stage = made
        player.current = play({ host: el, stage, recording: record, onState: setS })
        if (import.meta.env.DEV) window.__band = { stage, player: player.current }
        requestAnimationFrame(() => requestAnimationFrame(() => !dead && el.classList.add('ready')))
      })
      .catch(fail)
    return () => {
      dead = true
      player.current?.stop()
      player.current = null
      el.classList.remove('ready')
      stage?.dispose()
      canvas.remove()
    }
  }, [record])

  // Without 3D the words still turn, over the still picture
  const go = (i) => (player.current ? player.current.go(i) : setS((was) => ({ ...was, moment: i })))
  const { moment, phase, part, holding } = s
  const ended = phase === 'warmed' || phase === 'told'
  const line = [t.whole, t.layers, null, ended ? (phase === 'told' ? t.still : t.warmed) : t.cooling][moment]
  const working = moment === 3 && (flat || phase !== 'idle')

  return (
    <div className={`band ${record ? 'record' : ''}`} ref={host}>
      <div className="poster"><Poster /></div>
      <Village />
      <div className="stage" ref={area} role="img" aria-label={t.stage} />
      <svg className="lines" aria-hidden="true">
        {['esp', 'resistor', 'probe'].map((k) => <line key={k} className={k} style={{ opacity: 0 }} />)}
      </svg>
      {!record && (
        <header>
          <a className="brand" href="#/" lang="hi">ऊष्मा</a>
          {langs}
        </header>
      )}

      {['esp', 'probe', 'resistor'].map((k) => (
        <p key={k} className={`label ${k} ${WOKWI_URL ? 'up' : ''}`} hidden={record} aria-hidden={moment !== 2 || (part !== 'all' && part !== k)}>
          <b>{t[k][0]}<i>:</i></b> {t[k][1]}
        </p>
      ))}

      {!record && (
        <main>
          {flat && moment === 2 && ['esp', 'probe', 'resistor'].map((k) => <p className="part" key={k}><b>{t[k][0]}:</b> {t[k][1]}</p>)}
          <div aria-live="polite">
            {line && (moment < 3 || working) && <h1 className="say" key={line}>{line}</h1>}
          </div>
          {working && (
            <div className="do">
              {!ended && (phase === 'cold' || holding) && (
                <button
                  className="hold"
                  onPointerDown={(e) => {
                    if (e.button) return
                    try { e.currentTarget.setPointerCapture(e.pointerId) } catch {}
                    player.current?.hold(true)
                  }}
                  onPointerUp={() => player.current?.hold(false)}
                  onPointerCancel={() => player.current?.hold(false)}
                  onKeyDown={(e) => e.key === 'Enter' && player.current?.hold(true)}
                  onKeyUp={(e) => e.key === 'Enter' && player.current?.hold(false)}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  {t.hold}
                </button>
              )}
              {ended && <button onClick={() => player.current?.again()}>{t.again}</button>}
              {(ended || flat) && <a href="#/night">{t.night}</a>}
            </div>
          )}
        </main>
      )}

      {!record && WOKWI_URL && moment === 2 && (
        <a className="run" href={WOKWI_URL} target="_blank" rel="noopener noreferrer">{t.run}</a>
      )}

      <footer>
        {!record && (
          <nav className="moments" aria-label={t.nav}>
            {t.moments.map((m, i) => (
              <button key={i} className={i === moment ? 'on' : ''} aria-current={i === moment ? 'step' : undefined} onClick={() => go(i)}>{m}</button>
            ))}
          </nav>
        )}
        <p className="concept">{t.concept}</p>
      </footer>
    </div>
  )
}
