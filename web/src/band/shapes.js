// The hard parts' forms: pod shells and probe. Pod frame: x towards the baby's front,
// y up, z outwards, with the seam at z = 0. Centimetres.
import * as THREE from 'three'
import { clamp, lerp, smooth } from './bend'

const A = 2.3
const B = 1.6
const PLAN = 2.7
const TOP = 0.66
const BOTTOM = 0.54
const WALL = 0.13
export const POD_LIFT = 0.66 // seam height above the skin

export const podOutline = (f) => (Math.abs(Math.cos(f) / A) ** PLAN + Math.abs(Math.sin(f) / B) ** PLAN) ** (-1 / PLAN)
// Height of the outer face at rho (0 centre, 1 edge): domed, easing into a slim edge
export const podSkin = (rho) => TOP * (1 - clamp(rho) ** 2.5) ** 0.6
const podBack = (rho) => -BOTTOM * (1 - clamp(rho) ** 4.2) ** 0.52
export const arch = (x) => -0.038 * x * x // the whole pod bends a little, to sit on a curve

// One half of the pod. Outer skin, rolled lip at the seam, and the inside wall.
function shell(profile, sign, nr, nf, inside) {
  const pos = []
  const uv = []
  const idx = []
  const rows = []
  if (!inside) for (let i = 0; i <= nr; i++) rows.push(Math.sin((i / nr) * Math.PI * 0.5))
  else for (let i = 0; i <= nr; i++) rows.push(Math.sin((1 - i / nr) * Math.PI * 0.5))
  const put = (f, rho, shrink, z) => {
    const r = podOutline(f)
    const k = Math.max(0, r * rho - shrink)
    const x = Math.cos(f) * k
    const y = Math.sin(f) * k
    pos.push(x, y, z + arch(x))
    uv.push(x / 4.6 + 0.5, y / 3.2 + 0.5)
  }
  for (const rho of rows)
    for (let j = 0; j <= nf; j++) {
      const f = (j / nf) * Math.PI * 2
      const z = profile(rho)
      if (!inside) {
        // the seam: both halves turn in by a hair where they meet
        const t = 1 - smooth(0, 0.05, Math.abs(z))
        put(f, rho, 0.022 * t * t, z + sign * 0.008 * t)
      } else {
        const s = Math.abs(z) - WALL * lerp(1, 0.15, smooth(0.93, 1, rho))
        put(f, rho, WALL * smooth(0, 0.25, rho), sign * Math.max(0.02, s))
      }
    }
  const w = nf + 1
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < nf; j++) {
      const a = i * w + j
      const b = a + w
      if (sign > 0) idx.push(a, b, a + 1, a + 1, b, b + 1)
      else idx.push(a, a + 1, b, a + 1, b + 1, b)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  weld(g, rows.length, w)
  return g
}
// Average the normals where the ring closes on itself, and at the centre point
function weld(g, rows, w) {
  const n = g.attributes.normal
  const v = new THREE.Vector3()
  for (let i = 0; i < rows; i++) {
    const a = i * w
    const b = a + w - 1
    v.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize()
    n.setXYZ(a, v.x, v.y, v.z)
    n.setXYZ(b, v.x, v.y, v.z)
  }
}
// The flat lip between skin and inside wall
function lip(sign, nf) {
  const pos = []
  const idx = []
  for (let j = 0; j <= nf; j++) {
    const f = (j / nf) * Math.PI * 2
    const r = podOutline(f)
    for (const [d, z] of [[0.022, 0.008], [0.05, -0.004], [WALL, 0.02]]) {
      const x = Math.cos(f) * (r - d)
      pos.push(x, Math.sin(f) * (r - d), sign * z + arch(x))
    }
  }
  for (let j = 0; j < nf; j++)
    for (let k = 0; k < 2; k++) {
      const a = j * 3 + k
      if (sign > 0) idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4)
      else idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export function podGeometry(detail) {
  const nr = Math.round(72 * detail)
  const nf = Math.round(180 * detail)
  return {
    lid: shell(podSkin, 1, nr, nf),
    lidIn: shell(podSkin, 1, 40, nf, true),
    lidLip: lip(1, nf),
    base: shell(podBack, -1, nr, nf),
    baseIn: shell(podBack, -1, 40, nf, true),
    baseLip: lip(-1, nf),
  }
}
export const lidHeight = (x, y) => podSkin(Math.hypot(x, y) / podOutline(Math.atan2(y, x))) + arch(x)

// The moulded sleeve where the lead leaves the pod: a soft taper with three shallow rings
export const SLEEVE = { x: 2.16, end: 2.84, z: arch(2.3) + 0.005, dip: 0.8 }
export function sleeveGeometry() {
  const p = []
  for (let i = 0; i <= 60; i++) {
    const t = i / 60
    const ring = t > 0.36 && t < 0.86 ? 0.012 * Math.cos(((t - 0.36) / 0.5) * Math.PI * 6) : 0
    const r = lerp(0.27, 0.19, smooth(0, 0.8, t)) + ring
    p.push(new THREE.Vector2(r * Math.sqrt(1 - clamp((t - 0.9) / 0.1) ** 2 * 0.35), t * (SLEEVE.end - SLEEVE.x)))
  }
  p.push(new THREE.Vector2(0.12, SLEEVE.end - SLEEVE.x), new THREE.Vector2(1e-4, SLEEVE.end - SLEEVE.x))
  const g = new THREE.LatheGeometry(p, 40)
  g.rotateZ(-Math.PI / 2)
  g.scale(1, 1, 0.5)
  g.translate(SLEEVE.x, 0, SLEEVE.z)
  g.computeVertexNormals()
  // Worn, it bends down into the sewn channel; out of the pocket, it relaxes straight
  const worn = g.clone()
  const at = worn.attributes.position
  for (let i = 0; i < at.count; i++) at.setZ(i, at.getZ(i) - SLEEVE.dip * ((at.getX(i) - SLEEVE.x) / (SLEEVE.end - SLEEVE.x)) ** 2)
  worn.computeVertexNormals()
  g.morphAttributes.position = [at]
  g.morphAttributes.normal = [worn.attributes.normal]
  return g
}

// What seals the probe from behind, and holds the end of its lead
export const TAIL = [0.92, 0, -0.075]
export function probeBack() {
  const p = [[1e-4, -0.2], [0.4, -0.2], [0.5, -0.185], [0.555, -0.15], [0.57, -0.1], [0.565, -0.05]].map(([x, y]) => new THREE.Vector2(x, y))
  const puck = new THREE.LatheGeometry(p, 72)
  puck.rotateX(Math.PI / 2)
  const q = []
  for (let i = 0; i <= 30; i++) q.push(new THREE.Vector2(lerp(0.24, 0.185, smooth(0.2, 1, i / 30)), 0.4 + (i / 30) * 0.53))
  q.push(new THREE.Vector2(0.12, 0.93))
  const neck = new THREE.LatheGeometry(q, 36)
  neck.rotateZ(-Math.PI / 2)
  neck.scale(1, 1, 0.33)
  neck.computeVertexNormals()
  neck.translate(0, 0, TAIL[2])
  return [puck, neck]
}

// Probe: a shallow steel cap with a rolled edge. Axis +z is the face that touches the skin.
export const PROBE_R = 0.6
export function probeGeometry() {
  const p = []
  const R = PROBE_R
  const add = (x, y) => p.push(new THREE.Vector2(x, y))
  for (let i = 0; i <= 22; i++) {
    const r = (i / 22) * (R - 0.12)
    add(Math.max(r, 1e-4), 0.205 - 0.035 * (r / (R - 0.12)) ** 2)
  }
  for (let i = 1; i <= 14; i++) {
    const a = (i / 14) * Math.PI * 0.5
    add(R - 0.12 + Math.sin(a) * 0.12, 0.05 + Math.cos(a) * 0.12)
  }
  add(R, 0.02)
  add(R + 0.035, 0.004)
  add(R + 0.05, -0.02)
  add(R + 0.035, -0.045)
  add(R - 0.02, -0.06)
  add(1e-4, -0.06)
  const g = new THREE.LatheGeometry(p.reverse(), 128)
  g.rotateX(Math.PI / 2)
  // uv: u around the disc, v outwards, so brushing runs in fine circles
  const pos = g.attributes.position
  const uv = g.attributes.uv
  for (let i = 0; i < pos.count; i++) uv.setXY(i, uv.getX(i) * 2, Math.hypot(pos.getX(i), pos.getY(i)) * 1.1)
  return g
}
