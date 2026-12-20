// The four moments as one line from 0 to 3. Every pose is worked out from where we are on
// that line and nothing else, so going back retraces the way exactly.
import { clamp, lerp, smooth } from './bend'

// Slow start, soft settle: a hand, not a motor
const ease = (a, b, t) => {
  const x = clamp((t - a) / (b - a))
  return x * x * x * (x * (6 * x - 15) + 10)
}
const mix = (a, b, t) => (Array.isArray(a) ? a.map((v, i) => lerp(v, b[i], t)) : lerp(a, b, t))

// Four framings for a wide screen and four for a phone held upright.
// turn: yaw, pitch, roll. at: what the camera looks at (x, y). far: how far back it is.
const LYING = 0 // upright: the band stands as a worn loop, so ऊष्मा reads the right way up
const WIDE = [
  { turn: [0.22, 0.3, LYING], at: [-1.9, -0.5], far: 24, band: [0, 0, 0], pod: [-3, 3.9, 4, 0.08, 0.22, 0.07], lid: [4.5, 2.35, -2.6] },
  { turn: [-0.42, 0.4, 0], at: [-1.9, 0], far: 30.5, band: [0.9, -3.2, -4], pod: [-3, 3.9, 4, 0.08, 0.22, 0.07], lid: [4.5, 2.35, -2.6] },
  { turn: [-0.42, 0.4, 0], at: [0, 0], far: 13.8, band: [27, -2.4, -7], pod: [-1.6, 0.12, 3, -0.3, 0.14, 0.02], lid: [4.5, 2.35, -2.6] },
  { turn: [0.22, 0.24, LYING], at: [-1.9, -2.3], far: 30, band: [0, 0, 0], pod: [-3, 3.9, 4, 0.08, 0.22, 0.07], lid: [4.5, 2.35, -2.6] },
]
const TALL = [
  { turn: [0.22, 0.3, LYING], at: [0, -2.4], far: 52, band: [0, 0, 0], pod: [-1.7, 5.6, 4, 0.08, 0.22, 0.07], lid: [4.5, 2.5, -0.5] },
  { turn: [-0.5, 0.4, 0], at: [0, -1.9], far: 67, band: [-1.7, -2.4, -4], pod: [-2.0, 5.9, 4, 0.08, 0.22, 0.07], lid: [4.5, 2.5, -0.5] },
  { turn: [-0.5, 0.4, 0], at: [0, 0], far: 29.5, band: [24, -2, -6], pod: [-1.0, 3.9, 3, -0.12, 0.3, -1.5], lid: [4.5, 2.5, -0.5] },
  { turn: [0.22, 0.24, LYING], at: [0, -5.4], far: 58, band: [0, 0, 0], pod: [-1.7, 5.6, 4, 0.08, 0.22, 0.07], lid: [4.5, 2.5, -0.5] },
]

export const CYCLE = 4.6 // one pulse, from skin to radio, in seconds

// The pulse: along the yellow wire, a beat at the chip, out onto the antenna, gone.
export function pulse(time, dataLength, antLength, period = CYCLE) {
  const t = ((time % period) / period) * CYCLE
  const along = ease(0.15, 2.05, t)
  const out = smooth(2.5, 3.15, t)
  return {
    head: along * (dataLength + 0.02),
    glow: smooth(0.1, 0.35, t) * (1 - smooth(2.15, 2.6, t)),
    antHead: out * antLength,
    antGlow: smooth(2.42, 2.62, t) * (1 - smooth(3.15, 3.7, t)),
    wave: clamp((t - 3.05) / 1.45),
    part: t < 0.75 ? 'probe' : t < 1.75 ? 'resistor' : 'esp',
  }
}

export function poseAt(p, aspect, centred = false) {
  const tall = 1 - smooth(0.72, 1.2, aspect)
  const i = Math.min(2, Math.floor(p))
  const t = p - i
  const key = (n, k) => mix(WIDE[n][k], TALL[n][k], tall)
  // how far each thing has got from moment i to i + 1; small overlaps between them
  const go = [
    { turn: ease(0.1, 0.95, t), cam: ease(0.05, 0.9, t), band: ease(0.35, 0.98, t), pod: 1, lid: 1 },
    { turn: 1, cam: ease(0.08, 0.86, t), band: ease(0, 0.62, t), pod: ease(0.04, 0.82, t), lid: 1 },
    { turn: ease(0.24, 0.86, t), cam: ease(0.04, 0.8, t), band: ease(0.1, 0.5, t), pod: ease(0.06, 0.52, t), lid: 1 },
  ][i]
  const at = (k, g) => mix(key(i, k), key(i + 1, k), g)
  const [yaw, pitch, roll] = at('turn', go.turn)
  const [side, y] = at('at', go.cam)
  const x = centred ? side * 0.2 : side // no words beside it in record mode
  const far = at('far', go.cam)
  const parts = [
    { body: 1 - smooth(0.02, 0.3, t), open: ease(0.12, 0.56, t), slide: ease(0.3, 0.8, t), apart: ease(0.62, 1, t), lid: 0 },
    { body: 0, open: 1, slide: 1, apart: 1, lid: ease(0.46, 1, t) },
    { body: smooth(0.82, 1, t), open: 1 - ease(0.58, 0.9, t), slide: 1 - ease(0.36, 0.78, t), apart: 1 - ease(0.2, 0.56, t), lid: 1 - ease(0, 0.3, t) },
  ][i]
  // On a phone the pod needs room on the left while it slides out
  const room = tall * smooth(0.15, 1, parts.slide) * (1 - parts.apart)
  const inside = smooth(1.55, 2, p) * (1 - smooth(2, 2.3, p))
  return {
    yaw,
    pitch,
    roll,
    ...parts,
    band: at('band', go.band),
    pod: at('pod', go.pod),
    lidTo: at('lid', go.lid),
    cam: [x - 3 * room, y, far + 14 * room],
    look: [x - 3 * room, y, 0],
    pivot: mix([0, 0, 0], mix([0.5, 0, 3], [0, 0.6, 3], tall), smooth(1.2, 1.9, p) * (1 - smooth(2.05, 2.5, p))),
    inside,
    words: 1 - smooth(0.3, 0.46, Math.abs(p - Math.round(p))),
    working: smooth(2.62, 3, p),
    drift: 1 - smooth(0, 0.55, p) + smooth(2.75, 3, p),
  }
}

// The whole story once, for a screen recording. Seconds -> place on the line, warmth, spark.
const CUTS = [[0, 0], [1.5, 0], [4.5, 1], [5.5, 1], [7.9, 2], [13.6, 2], [16.3, 3], [30, 3]]
export function record(s) {
  const n = CUTS.findIndex(([at]) => at > s)
  const [a, from] = CUTS[(n < 0 ? CUTS.length : n) - 1]
  const [b, to] = n < 0 ? [a + 1, from] : CUTS[n]
  return {
    p: lerp(from, to, smooth(a, b, s)),
    warm: 1 - ease(16, 17.9, s),
    spark: clamp((s - 18.3) / 1.5),
    pulse: s - 7.7,
  }
}
