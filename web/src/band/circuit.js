// What is inside the pod. Same five sensing connections as device/wokwi/diagram.json,
// on a small board: WIRES below is the list, and the geometry is built from it.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { clamp, lerp, smooth } from './bend'
import { podOutline } from './shapes'
import { canvas, noise, normalFrom, rng } from './textures'

export const TOP_Z = -0.25 // the board's upper face, in the pod's frame
const INSET = 0.19
const W = 0.026 // wire radius

// Where things are, seen from outside: x towards the baby's front, y up
const ESP = { x0: -1.85, x1: 0.05, y0: -0.46, y1: 0.86, antenna: 0.5 }
const CELL = { x: 1.06, y: 0.3, w: 1.2, h: 1.36, d: 0.15 }
const PIN = {
  'esp:3V3': [-1.1, ESP.y0],
  'esp:4': [-0.65, ESP.y0],
  'esp:GND': [-0.2, ESP.y0],
  'probe:GND': [1.55, -0.5],
  'probe:DQ': [1.5, -0.74],
  'probe:VCC': [1.4, -1.0],
  'pullup:1': [-0.12, -0.9],
  'pullup:2': [0.92, -0.9],
}
// [from, to, colour, the route between them]
export const WIRES = [
  ['esp:3V3', 'probe:VCC', 'red', [[-1.1, -0.95], [-0.86, -1.21], [0.95, -1.21]]],
  ['esp:GND', 'probe:GND', 'black', [[0.05, -0.56], [1.1, -0.54]]],
  ['esp:4', 'probe:DQ', 'yellow', [[-0.6, -0.62], [-0.42, -0.69], [1.1, -0.68]]],
  ['pullup:1', 'probe:VCC', 'red', [[-0.06, -1.04], [0.14, -1.09], [1.0, -1.08]]],
  ['pullup:2', 'probe:DQ', 'yellow', [[1.08, -0.87], [1.32, -0.79]]],
]
// The lead's three conductors inside the pod, from the sleeve to the probe's pads
const INSIDE = {
  black: [[2.16, 0.068], [1.92, 0.02], [1.79, -0.2], [1.71, -0.4]],
  yellow: [[2.16, 0], [1.97, -0.1], [1.87, -0.34], [1.74, -0.62]],
  red: [[2.16, -0.068], [2.02, -0.2], [1.94, -0.46], [1.74, -0.82]],
}
const END = { black: 'probe:GND', yellow: 'probe:DQ', red: 'probe:VCC' }
export const COLORS = { red: '#c22a20', black: '#0b090d', yellow: '#f2b21b' }
// Anchors for the page's labels, in the pod's frame
export const ANCHOR = { esp: [-0.66, 0.2, 0.08], resistor: [0.4, -0.9, 0.0] }

