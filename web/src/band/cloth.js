// The soft parts: quilted band, pocket, thread and fuzz, all in flat space (see bend.js).
import * as THREE from 'three'
import { S0, S1, clamp, lerp, rigidToFlat, seat, smooth } from './bend'
import { fbm, noise, rng } from './textures'
import { podOutline, podSkin, POD_LIFT } from './shapes'

const HALF = 2 // half the band's width, cm
const HEM = 1.63 // where the edge stitching runs
const THICK = 0.19
const QUILT = 1.64 // diamond size
export const PROBE_S = 4.35
const CHANNEL = [2.95, PROBE_S]
const TILE = 0.86

const gauss = (x, w) => Math.exp(-(x * x) / (w * w))

// 0 on a quilting line, 1 in the middle of a diamond
const soft = (x) => Math.max(0, Math.sqrt(x * x + 0.035) - 0.187)
const quilt = (s, v) => soft(Math.sin((Math.PI * (s + v)) / QUILT)) * soft(Math.sin((Math.PI * (s - v)) / QUILT)) * 1.45
// Where the quilting gives way to plain cloth: pocket, lead channel, closure
function plain(s, v) {
  const pocket = smooth(3.45, 2.75, Math.abs(s - 0.05))
  const run = smooth(0.62, 0.4, Math.abs(v)) * smooth(CHANNEL[0] - 0.4, CHANNEL[0], s) * smooth(CHANNEL[1] + 0.9, CHANNEL[1] + 0.6, s)
  const spot = smooth(1.12, 0.92, Math.hypot(s - PROBE_S, v))
  const flap = smooth(S1 - 1.25, S1 - 0.95, s)
  const tuck = smooth(S0 + 1.25, S0 + 0.95, s)
  return Math.max(pocket, run, spot, flap, tuck)
}
const halfWidth = (s) => {
  const d = Math.min(s - S0, S1 - s)
  const r = 0.85
  const k = d < r ? HALF - r + Math.sqrt(Math.max(0, r * r - (r - d) ** 2)) : HALF
  return k + (noise(s * 0.9, 4) - 0.5) * 0.07 + (noise(s * 3.1, 8) - 0.5) * 0.025
}
const endThin = (s) => {
  const d = Math.min(s - S0, S1 - s)
  return Math.sqrt(clamp(1 - (1 - clamp(d / 0.22)) ** 2))
}
// The hem pulls in at every stitch, so the edge puckers.
const pucker = (s, v) => gauss(Math.abs(v) - HEM, 0.3) * (Math.sin(s * 11.6 + 2.4 * noise(s * 1.3, 2)) * 0.5 + noise(s * 6, v > 0 ? 1 : 5) - 0.5)

// Washed cotton never lies quite flat: short creases, pinched on one side, and fewer
// of them where the cloth is stretched over the body.
export const wrinkle = (s, v) => {
  // they run across the band, the way it bends, and come and go
  const a = noise(s * 2.1 + v * 0.5 + 40, v * 0.3 + 7)
  const b = noise(s * 3.7 - v * 0.7 + 11, v * 0.45 + 3)
  const come = smooth(0.4, 0.7, noise(s * 0.9 + 3, v * 0.8 + 20))
  const ridge = (n, w) => Math.max(0, 1 - Math.abs(n - 0.5) / w) ** 1.6
  return come * (0.03 * ridge(a, 0.16) + 0.018 * ridge(b, 0.17)) - 0.006
}

