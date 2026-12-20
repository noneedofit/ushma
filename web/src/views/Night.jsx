import { useCallback, useEffect, useRef, useState } from 'react'
import { useT } from '../i18n'
import { locWord } from '../names'
import './night.css'

// Same limits as backend/src/ladder.py with its demo rules: 36.5, 36.0, 35.0,
// and a coached baby who hasn't warmed by 0.1 after 5 s also goes to the ASHA.
const limit = (t) => (t < 35 ? 3 : t < 36 ? 2 : t < 36.5 ? 1 : 0)
const WAIT_MS = 5000

// The backend's own Hindi voice (Amazon Polly), for the two moments that matter.
const AUDIO = 'https://ushma-audio-860777520308.s3.ap-south-1.amazonaws.com/audio/'
const VOICE = { 1: AUDIO + 'coach-family-3afb46f7.mp3', 3: AUDIO + 'referral-family-f733becd.mp3' }
const VOLUME = 0.32

// What the family and the ASHA are actually sent (backend/src/messages.py, shortened).
const SENT = [
  '',
  'शिशु को अभी अपनी छाती से, त्वचा से त्वचा लगाकर रखें। टोपी पहनाएँ, कंबल ओढ़ाएँ और स्तनपान कराएँ।',
  'शिशु को गर्माहट की ज़रूरत है। परिवार से अभी संपर्क करें।',
  '108 पर कॉल करें और तुरंत अस्पताल जाएँ।',
]

// [seconds, °C] for "Play the night"
const STORY = [[0, 37], [2, 37], [5, 36.4], [8.5, 36.4], [10.5, 35.8], [15.5, 35.6], [18, 34.8], [27, 34.6], [34, 36.8], [37, 36.9]]

