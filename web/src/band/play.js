// Moves the story: scroll, swipe, keys, drag and hold in; poses, labels and village out.
// It draws only while something is moving.
import { clamp, lerp, smooth } from './bend'
import { poseAt, pulse, record } from './story'

const WAIT = 5 // seconds without warmth before the ASHA is told, as on #/night
const SPARK = 1.5
const still = matchMedia('(prefers-reduced-motion: reduce)')

export function play({ host, stage, recording, onState }) {
  const $ = (q) => host.querySelector(q)
  const area = $('.stage')
  const village = $('.village')
  const main = $('main')
  const spark = $('.spark')
  const labels = (recording ? [] : ['esp', 'resistor', 'probe']).map((k) => ({ k, el: $(`.label.${k}`), line: $(`.lines .${k}`) }))
  const offs = []
  const on = (el, type, fn, opts) => {
    el.addEventListener(type, fn, opts)
    offs.push(() => el.removeEventListener(type, fn, opts))
  }

  let p = 0
  let v = 0
  let goal = 0
  let turn = [0, 0]
  let spin = [0, 0]
  let warm = 1
  let phase = 'idle' // idle, cooling, cold, warmed, told
  let waited = 0
  let flown = -1
  let holding = false
  let resting = false // a hand still down after the baby is warm
  let deaf = 0
  let beat = 0
  let grab = null
  let snap = 0
  let way = 0
  let clock = 0
  let started = 0
  let raf = 0
  let last = 0
  let slow = 0
  let size = [1, 1]
  let one = false
  let seen = ''
  let seenVillage = null

  const tell = (part) => {
    const s = { moment: Math.round(recording ? p : goal), phase, part: one ? part : 'all', one, holding }
    const k = JSON.stringify(s)
    if (k !== seen) onState(s)
    seen = k
  }

  // ------------------------------------------------------------ one frame
  function frame(now) {
    raf = 0
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
    // A phone that can't keep up gives up effects first, then sharpness; never form.
    if (last) {
      slow = lerp(slow, Math.min(now - last, 250), 0.05)
      if (slow > 27 && stage.lower()) slow = 0
    }
    // the story's own waits keep real time, even where frames are slow
    const real = last ? Math.min(0.5, (now - last) / 1000) : dt
    last = now
    clock += dt

    let w = warm
    let fly = flown
    if (recording) {
      started ||= now
      const r = record((now - started) / 1000)
      p = r.p
      w = r.warm
      fly = r.spark > 0 ? r.spark : -1
      beat = Math.max(0, r.pulse)
    } else {
      step(dt, real)
      w = warm
      fly = flown
    }

    const pose = poseAt(p, size[0] / size[1], recording)
    const calm = still.matches
    if (!calm) {
      pose.yaw += Math.sin(clock * 0.31) * 0.075 * pose.drift
      pose.pitch += Math.sin(clock * 0.23 + 1) * 0.022 * pose.drift
    }
    pose.turn = turn
    pose.warm = 1 - (1 - smooth(0, 1, w)) * pose.working
    const pl = pulse(calm ? 1.3 : beat, stage.circuit.dataLength, stage.circuit.antLength, one ? 9 : undefined)
    const lit = smooth(1.86, 2, p) * (1 - smooth(2, 2.12, p))
    Object.assign(pose, { head: pl.head, glow: pl.glow * lit, antHead: pl.antHead, antGlow: pl.antGlow * lit, wave: pl.wave, waveOn: calm ? 0 : lit })
    stage.set(pose)
    stage.render()

    const cold = 1 - w
    const look = pose.working ? [pose.working.toFixed(3), cold.toFixed(3)].join() : ''
    if (look !== seenVillage) {
      // its blur is costly to repaint, so touch it only when it changes
      village.style.visibility = look ? 'visible' : 'hidden'
      village.style.opacity = pose.working
      village.style.setProperty('--window', `rgb(${[[255, 150], [222, 170], [132, 205]].map(([a, b]) => Math.round(lerp(a, b, cold)))})`)
      village.style.setProperty('--hearth', 1 - 0.88 * cold)
      seenVillage = look
    }
    if (main) main.style.opacity = pose.words
    village.classList.toggle('lit', fly >= 0.94)
    if (fly >= 0 && fly < 1 && !calm) {
      const e = fly < 0.5 ? 2 * fly * fly : 1 - 2 * (1 - fly) ** 2
      const arc = $(size[0] < size[1] * 0.8 ? '.arc.tall' : '.arc.wide')
      const q = arc.getPointAtLength(arc.getTotalLength() * e)
      spark.setAttribute('transform', `translate(${q.x} ${q.y})`)
      spark.setAttribute('opacity', smooth(0, 0.06, fly))
    } else spark.setAttribute('opacity', 0)

    const part = calm ? ['probe', 'resistor', 'esp'][Math.floor(beat / 3) % 3] : pl.part
    draw(pose.inside, part)
    tell(part)
    if (busy()) wake()
    else last = 0
  }

  function step(dt, real) {
    if (snap && performance.now() > snap) {
      snap = 0
      goal = clamp(way > 0 ? Math.ceil(goal - 0.08) : Math.floor(goal + 0.08), 0, 3)
    }
    // critically damped, with a speed limit: slow start, soft settle
    if (p !== goal && !still.matches) {
      const T = 0.4
      const top = 0.62
      const o = 2 / T
      const x = o * dt
      const k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
      const gap = clamp(p - goal, -top * T, top * T)
      const to = p - gap
      const m = (v + o * gap) * dt
      v = (v - o * m) * k
      p = to + (gap + m) * k
      if (Math.abs(p - goal) < 0.0008 && Math.abs(v) < 0.004) {
        p = goal
        v = 0
      }
    }
    // the hand's turn: carries on a little, and comes home when the story moves
    if (!grab?.turning) {
      const moving = Math.abs(p - goal) > 0.02
      for (const i of [0, 1]) {
        turn[i] += spin[i] * dt
        spin[i] *= Math.exp(-4.5 * dt)
        if (Math.abs(spin[i]) < 0.004) spin[i] = 0
        if (moving) {
          if (!i) turn[0] = Math.atan2(Math.sin(turn[0]), Math.cos(turn[0]))
          turn[i] *= Math.exp(-3.2 * dt)
          if (Math.abs(turn[i]) < 0.0005) turn[i] = 0
        }
      }
      turn[1] = clamp(turn[1], -0.75, 0.75)
    }
    beat = p > 1.9 && p < 2.1 ? beat + dt : 0

    // Working: cools, waits, and either a hand warms it or the ASHA is told
    if (p > 2.97 && goal === 3) {
      if (phase === 'idle') phase = 'cooling'
      if (phase === 'cooling' || phase === 'cold') {
        warm = clamp(warm + (holding ? real / 2.8 : -real / 2.6))
        if (warm < 0.3) phase = 'cold'
        if (phase === 'cold' && !holding) waited += real
        else if (holding) waited = 0
        if (holding && warm >= 1) {
          phase = 'warmed'
          holding = false // the button leaves the page now, so it never hears the hand lift
          resting = true
        }
        else if (waited > WAIT) {
          phase = 'told'
          flown = 0
        }
      } else if (phase === 'told') {
        warm = Math.max(0, warm - dt / 2)
        flown = Math.min(1, flown + real / SPARK)
      }
    } else if (p < 2.9) {
      phase = 'idle'
      warm = Math.min(1, warm + dt / 0.7)
      waited = 0
      flown = -1
      holding = false
    }
  }

  // Labels: fixed words, a fine line that follows the part
  function draw(inside, part) {
    for (const { k, el, line } of labels) {
      const a = stage.project(k)
      const o = inside * a.facing * (one && k !== part ? 0 : 1)
      el.style.opacity = o
      line.style.opacity = o
      if (o < 0.005) continue
      const r = el.getBoundingClientRect()
      const x = clamp(a.x, r.left + 4, r.right - 4)
      const y = a.y < r.top ? r.top - 8 : r.bottom + 8
      line.setAttribute('x1', x)
      line.setAttribute('y1', y)
      line.setAttribute('x2', a.x)
      line.setAttribute('y2', a.y)
    }
  }

  const busy = () => {
    if (recording) return true
    if (still.matches) return (p === 2 && one) || (p === 3 && (phase === 'cooling' || phase === 'cold' || (phase === 'told' && (flown < 1 || warm > 0))))
    return p !== goal || snap > 0 || spin[0] || spin[1] || p < 0.5 || p === 2 || p > 2.75
  }
  const wake = () => {
    if (!raf && !document.hidden) raf = requestAnimationFrame(frame)
  }

  // ------------------------------------------------------------ moving between moments
  let swap = 0
  function go(i) {
    i = clamp(i, 0, 3)
    snap = 0
    if (still.matches && i !== p) {
      goal = i
      host.classList.add('swap')
      clearTimeout(swap)
      swap = setTimeout(() => {
        p = goal
        turn = [0, 0]
        wake()
        requestAnimationFrame(() => requestAnimationFrame(() => host.classList.remove('swap')))
      }, 240)
    } else goal = i
    wake()
  }
  const nudge = (d) => {
    if (still.matches) return
    // turning back starts from where the object is, not from where it was heading
    if (Math.sign(d) !== way) goal = p
    // one click of a wheel is one moment: more clicks wait until it has nearly arrived
    else if (!snap && Math.abs(goal - p) > 0.3) return
    way = Math.sign(d)
    goal = clamp(goal + d, 0, 3)
    snap = performance.now() + 170
    wake()
  }

  const hold = (yes) => {
    if (yes === holding || (yes && phase !== 'cooling' && phase !== 'cold')) return
    holding = yes
    wake()
  }

  if (!recording) {
    let wheeled = 0
    on(host, 'wheel', (e) => {
      e.preventDefault()
      const d = clamp(e.deltaMode ? e.deltaY * 33 : e.deltaY, -120, 120)
      if (!still.matches) return nudge(d / 900)
      if (Math.abs(d) < 4 || e.timeStamp - wheeled < 650) return
      wheeled = e.timeStamp
      go(Math.round(goal) + Math.sign(d))
    }, { passive: false })

    on(window, 'keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const i = Math.round(goal)
      const to = { ArrowDown: i + 1, ArrowRight: i + 1, PageDown: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, PageUp: i - 1, Home: 0, End: 3 }[e.key]
      if (to !== undefined) {
        e.preventDefault()
        go(to)
      } else if (e.key === ' ' && goal === 3 && !e.target.closest?.('a, button:not(.hold)')) {
        e.preventDefault()
        if (!e.repeat) hold(true)
      }
    })
    on(window, 'keyup', (e) => {
      if (e.key !== ' ' && e.key !== 'Enter') return
      hold(false)
      resting = false
    })
    on(window, 'blur', () => hold(false))
    on(window, 'pointerup', () => {
      hold(false)
      // "Cool again" appears under the finger that did the warming: lifting it is not a press
      if (resting) deaf = performance.now() + 400
      resting = false
    })

    on(area, 'pointerdown', (e) => {
      if (e.button || grab) return
      try { area.setPointerCapture(e.pointerId) } catch {}
      spin = [0, 0]
      grab = { id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, t: e.timeStamp, from: goal, touch: e.pointerType !== 'mouse' }
      grab.timer = setTimeout(() => {
        if (grab && !grab.way && goal === 3 && stage.touches(grab.x, grab.y)) {
          grab.way = 'hold'
          hold(true)
        }
      }, 250)
      wake()
    })
    on(area, 'pointermove', (e) => {
      if (!grab || e.pointerId !== grab.id) return
      const dx = e.clientX - grab.x
      const dy = e.clientY - grab.y
      if (!grab.way && Math.hypot(dx, dy) >= 6) {
        clearTimeout(grab.timer)
        grab.way = grab.touch && Math.abs(dy) > Math.abs(dx) ? 'story' : 'turn'
        grab.turning = grab.way === 'turn'
        grab.lx = e.clientX
        grab.ly = e.clientY
      }
      const ms = Math.max(1, e.timeStamp - grab.t)
      if (grab.way === 'turn') {
        const a = (e.clientX - grab.lx) * 0.0085
        const b = grab.touch ? 0 : (e.clientY - grab.ly) * 0.006
        turn = [turn[0] + a, clamp(turn[1] + b, -0.75, 0.75)]
        spin = [lerp(spin[0], (a / ms) * 1000, 0.4), lerp(spin[1], (b / ms) * 1000, 0.4)]
      } else if (grab.way === 'story' && !still.matches) {
        goal = clamp(grab.from - dy / (size[1] * 0.5), Math.max(0, grab.from - 1), Math.min(3, grab.from + 1))
        snap = 0
      }
      grab.lx = e.clientX
      grab.ly = e.clientY
      grab.t = e.timeStamp
      wake()
    })
    const drop = (e) => {
      if (!grab || e.pointerId !== grab.id) return
      clearTimeout(grab.timer)
      const { way, from, y, t } = grab
      grab = null
      if (way === 'hold') hold(false)
      if (way === 'turn' && e.timeStamp - t > 80) spin = [0, 0]
      if (way === 'story') {
        if (e.type === 'pointercancel') go(Math.round(from))
        else {
          const d = y - e.clientY
          go(Math.round(from) + (Math.abs(d) > 34 ? Math.sign(d) : 0))
        }
      }
      wake()
    }
    on(area, 'pointerup', drop)
    on(area, 'pointercancel', drop)
    on(area, 'contextmenu', (e) => e.preventDefault())
  }

  // ------------------------------------------------------------ the page around it
  const resize = () => {
    const w = host.clientWidth
    const h = host.clientHeight
    if (!w || !h) return
    size = [w, h]
    one = size[0] < 900 || size[1] < 500
    host.classList.toggle('one', one)
    stage.resize(size[0], size[1], Math.min(2, devicePixelRatio))
    wake()
  }
  on(window, 'resize', resize)
  on(document, 'visibilitychange', () => {
    last = 0
    hold(false)
    wake()
  })
  on(still, 'change', () => {
    if (still.matches && p !== goal) {
      p = goal
      v = 0
    }
    wake()
  })
  resize()

  return {
    go,
    hold,
    wake,
    again() {
      if (performance.now() < deaf) return
      warm = 1
      waited = 0
      flown = -1
      phase = 'cooling'
      wake()
    },
    // for tests and stills
    put(at, more = {}) {
      p = goal = at
      v = 0
      if ('warm' in more) warm = more.warm
      if ('beat' in more) beat = more.beat
      wake()
    },
    force(end) {
      phase = end
      warm = end === 'warmed' ? 1 : 0
      flown = end === 'told' ? 0 : -1
      wake()
    },
    get state() {
      return { p, goal, phase, warm, waited, flown, holding, turn, running: raf > 0, one, slow }
    },
    stop() {
      cancelAnimationFrame(raf)
      clearTimeout(swap)
      clearTimeout(grab?.timer)
      raf = -1
      offs.forEach((f) => f())
    },
  }
}