// Height of the outer cloth above the skin (n)
export function outer(s, v) {
  const w = halfWidth(s)
  const e = clamp(Math.abs(v) / w)
  const round = (1 - e ** 7) ** 0.5
  const inHem = smooth(HEM, HEM - 0.28, Math.abs(v))
  const p = plain(s, v)
  let h = THICK * (0.5 + 0.5 * round)
  h += inHem * (1 - p) * (0.085 * quilt(s, v) ** 0.8 - 0.022)
  h -= 0.036 * gauss(Math.abs(v) - HEM, 0.1) // the thread bites in
  h += 0.02 * smooth(HEM, HEM + 0.15, Math.abs(v)) * round // and the edge rolls up beyond it
  h += 0.03 * pucker(s, v) * round + wrinkle(s, v) * (1 - 0.45 * p) * round
  // the lead's channel, a soft ridge between two rows of stitches
  const on = smooth(CHANNEL[0] - 0.5, CHANNEL[0] + 0.1, s) * smooth(CHANNEL[1] + 0.5, CHANNEL[1] - 0.2, s)
  h += on * (0.15 * gauss(v, 0.27) - 0.02 * gauss(Math.abs(v) - 0.36, 0.07))
  const d = Math.hypot(s - PROBE_S, v)
  h += 0.1 * smooth(0.86, 0.42, d) - 0.025 * gauss(d - 0.86, 0.09)
  // closure: a stitched rectangle holds the hidden fastening
  h -= 0.03 * gauss(s - (S1 - 1.02), 0.06) * inHem
  // creases: long soft folds, stronger where the band bends most and at the overlap
  const bendy = 0.35 + 0.65 * gauss(s - 5.8, 2.2) + 0.5 * gauss(s + 5.8, 2.6)
  h += (1 - 0.75 * p) * bendy * (0.075 * (fbm(s * 1.7 + v * 0.35, v * 0.5 + 9) - 0.5) + 0.022 * (noise(s * 4.2 + v * 1.1, v * 0.9) - 0.5)) * round
  h *= endThin(s)
  const roundIn = (1 - e ** 9) ** 0.5
  return lerp(THICK * 0.46, h, roundIn)
}
// The face against the skin: flatter, softly quilted, with a seat for the probe
export function inner(s, v) {
  const w = halfWidth(s)
  const e = clamp(Math.abs(v) / w)
  const p = Math.max(plain(s, v), 0)
  const inHem = smooth(HEM, HEM - 0.25, Math.abs(v))
  const d = Math.hypot(s - PROBE_S, v)
  let h = 0.03 - 0.03 * inHem * (1 - p) * quilt(s, v) ** 0.5 + 0.035 * gauss(Math.abs(v) - HEM, 0.07)
  h += 0.03 * gauss(d - 0.98, 0.07) - 0.07 * gauss(d - 0.74, 0.13) + 0.02 * smooth(0.6, 0.5, d)
  h += 0.02 * gauss(s - (S1 - 1.02), 0.06) * inHem
  h += 0.05 * (fbm(s * 1.4, v * 0.8 + 30) - 0.5) + 0.02 * pucker(s + 3, v) - 0.6 * wrinkle(s + 13, v) * smooth(0.95, 1.3, d)
  return lerp(THICK * 0.46, h, (1 - e ** 8) ** 0.5 * endThin(s))
}
const shadeOuter = (s, v) => {
  const inHem = smooth(HEM, HEM - 0.2, Math.abs(v))
  const p = plain(s, v)
  let a = lerp(1, 0.84 + 0.16 * quilt(s, v) ** 0.4, inHem * (1 - p))
  a *= 1 - 0.18 * gauss(Math.abs(v) - HEM, 0.1)
  return a * (0.93 + 0.13 * fbm(s * 0.7, v * 0.7 + 5))
}

export function bandGeometry(detail) {
  const ns = Math.round(820 * detail)
  const half = Math.round(58 * detail)
  const ring = half * 2
  const pos = new Float32Array((ns + 1) * ring * 3)
  const uv = new Float32Array((ns + 1) * ring * 2)
  const col = new Float32Array((ns + 1) * ring * 3)
  for (let i = 0; i <= ns; i++) {
    const s = S0 + ((S1 - S0) * i) / ns
    const w = halfWidth(s)
    for (let j = 0; j < ring; j++) {
      const out = j < half
      // bunch the samples towards the edges, where the cloth turns over
      const t = out ? (j + 0.5) / half : (j - half + 0.5) / half
      const c = Math.sin((t - 0.5) * Math.PI)
      const v = (out ? 1 : -1) * lerp((t - 0.5) * 2, c, 0.55) * w * 0.9995
      const n = (out ? outer(s, v) : inner(s, v)) + seat(v)
      const k = (i * ring + j) * 3
      pos[k] = s
      pos[k + 1] = v
      pos[k + 2] = n
      const a = out ? shadeOuter(s, v) : 0.93 * (1 - 0.18 * gauss(Math.abs(v) - HEM, 0.09))
      col[k] = a
      col[k + 1] = a * lerp(0.965, 1, a)
      col[k + 2] = a * lerp(0.93, 1, a)
      uv[(i * ring + j) * 2] = s / TILE
      uv[(i * ring + j) * 2 + 1] = (v + (noise(s * 0.6, 3) - 0.5) * 0.12) / TILE
    }
  }
  const idx = []
  for (let i = 0; i < ns; i++)
    for (let j = 0; j < ring; j++) {
      const a = i * ring + j
      const b = i * ring + ((j + 1) % ring)
      idx.push(a, a + ring, b, b, a + ring, b + ring)
    }
  return finish(pos, uv, col, idx)
}