const STARS = Array.from({ length: 46 }, (_, i) => ({ x: (i * 733) % 1600, y: ((i * i * 37 + i * 91) % 430) + 20, r: i % 5 ? 1.1 : 1.9, o: 0.16 + (i % 4) * 0.1 }))
const mix = (a, b, k) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k))})`

export default function Night({ onPhone, langs }) {
  const { t, lang } = useT()
  const n = t.night
  const [temp, setTemp] = useState(37)
  const [level, setLevel] = useState(0)
  const [off, setOff] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [told, setTold] = useState(false) // the ASHA has been alerted at least once
  const coached = useRef(37)
  const latest = useRef(37)
  const raf = useRef(0)
  const drag = useRef(null)
  const arc = useRef(null)
  const spark = useRef(null)
  const before = useRef(0)

  const put = useCallback((v) => {
    const next = Math.round(Math.min(38, Math.max(33, v)) * 10) / 10
    latest.current = next
    setOff(false)
    setTemp(next)
    setLevel((was) => {
      const now = limit(next)
      if (was === 0 && now === 1) coached.current = next
      return now === 0 ? 0 : Math.max(was, now)
    })
  }, [])

  // Coached, but still not warming.
  useEffect(() => {
    if (level !== 1 || off) return
    const id = setTimeout(() => {
      if (latest.current < coached.current + 0.1) setLevel(2)
    }, WAIT_MS)
    return () => clearTimeout(id)
  }, [level, off])

  useEffect(() => {
    if (level >= 2) setTold(true)
  }, [level])

  // The alert crosses the sky from the home to the ASHA.
  useEffect(() => {
    const from = before.current
    before.current = off ? 0 : level
    if (off || level < 2 || from >= 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const length = arc.current.getTotalLength()
    const dot = spark.current
    const start = performance.now()
    let id
    const step = (now) => {
      const x = Math.min(1, (now - start) / 1500)
      const p = arc.current.getPointAtLength(length * (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) ** 2))
      dot.setAttribute('transform', `translate(${p.x} ${p.y})`)
      dot.setAttribute('opacity', x < 1 ? 1 : 0)
      if (x < 1) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(id)
      dot.setAttribute('opacity', 0)
    }
  }, [level, off])

  // Voice: only while the night plays, quiet, fading in and out.
  useEffect(() => {
    if (!playing || muted || !VOICE[level]) return
    const a = new Audio(VOICE[level])
    a.volume = 0
    a.play().catch(() => {})
    const up = setInterval(() => {
      a.volume = Math.min(VOLUME, a.volume + 0.02)
      if (a.volume >= VOLUME) clearInterval(up)
    }, 60)
    return () => {
      clearInterval(up)
      let ticks = 0
      const down = setInterval(() => {
        ticks += 1
        a.volume = Math.max(0, a.volume - 0.03)
        if (a.volume === 0 || ticks >= 18) {
          a.pause()
          clearInterval(down)
        }
      }, 60)
    }
  }, [playing, muted, level])

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current)
    setPlaying(false)
  }, [])
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  const play = () => {
    if (playing) return stop()
    setLevel(0)
    put(37)
    setPlaying(true)
    const start = performance.now()
    const step = (now) => {
      const s = Math.max(0, (now - start) / 1000)
      const i = STORY.findIndex(([at]) => at > s)
      if (i < 0) return setPlaying(false)
      const [a, b] = STORY[i - 1]
      const [c, d] = STORY[i]
      const v = Math.round((b + ((d - b) * (s - a)) / (c - a)) * 10) / 10
      if (v !== latest.current) put(v)
      raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
  }

  const probe = () => {
    stop()
    if (off) return put(temp)
    setOff(true)
    setLevel(0)
  }

  const cold = Math.max(0, Math.min(1, (37 - temp) / 2.6))
  const say = off ? n.off : n.say[level]
  const sent = !off && lang !== 'hi' && SENT[level]

  return (
    <div className={`night ${off ? 'off' : `l${level}`}`}>
      <svg viewBox="0 44 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <radialGradient id="glow">
            <stop stopColor="#ffe496" stopOpacity=".62" />
            <stop offset=".4" stopColor="#ffc861" stopOpacity=".2" />
            <stop offset="1" stopColor="#ffc861" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g fill="#fff">
          {STARS.map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={s.r} opacity={s.o} />
          ))}
        </g>
        <ellipse className="fog" cx="980" cy="610" rx="620" ry="46" opacity={0.1 + 0.12 * cold} />
        <circle cx="428" cy="700" r="270" fill="url(#glow)" opacity={off ? 0 : 1 - 0.88 * cold} />
        <path className="land" d="M0 676C60 664 84 640 128 648S180 668 232 664 300 634 348 642 420 668 506 666 640 640 700 650 790 670 862 664 1010 648 1080 656 1180 628 1230 640 1330 668 1400 656 1520 634 1600 648V960H0Z" />
        <circle className="light hospital" cx="1385" cy="640" r="210" fill="url(#glow)" />
        <path className="near" d="M1290 728V598H1350V560H1424V598H1484V728Z" />
        <path className="pane hospital" d="M1306 616h26v20h-26zM1306 656h26v20h-26zM1374 580h26v20h-26zM1374 616h26v20h-26zM1374 656h26v20h-26zM1442 616h26v20h-26zM1442 656h26v20h-26zM1370 694h34v34h-34z" />
        <circle className="light asha" cx="942" cy="692" r="170" fill="url(#glow)" />
        <path className="near" d="M874 668 942 628 1010 668H998V740H886V668Z" />
        <path className="pane asha" d="M926 682h34v26h-34z" />
        <ellipse className="fog b" cx="700" cy="735" rx="760" ry="34" opacity={0.08 + 0.12 * cold} />
        <path className="near" d="M0 742C220 716 420 748 660 738S1080 722 1290 728 1500 738 1600 726V960H0Z" />
        <path className="road" pathLength="1" d="M541 785C700 800 820 764 1000 778S1240 792 1385 738" />
        <path className="near" d="M296 664 430 586 564 664H540V784H320V664Z" />
        <path d="M396 678h64v50h-64z" fill={off ? '#6d6672' : mix([255, 222, 132], [150, 170, 205], cold)} />
        <path className="frame" d="M428 678v50M396 703h64" />
        <path ref={arc} fill="none" d="M428 690C520 420 840 400 942 684" />
        <g ref={spark} opacity="0">
          <circle r="34" fill="url(#glow)" />
          <circle r="6" fill="#fff7dc" />
        </g>
        <text className="on" x="428" y="818">{n.home}</text>
        <text className={level >= 2 && !off ? 'on' : ''} x="942" y="818">{n.asha}</text>
        <text className={level === 3 && !off ? 'on' : ''} x="1385" y="818">{n.hospital}</text>
      </svg>

      <header>
        <a className="brand" href="#/" lang="hi">ऊष्मा</a>
        {langs}
      </header>

      <main>
        <p className="who">{n.who(locWord('Aarohi', lang))}</p>
        <p
          className="deg"
          onPointerDown={(e) => {
            stop()
            drag.current = { y: e.clientY, t: temp }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => drag.current && put(drag.current.t - (e.clientY - drag.current.y) / 90)}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        >
          {off ? '–' : `${temp.toFixed(1)}°`}
        </p>
        <div className="say" key={say} aria-live="polite">
          <h1>{say}</h1>
          {sent && <p lang="hi">{sent}</p>}
        </div>
        {told && <button className="link" onClick={onPhone}>{n.phone}</button>}
      </main>

      <footer>
        <div className="scale">
          <i style={{ left: '40%' }}>35</i>
          <i style={{ left: '60%' }}>36</i>
          <i style={{ left: '70%' }}>36.5</i>
          <input
            type="range"
            min="33"
            max="38"
            step="0.1"
            value={temp}
            aria-label={n.slider}
            onChange={(e) => {
              stop()
              put(+e.target.value)
            }}
          />
        </div>
        {playing ? (
          <button onClick={() => setMuted(!muted)}>{muted ? n.unmute : n.mute}</button>
        ) : (
          <button onClick={probe}>{off ? n.putBack : n.takeOff}</button>
        )}
        <button onClick={play}>{playing ? t.stop : n.play}</button>
      </footer>
    </div>
  )
}