// A warm light that can travel along a wire: aT is distance from the probe, in cm.
export function glow(mat, u) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uHead = u.head
    sh.uniforms.uGlow = u.glow
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aT; varying float vT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvT = aT;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vT; uniform float uHead; uniform float uGlow;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float d = vT - uHead; float g = d > 0. ? exp(-d*d*60.) : exp(-d*d*5.);
          totalEmissiveRadiance += vec3(1., .42, .07) * g * uGlow * 1.3 + vec3(1.,.62,.2) * exp(-d*d*90.) * uGlow * 1.7; }`)
  }
  mat.customProgramCacheKey = () => 'glow'
  return mat
}

const v3 = ([x, y], z = TOP_Z) => new THREE.Vector3(x, y, z)

export function wireTube(curve, r, t0 = 0, dir = 1, seg = 90, sides = 10) {
  const g = new THREE.TubeGeometry(curve, seg, r, sides)
  const L = curve.getLength()
  const uv = g.attributes.uv
  const t = new Float32Array(uv.count)
  for (let i = 0; i < uv.count; i++) t[i] = t0 + dir * uv.getX(i) * L
  g.setAttribute('aT', new THREE.BufferAttribute(t, 1))
  return g
}

function boardShape() {
  const pts = []
  for (let i = 0; i < 160; i++) {
    const f = (i / 160) * Math.PI * 2
    const r = podOutline(f) - INSET
    pts.push(new THREE.Vector2(Math.cos(f) * r, Math.sin(f) * r))
  }
  return new THREE.Shape(pts)
}

// The board's face: dark mask over fine copper, vias, exposed gold pads
function boardTexture(size) {
  const w = size
  const h = Math.round((size * 3) / 4.4)
  const [c, g] = canvas(w, h)
  const [m, k] = canvas(w, h)
  const px = w / 4.4
  const X = (x) => (x + 2.2) * px
  const Y = (y) => h / 2 - y * px
  g.fillStyle = '#15101d'
  g.fillRect(0, 0, w, h)
  k.fillStyle = '#000'
  k.fillRect(0, 0, w, h)
  const line = (pts, width, col = '#4d3220', metal = '#5a0000') => {
    for (const [q, s] of [[g, col], [k, metal]]) {
      q.strokeStyle = s
      q.lineWidth = width * px
      q.lineCap = q.lineJoin = 'round'
      q.beginPath()
      pts.forEach(([x, y], i) => (i ? q.lineTo(X(x), Y(y)) : q.moveTo(X(x), Y(y))))
      q.stroke()
    }
  }
  const pad = (x, y, r, hole) => {
    for (const [q, s] of [[g, '#e2ad62'], [k, '#ff0000']]) {
      q.fillStyle = s
      q.beginPath()
      q.arc(X(x), Y(y), r * px, 0, 7)
      q.fill()
    }
    if (!hole) return
    g.fillStyle = '#08060b'
    k.fillStyle = '#000'
    for (const q of [g, k]) {
      q.beginPath()
      q.arc(X(x), Y(y), hole * px, 0, 7)
      q.fill()
    }
  }
  // Ground copper shows faintly through the mask, and stops short of the antenna.
  g.save()
  g.beginPath()
  g.rect(X(-1.28), 0, w, h)
  g.clip()
  g.strokeStyle = '#1f1726'
  g.lineWidth = 0.02 * px
  for (let i = -3; i < 8; i += 0.085) {
    g.beginPath()
    g.moveTo(X(-2.2 + i), 0)
    g.lineTo(X(-2.2 + i + 3), h)
    g.moveTo(X(-2.2 + i + 3), 0)
    g.lineTo(X(-2.2 + i), h)
    g.stroke()
  }
  g.restore()
  // Traces: bundles with 45-degree turns
  for (let i = 0; i < 7; i++) {
    const x = -1.18 + i * 0.125
    const y = 1.0 + i * 0.034
    line([[x, 0.84], [x, y - 0.02], [x + 0.06, y + 0.03], [0.1 + i * 0.03, y + 0.03], [0.24 + i * 0.03, y - 0.1]], 0.016)
  }
  for (let i = 0; i < 4; i++) line([[0.06, 0.72 - i * 0.07], [0.16, 0.72 - i * 0.07]], 0.018)
  line([[0.25, 0.0], [0.25, -0.2], [0.36, -0.31], [0.36, -0.44]], 0.04)
  line([[0.3, 0.72], [0.44, 0.9], [0.44, 1.1], [0.6, 1.16]], 0.04)
  line([[0.9, 1.16], [1.2, 1.16], [1.36, 1.04]], 0.04)
  for (let i = 0; i < 5; i++) line([[1.72 + i * 0.035, 0.62 - i * 0.05], [1.72 + i * 0.035, -0.1 - i * 0.03], [1.6 + i * 0.035, -0.25 - i * 0.03]], 0.014)
  for (let i = 0; i < 3; i++) line([[-0.95 + i * 0.09, -0.5], [-0.95 + i * 0.09, -0.8], [-0.82 + i * 0.09, -0.93], [-0.3, -0.93 - i * 0.05]], 0.014)
  const r = rng(9)
  for (let i = 0; i < 90; i++) {
    const x = lerp(-1.2, 2, r())
    const y = lerp(-1.3, 1.3, r())
    if (Math.hypot(x / 2, y / 1.28) < 0.97) pad(x, y, 0.022, 0.011)
  }
  for (const [x, y] of Object.values(PIN)) pad(x, y, 0.075)
  // fine outline in the silkscreen, following the edge
  g.strokeStyle = '#6f6374'
  g.lineWidth = 0.012 * px
  g.beginPath()
  for (let i = 0; i <= 200; i++) {
    const f = (i / 200) * Math.PI * 2
    const q = podOutline(f) - INSET - 0.07
    g[i ? 'lineTo' : 'moveTo'](X(Math.cos(f) * q), Y(Math.sin(f) * q))
  }
  g.stroke()
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  const md = k.getImageData(0, 0, w, h)
  const cd = g.getImageData(0, 0, w, h).data
  const height = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const metal = md.data[i * 4]
    height[(h - 1 - Math.floor(i / w)) * w + (i % w)] = (cd[i * 4] / 255) * 1.4
    md.data[i * 4] = 0
    md.data[i * 4 + 1] = metal > 200 ? 88 : metal > 40 ? 100 : 112
    md.data[i * 4 + 2] = metal
  }
  k.putImageData(md, 0, 0)
  const orm = new THREE.CanvasTexture(m)
  for (const t of [map, orm]) t.anisotropy = 8
  return { map, orm, normalMap: normalFrom(height, w, h, 1.1, false) }
}

// Brushed can lid with a faint engraved mark
function canTexture() {
  const w = 512
  const h = 512
  const [c, g] = canvas(w, h)
  g.fillStyle = '#fff'
  g.fillRect(0, 0, w, h)
  g.fillStyle = '#000'
  g.textAlign = 'center'
  g.filter = 'blur(0.8px)'
  g.font = '600 92px Mukta, sans-serif'
  g.fillText('ESP32', w / 2, h / 2 + 18)
  g.fillRect(w / 2 - 118, h / 2 + 48, 236, 3)
  g.beginPath()
  g.arc(62, 62, 11, 0, 7)
  g.fill()
  g.filter = 'none'
  const d = g.getImageData(0, 0, w, h).data
  const a = new Float32Array(w * h)
  const r = rng(3)
  const row = Array.from({ length: h }, () => r())
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[(h - 1 - y) * w + x] = (d[(y * w + x) * 4] / 255) * 0.75 + row[y] * 0.11 + noise(x * 0.05, y * 0.8) * 0.12
  c.width = 0
  return normalFrom(a, w, h, 1.2, false)
}

// A small fillet of solder: wide foot, hollow flank, round top
function solder(r) {
  const p = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    p.push(new THREE.Vector2(Math.max(1e-4, r * (1 - t) ** 0.7 * (1 - 0.35 * Math.sin(Math.PI * t))), r * 0.75 * t ** 0.85))
  }
  const g = new THREE.LatheGeometry(p, 24)
  return g.rotateX(Math.PI / 2)
}

// Classic carbon-film resistor, 4.7 kOhm: yellow, violet, red, gold
function resistor() {
  const L = 0.56
  const R = 0.092
  const n = 150
  const p = []
  const bands = [[-0.19, '#e9b91c'], [-0.085, '#6a3aa0'], [0.02, '#c5281c'], [0.175, '#c99a3c']]
  for (let i = 0; i <= n; i++) {
    const x = lerp(-L / 2, L / 2, i / n)
    const e = Math.abs(x) / (L / 2)
    const r = R * (0.83 + 0.17 * smooth(0.44, 0.62, e)) * Math.sqrt(Math.max(0.0004, 1 - clamp((e - 0.72) / 0.28) ** 2.4))
    p.push(new THREE.Vector2(r, x))
  }
  const g = new THREE.LatheGeometry(p, 48)
  const pos = g.attributes.position
  const col = new Float32Array(pos.count * 3)
  const body = new THREE.Color('#d8b483')
  const q = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    const b = bands.find(([c]) => Math.abs(y - c) < 0.031)
    q.copy(b ? new THREE.Color(b[1]) : body)
    q.toArray(col, i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g.rotateZ(-Math.PI / 2)
}

// The zigzag printed on the module's outer edge, fed from the shield's side
const ANT = (() => {
  const x0 = ESP.x0 + 0.07
  const x1 = ESP.x0 + ESP.antenna - 0.1
  const pts = [[ESP.x0 + ESP.antenna + 0.02, ESP.y0 + 0.16], [x0, ESP.y0 + 0.16]]
  let y = ESP.y0 + 0.16
  for (let i = 0; i < 7; i++) {
    y += 0.14
    pts.push([i % 2 ? x1 : x0, y], [i % 2 ? x0 : x1, y])
  }
  return pts.filter((p, i) => !i || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1])
})()
export const ANT_END = ANT.at(-1)

function antenna(z) {
  const pos = []
  const t = []
  const idx = []
  const w = 0.024
  let L = 0
  for (let i = 0; i < ANT.length - 1; i++) {
    const [ax, ay] = ANT[i]
    const [bx, by] = ANT[i + 1]
    const l = Math.hypot(bx - ax, by - ay)
    const ux = (bx - ax) / l
    const uy = (by - ay) / l
    const b = pos.length / 3
    for (const [k, s] of [[-w, -1], [-w, 1], [l + w, 1], [l + w, -1]]) {
      pos.push(ax + ux * k - uy * w * s, ay + uy * k + ux * w * s, z)
      t.push(L + clamp(k, 0, l))
    }
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2)
    L += l
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1))
  g.setIndex(idx)
  g.computeVertexNormals()
  return { g, length: L }
}

export function buildCircuit({ env, high, reach, sleeveZ }) {
  const group = new THREE.Group()
  const inner = Object.entries(INSIDE).map(([k, pts]) => [
    k,
    new THREE.CatmullRomCurve3([...pts.map(([x, y], i) => new THREE.Vector3(x, y, lerp(sleeveZ, TOP_Z + 0.06, clamp(i / 2)))), v3(PIN[END[k]], TOP_Z + 0.03)], false, 'centripetal'),
  ])
  const leadLength = reach + inner.find(([k]) => k === 'yellow')[1].getLength()
  const add = (geo, mat, x = 0, y = 0, z = 0, cast = true) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = cast
    m.receiveShadow = true
    group.add(m)
    return m
  }
  const E = { envMap: env }
  const u = { head: { value: -9 }, glow: { value: 0 } }
  const ua = { head: { value: -9 }, glow: { value: 0 } }

  // board
  const tex = boardTexture(high ? 2048 : 1024)
  const bg = new THREE.ExtrudeGeometry(boardShape(), { depth: 0.05, bevelEnabled: true, bevelThickness: 0.013, bevelSize: 0.013, bevelSegments: 3, curveSegments: 4 })
  bg.translate(0, 0, TOP_Z - 0.063)
  const uv = bg.attributes.uv
  const bp = bg.attributes.position
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (bp.getX(i) + 2.2) / 4.4, (bp.getY(i) + 1.5) / 3)
  add(bg, [
    new THREE.MeshPhysicalMaterial({ ...E, map: tex.map, roughnessMap: tex.orm, metalnessMap: tex.orm, normalMap: tex.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), metalness: 1, roughness: 1, envMapIntensity: 0.6, clearcoat: 0.35, clearcoatRoughness: 0.35 }),
    new THREE.MeshPhysicalMaterial({ ...E, color: '#b98a4c', metalness: 1, roughness: 0.4, envMapIntensity: 0.9 }),
  ])

  const black = new THREE.MeshPhysicalMaterial({ ...E, color: '#0d0b10', roughness: 0.5, envMapIntensity: 0.6, clearcoat: 0.2, clearcoatRoughness: 0.5 })
  const chip = new THREE.MeshPhysicalMaterial({ ...E, color: '#121014', roughness: 0.42, envMapIntensity: 0.8 })
  const gold = new THREE.MeshPhysicalMaterial({ ...E, color: '#ffd08a', metalness: 1, roughness: 0.28, envMapIntensity: 1.1 })
  const tin = new THREE.MeshPhysicalMaterial({ ...E, color: '#fbf4ee', metalness: 1, roughness: 0.34, envMapIntensity: 1.7 })

  // ESP32 module: black board, engraved shield, gold edge contacts, antenna outermost
  const ew = ESP.x1 - ESP.x0
  const eh = ESP.y1 - ESP.y0
  const ex = (ESP.x0 + ESP.x1) / 2
  const ey = (ESP.y0 + ESP.y1) / 2
  const et = TOP_Z + 0.085
  add(new RoundedBoxGeometry(ew, eh, 0.08, 3, 0.018), black, ex, ey, TOP_Z + 0.045)
  const cw = ew - ESP.antenna - 0.08
  const can = new RoundedBoxGeometry(cw, eh - 0.13, 0.17, 5, 0.04)
  const cp = can.attributes.position
  const cu = can.attributes.uv
  for (let i = 0; i < cu.count; i++) cu.setXY(i, cp.getX(i) / cw + 0.5, (cp.getY(i) / cw) + 0.5)
  add(can, new THREE.MeshPhysicalMaterial({ ...E, color: '#cfc6c0', metalness: 1, roughness: 0.36, normalMap: canTexture(), normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 0.95 }), ESP.x1 - cw / 2 - 0.05, ey, et + 0.075)
  const edge = new RoundedBoxGeometry(0.062, 0.05, 0.094, 2, 0.012)
  const spots = []
  for (let x = -1.225; x < 0.02; x += 0.125) spots.push([x, ESP.y0, 0], [x, ESP.y1, 0])
  for (let y = ESP.y0 + 0.16; y < ESP.y1 - 0.1; y += 0.125) spots.push([ESP.x1, y, Math.PI / 2])
  const pins = new THREE.InstancedMesh(edge, gold, spots.length)
  const M = new THREE.Matrix4()
  spots.forEach(([x, y, a], i) => pins.setMatrixAt(i, M.makeRotationZ(a).setPosition(x, y, TOP_Z + 0.045)))
  pins.castShadow = pins.receiveShadow = true
  group.add(pins)
  const ant = antenna(et + 0.004)
  const antMat = glow(new THREE.MeshPhysicalMaterial({ ...E, color: '#f0bd74', metalness: 1, roughness: 0.34, envMapIntensity: 1.1 }), ua)
  add(ant.g, antMat, 0, 0, 0, false)

  // cell beside the module, never under the antenna
  // a flat pouch: soft plan corners, pillowed face, and the thin sealed hem it is made with
  const slab = (w, h, r, d, bevel) => {
    const s = new THREE.Shape()
    const x = w / 2 - bevel
    const y = h / 2 - bevel
    s.moveTo(-x + r, -y).lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r).lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y).lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r).lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y)
    return new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 10, curveSegments: 16 }).translate(0, 0, bevel)
  }
  const pouch = new THREE.MeshPhysicalMaterial({ ...E, color: '#8d8890', metalness: 0.25, roughness: 0.58, envMapIntensity: 0.6, sheen: 0.2, sheenRoughness: 0.6 })
  add(slab(CELL.w, CELL.h, 0.2, 0.03, 0.012), pouch, CELL.x, CELL.y, TOP_Z + 0.004)
  add(slab(CELL.w - 0.12, CELL.h - 0.1, 0.17, CELL.d, 0.068), pouch, CELL.x, CELL.y - 0.02, TOP_Z + 0.012)
  for (const x of [0.86, 1.22]) {
    add(new RoundedBoxGeometry(0.1, 0.17, 0.016, 2, 0.006), tin, x, CELL.y + CELL.h / 2 + 0.05, TOP_Z + 0.02)
    add(solder(0.055), tin, x, CELL.y + CELL.h / 2 + 0.12, TOP_Z + 0.02)
  }

  // power chips: plain, unlabelled
  for (const [x, y, w, h, legs] of [[0.255, 0.62, 0.16, 0.3, 3], [0.255, 0.12, 0.17, 0.17, 2], [0.45, 1.12, 0.26, 0.15, 2]]) {
    add(new RoundedBoxGeometry(w, h, 0.095, 3, 0.016), chip, x, y, TOP_Z + 0.06)
    const tall = h >= w
    for (let i = 0; i < legs; i++)
      for (const s of [-1, 1]) {
        const o = legs > 1 ? (i / (legs - 1) - 0.5) * (tall ? h : w) * 0.66 : 0
        add(new RoundedBoxGeometry(tall ? 0.05 : 0.035, tall ? 0.035 : 0.05, 0.03, 1, 0.006), tin, tall ? x + s * (w / 2 + 0.015) : x + o, tall ? y + o : y + s * (h / 2 + 0.015), TOP_Z + 0.018, false)
      }
  }

  // resistor, with its own bent legs
  const rz = TOP_Z + 0.115
  const [rx0, ry] = PIN['pullup:1']
  const [rx1] = PIN['pullup:2']
  const rm = (rx0 + rx1) / 2
  add(resistor(), new THREE.MeshPhysicalMaterial({ ...E, vertexColors: true, roughness: 0.42, envMapIntensity: 0.9, clearcoat: 0.6, clearcoatRoughness: 0.25 }), rm, ry, rz)
  for (const [x, s] of [[rx0, 1], [rx1, -1]])
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x, ry, TOP_Z), new THREE.Vector3(x, ry, rz - 0.04), new THREE.Vector3(x + s * 0.045, ry, rz), new THREE.Vector3(rm - s * 0.25, ry, rz)], false, 'centripetal'), 24, 0.017, 8), tin)

  // the five wires, and solder at every end
  const ink = {}
  for (const [k, c] of Object.entries(COLORS)) ink[k] = new THREE.MeshPhysicalMaterial({ ...E, color: c, roughness: 0.38, envMapIntensity: 0.9, clearcoat: 0.5, clearcoatRoughness: 0.3 })
  const live = glow(ink.yellow.clone(), u)
  let data = 0
  for (const [from, to, colour, via] of WIRES) {
    const a = PIN[from]
    const b = PIN[to]
    const hi = TOP_Z + W + 0.018
    const pts = [v3(b, TOP_Z + 0.03), ...[...via].reverse().map((p) => v3(p, hi)), v3(a, TOP_Z + 0.03)]
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
    const main = from === 'esp:4'
    const g = wireTube(curve, W, leadLength)
    if (main) data = curve.getLength()
    add(g, main ? live : ink[colour]).name = `${from} > ${to}`
  }
  for (const [k, c] of inner) add(wireTube(c, 0.029, reach, 1, 60), k === 'yellow' ? live : ink[k]).name = `lead  > `
  for (const [x, y] of Object.values(PIN)) add(solder(0.078), tin, x, y, TOP_Z)

  return { group, ink, live, u, ua, dataLength: leadLength + data, antLength: ant.length, PIN }
}

// Three wires bonded side by side, and nothing else, redrawn between pod and probe every frame
export class Lead {
  constructor(circuit) {
    this.n = 40
    this.group = new THREE.Group()
    const tubeIndex = (sides) => {
      const idx = []
      for (let i = 0; i < this.n; i++)
        for (let j = 0; j < sides; j++) {
          const a = i * sides + j
          const b = i * sides + ((j + 1) % sides)
          idx.push(a, b, a + sides, b, b + sides, a + sides)
        }
      return idx
    }
    this.parts = [
      { sides: 8, off: 0.068, rx: 0.035, ry: 0.035, mat: circuit.ink.black },
      { sides: 8, off: 0, rx: 0.035, ry: 0.035, mat: circuit.live },
      { sides: 8, off: -0.068, rx: 0.035, ry: 0.035, mat: circuit.ink.red },
    ].map((p) => {
      const g = new THREE.BufferGeometry()
      const c = (this.n + 1) * p.sides
      for (const [k, s] of [['position', 3], ['normal', 3], ['aT', 1]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(c * s), s).setUsage(THREE.DynamicDrawUsage))
      g.setIndex(tubeIndex(p.sides))
      const mesh = new THREE.Mesh(g, p.mat)
      mesh.frustumCulled = false
      mesh.castShadow = mesh.receiveShadow = true
      this.group.add(mesh)
      return { ...p, g }
    })
    this.v = Array.from({ length: 8 }, () => new THREE.Vector3())
  }

  // ends: { p: position, d: direction along the lead, y: across the ribbon }
  set(a, b, length) {
    const [p, t, y, z, q, m0, m1] = this.v
    const span = a.p.distanceTo(b.p)
    m0.copy(a.d).multiplyScalar(span * 1.05)
    m1.copy(b.d).multiplyScalar(span * 1.05)
    for (const part of this.parts) {
      const P = part.g.attributes.position.array
      const N = part.g.attributes.normal.array
      const T = part.g.attributes.aT.array
      for (let i = 0; i <= this.n; i++) {
        const s = i / this.n
        const s2 = s * s
        const s3 = s2 * s
        p.copy(a.p).multiplyScalar(2 * s3 - 3 * s2 + 1).addScaledVector(m0, s3 - 2 * s2 + s).addScaledVector(b.p, 3 * s2 - 2 * s3).addScaledVector(m1, s3 - s2)
        t.copy(a.p).multiplyScalar(6 * s2 - 6 * s).addScaledVector(m0, 3 * s2 - 4 * s + 1).addScaledVector(b.p, 6 * s - 6 * s2).addScaledVector(m1, 3 * s2 - 2 * s).normalize()
        // turn the ribbon evenly from one end's side vector to the other's
        const ang = this.twist(a, b, t) * smooth(0.08, 0.92, s)
        y.copy(a.y).addScaledVector(t, -a.y.dot(t)).normalize().applyAxisAngle(t, ang)
        z.crossVectors(t, y)
        for (let j = 0; j < part.sides; j++) {
          const f = (j / part.sides) * Math.PI * 2
          const c = Math.cos(f)
          const n = Math.sin(f)
          const k = (i * part.sides + j) * 3
          q.copy(p).addScaledVector(y, part.off + c * part.rx).addScaledVector(z, n * part.ry)
          P[k] = q.x
          P[k + 1] = q.y
          P[k + 2] = q.z
          q.set(0, 0, 0).addScaledVector(y, c / part.rx).addScaledVector(z, n / part.ry).normalize()
          N[k] = q.x
          N[k + 1] = q.y
          N[k + 2] = q.z
          T[k / 3] = (1 - s) * length
        }
      }
      for (const k of ['position', 'normal', 'aT']) part.g.attributes[k].needsUpdate = true
    }
  }

  twist(a, b, t) {
    const y = this.v[7].copy(a.y).addScaledVector(t, -a.y.dot(t)).normalize()
    const yb = b.y
    const x = y.dot(yb)
    const s = t.x * (y.y * yb.z - y.z * yb.y) + t.y * (y.z * yb.x - y.x * yb.z) + t.z * (y.x * yb.y - y.y * yb.x)
    return Math.atan2(s, x)
  }
}