function finish(pos, uv, col, idx) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// ---------------------------------------------------------------- pocket
// A cradle stitched round the pod on three sides. The fourth, towards the baby's
// back, is the mouth: pod, lead and probe slide out through it together.
const MOUTH = 0.34
const SWEEP = 0.95 // over this angle the opening curves down from the pod to the band
const reach = (f) => {
  const t = clamp((Math.PI - MOUTH - Math.abs(f)) / SWEEP)
  return 0.02 + 0.98 * (1 - (1 - t) ** 2) ** 0.62
}
const podFlat = (f, rho, out, z) => {
  const r = podOutline(f)
  const x = Math.cos(f) * (r * rho + out)
  const y = Math.sin(f) * (r * rho + out)
  const p = rigidToFlat(x, y, (z ?? podSkin(Math.min(rho, 1))) - 0.038 * x * x + POD_LIFT)
  p[2] = Math.max(p[2], outer(p[0], p[1]) + seat(p[1]) + 0.02)
  return new THREE.Vector3(...p)
}
function pocketRib(f) {
  const r = (Math.abs(Math.cos(f) / 2.92) ** 3.1 + Math.abs(Math.sin(f) / 1.86) ** 3.1) ** (-1 / 3.1)
  const s = r * Math.cos(f)
  const v = r * Math.sin(f)
  const ground = (k) => new THREE.Vector3(s * k, v * k, outer(s * k, v * k) + seat(v * k))
  const a = ground(1)
  a.z -= 0.02
  const b = ground(0.985)
  b.z += 0.07
  return new THREE.CatmullRomCurve3([a, b, podFlat(f, 1, 0.1, -0.12), podFlat(f, 1, 0.085, 0.12), podFlat(f, 0.965, 0.07), podFlat(f, 0.9, 0.075), podFlat(f, 0.855, 0.062)], false, 'centripetal')
}

export function pocketGeometry(detail) {
  const nf = Math.round(330 * detail)
  const nq = Math.round(34 * detail)
  const pos = []
  const uv = []
  const col = []
  const idx = []
  const rim = []
  const f0 = -Math.PI + MOUTH
  for (let i = 0; i <= nf; i++) {
    const f = f0 + (i / nf) * (Math.PI * 2 - 2 * MOUTH)
    const rib = pocketRib(f)
    const L = rib.getLength()
    const most = reach(f)
    for (let j = 0; j <= nq; j++) {
      const q = (j / nq) * most
      const p = rib.getPointAt(q)
      // gathers: cloth eased around a curve folds a little, most halfway up
      const g = Math.sin(Math.PI * q) ** 1.5
      p.z += g * (0.034 * (noise(f * 7 + 20, q * 1.4) - 0.5) + 0.016 * Math.sin(f * 34 + 5 * noise(f * 3, 1)) * (1 - q))
      p.z += 0.03 * gauss(q - most + 0.14, 0.06) - 0.022 * gauss(q - most + 0.24, 0.03) // hem roll, then its stitch line
      pos.push(p.x, p.y, p.z)
      const arc = f * 2.1
      uv.push((arc * 1.05) / TILE, (q * L) / TILE)
      const a = (0.6 + 0.4 * smooth(0, 0.2, q)) * (1 - 0.2 * gauss(q - most + 0.24, 0.04)) * (0.96 + 0.08 * noise(f * 3, q * 3))
      col.push(a, a * lerp(0.965, 1, a), a * lerp(0.93, 1, a))
      if (j === nq) rim.push(p.clone())
    }
  }
  for (let i = 0; i < nf; i++)
    for (let j = 0; j < nq; j++) {
      const a = i * (nq + 1) + j
      idx.push(a, a + nq + 1, a + 1, a + 1, a + nq + 1, a + nq + 2)
    }
  const face = finish(pos, uv, col, idx)
  // One bound edge: up from the band at the mouth, round the opening, and down again
  const line = []
  for (let k = 0; k < rim.length; k += Math.max(2, Math.round(3 * detail))) line.push(rim[k])
  return { face, binding: tube(line, 0.058, Math.round(520 * detail), 12, true) }
}

export function tube(points, r, seg, sides, cloth) {
  const curve = points.isCurve ? points : new THREE.CatmullRomCurve3(points, false, 'centripetal')
  const g = new THREE.TubeGeometry(curve, seg, r, sides)
  if (cloth) {
    const L = curve.getLength()
    const uv = g.attributes.uv
    const col = new Float32Array(uv.count * 3).fill(0.96)
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * L) / TILE, (uv.getY(i) * r * 6.28) / TILE)
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  }
  return g
}

// ---------------------------------------------------------------- thread
// Each stitch is a short plump bead of thread, half sunk in the cloth, none quite alike.
function stitches(lines, sides) {
  const r = rng(23)
  const pos = []
  const nor = []
  const idx = []
  const K = 7
  const A = new THREE.Vector3()
  const B = new THREE.Vector3()
  const up = new THREE.Vector3(0, 0, 1)
  const t = new THREE.Vector3()
  const b = new THREE.Vector3()
  const n = new THREE.Vector3()
  for (const { curve, len, gap, rad } of lines) {
    const L = curve.getLength()
    for (let d = gap / 2; d + len < L; ) {
      const l = len * (0.82 + r() * 0.34)
      curve.getPointAt(clamp(d / L), A)
      curve.getPointAt(clamp((d + l) / L), B)
      t.subVectors(B, A).normalize()
      b.crossVectors(up, t).normalize()
      n.crossVectors(t, b)
      const skew = (r() - 0.5) * 0.24 * l
      A.addScaledVector(b, skew)
      B.addScaledVector(b, -skew)
      const rr = rad * (0.82 + r() * 0.3)
      const base = pos.length / 3
      for (let i = 0; i <= K; i++) {
        const q = i / K
        const fat = (i === 0 || i === K ? 0.6 : 1) * rr
        const rise = Math.sin(Math.PI * q) ** 0.45 * rr * 0.8 - rr * 0.5
        for (let j = 0; j < sides; j++) {
          const a = (j / sides) * Math.PI * 2
          const ca = Math.cos(a)
          const sa = Math.sin(a)
          const end = Math.cos(Math.PI * q) * -0.7
          pos.push(
            lerp(A.x, B.x, q) + b.x * ca * fat + n.x * (sa * fat + rise),
            lerp(A.y, B.y, q) + b.y * ca * fat + n.y * (sa * fat + rise),
            lerp(A.z, B.z, q) + b.z * ca * fat + n.z * (sa * fat + rise),
          )
          const m = 1 / Math.hypot(1, end)
          nor.push((b.x * ca + n.x * sa + t.x * end) * m, (b.y * ca + n.y * sa + t.y * end) * m, (b.z * ca + n.z * sa + t.z * end) * m)
        }
      }
      for (let i = 0; i < K; i++)
        for (let j = 0; j < sides; j++) {
          const p = base + i * sides + j
          const q = base + i * sides + ((j + 1) % sides)
          idx.push(p, q, p + sides, q, q + sides, p + sides)
        }
      d += l + gap * (0.75 + r() * 0.55)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setIndex(idx)
  return g
}

const onBand = (pts, side = outer, off = 0.012) => {
  const sign = side === outer ? 1 : -1
  return new THREE.CatmullRomCurve3(pts.map(([s, v]) => new THREE.Vector3(s, v, side(s, v) + seat(v) + sign * off)))
}
const ringPts = (s, v, r, n = 40) => Array.from({ length: n + 1 }, (_, i) => [s + r * Math.cos((i / n) * 6.2832), v + r * Math.sin((i / n) * 6.2832)])

export function threadGeometry(detail) {
  const sides = detail < 0.8 ? 4 : 6
  const lines = []
  const add = (curve, len = 0.23, gap = 0.1, rad = 0.02) => lines.push({ curve, len, gap, rad })
  const row = (v, a, b, side) => {
    const pts = []
    for (let s = a; s <= b; s += 0.12) pts.push([s, v + (noise(s * 1.7, v * 3) - 0.5) * 0.045])
    return onBand(pts, side)
  }
  for (const v of [HEM, -HEM]) {
    add(row(v, S0 + 0.5, S1 - 0.35, outer))
    add(row(v, S0 + 0.5, S1 - 0.35, inner))
  }
  // quilting thread, finer, only where the cloth is quilted
  for (const dir of [1, -1])
    for (let k = Math.floor((S0 - 2) / QUILT); k <= Math.ceil((S1 + 2) / QUILT); k++) {
      let run = []
      const flush = () => {
        if (run.length > 8) add(onBand(run, outer, 0.016), 0.17, 0.09, 0.014)
        run = []
      }
      for (let v = -HEM + 0.1; v <= HEM - 0.1; v += 0.08) {
        const s = k * QUILT - dir * v
        if (s > S0 + 1.2 && s < S1 - 1.2 && plain(s, v) < 0.2) run.push([s, v])
        else flush()
      }
      flush()
    }
  // closure, channel and probe seat
  const e = S1 - 1.02
  add(onBand(Array.from({ length: 30 }, (_, i) => [e + 0.012 * Math.sin(i), lerp(-HEM + 0.08, HEM - 0.08, i / 29)])))
  add(onBand(Array.from({ length: 30 }, (_, i) => [S1 - 0.33 + 0.01 * Math.sin(i * 2), lerp(-HEM + 0.12, HEM - 0.12, i / 29)])))
  for (const v of [0.36, -0.36]) add(row(v, CHANNEL[0] + 0.02, PROBE_S - 0.78, outer), 0.13, 0.07, 0.015)
  add(onBand(ringPts(PROBE_S, 0, 0.86)), 0.16, 0.09, 0.016)
  add(onBand(ringPts(PROBE_S, 0, 0.98), inner), 0.16, 0.09, 0.016)
  // pocket: one row at its foot, one along the hem
  const foot = []
  const hem = []
  for (let f = -Math.PI + MOUTH + 0.05; f <= Math.PI - MOUTH - 0.05; f += 0.04) {
    const rib = pocketRib(f)
    foot.push(rib.getPointAt(0.1).add(new THREE.Vector3(0, 0, 0.015)))
    if (reach(f) > 0.5) hem.push(rib.getPointAt(reach(f) - 0.24).add(new THREE.Vector3(0, 0, 0.006)))
  }
  add(new THREE.CatmullRomCurve3(foot), 0.19, 0.1, 0.019)
  add(new THREE.CatmullRomCurve3(hem), 0.17, 0.1, 0.017)
  return stitches(lines, sides)
}

// ---------------------------------------------------------------- fuzz
// Loose fibres standing off the cloth. Alone each is invisible; together they soften
// the silhouette and catch the rim light.
export function fuzzGeometry(count) {
  const r = rng(71)
  const pos = []
  const nor = []
  const idx = []
  const along = new THREE.Vector3()
  const wide = new THREE.Vector3()
  for (let k = 0; k < count; k++) {
    const s = lerp(S0 + 0.1, S1 - 0.1, r())
    const edge = r() < 0.82
    const w = halfWidth(s)
    const v = edge ? (r() < 0.5 ? -1 : 1) * w * (0.955 + 0.045 * r()) : lerp(-w, w, r())
    if (Math.abs(s) < 2.5 && Math.abs(v) < 1.75) continue
    const n = outer(s, v) + seat(v)
    const len = (edge ? 0.035 : 0.02) + (edge ? 0.1 : 0.035) * r() ** 2.4
    along.set((r() - 0.5) * 1.8, edge ? Math.sign(v) * (0.5 + r()) : (r() - 0.5) * 1.8, 0.35 + r() * 0.9).normalize()
    wide.set(r() - 0.5, r() - 0.5, r() - 0.5).cross(along).normalize()
    const curl = (r() - 0.5) * 0.9
    const b = pos.length / 3
    for (let i = 0; i < 4; i++) {
      const q = i / 3
      const c = curl * q * q * len
      const h = 0.0016 * (1 - q * 0.75)
      for (const e of [-1, 1]) {
        pos.push(s + along.x * len * q + wide.x * (c + h * e), v + along.y * len * q + wide.y * (c + h * e), n + along.z * len * q + wide.z * (c + h * e) - 0.4 * len * q * q * 0.5)
        nor.push(along.x * 0.4, edge ? Math.sign(v) * 0.7 : along.y * 0.4, 0.75)
      }
      if (i < 3) idx.push(b + i * 2, b + i * 2 + 1, b + i * 2 + 2, b + i * 2 + 1, b + i * 2 + 3, b + i * 2 + 2)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setIndex(idx)
  g.normalizeNormals()
  return g
}
