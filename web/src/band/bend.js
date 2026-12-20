// The band is modelled flat and bent around the body in the vertex shader.
//
// Flat space, in centimetres: x = s, the distance along the band (pod at 0, the
// baby's front at about +8); y = height; z = n, how far out from the skin.
// Everything sewn to the band (cloth, pocket, stitches, fuzz) shares this one bend,
// so opening the overlap can never leave a stitch behind.
import * as THREE from 'three'

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const lerp = (a, b, t) => a + (b - a) * t

// Torso cross-section: a soft superellipse, slightly flatter at the side where the pod sits.
const SIDE = 5.5
const FRONT = 4.9
const POW = 2.3
const radius = (f) => (Math.abs(Math.sin(f) / FRONT) ** POW + Math.abs(Math.cos(f) / SIDE) ** POW) ** (-1 / POW)

const DENSE = 7200
const ring = (() => {
  const s = new Float64Array(DENSE + 1)
  const x = new Float64Array(DENSE + 1)
  const z = new Float64Array(DENSE + 1)
  for (let i = 0; i <= DENSE; i++) {
    const f = (i / DENSE) * Math.PI * 2
    const r = radius(f)
    x[i] = r * Math.sin(f)
    z[i] = r * Math.cos(f)
    if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1])
  }
  return { s, x, z }
})()
export const GIRTH = ring.s[DENSE]

// Tangent angle on the closed ring at arc length s (any sign).
function ringAt(s) {
  const turns = Math.floor(s / GIRTH)
  const t = s - turns * GIRTH
  let lo = 0
  let hi = DENSE
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (ring.s[m] <= t) lo = m
    else hi = m
  }
  const a = Math.atan2(-(ring.z[hi] - ring.z[lo]), ring.x[hi] - ring.x[lo])
  return (a < -1e-3 ? a + Math.PI * 2 : a) + turns * Math.PI * 2
}

export const OVERLAP = 3.5
export const S1 = GIRTH / 4 + OVERLAP / 2 // the flap you see at the front
export const S0 = S1 - GIRTH - OVERLAP // the end tucked under it
const N = 512
const step = (S1 - S0) / (N - 1)
const kappa = new Float64Array(N)
for (let i = 0; i < N; i++) {
  const s = S0 + i * step
  kappa[i] = (ringAt(s + 0.12) - ringAt(s - 0.12)) / 0.24
}

// One bend, shared by every material that is sewn to the band.
export class Bend {
  constructor() {
    this.data = new Float32Array(N * 4)
    this.tex = new THREE.DataTexture(this.data, N, 1, THREE.RGBAFormat, THREE.FloatType)
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter
    this.uniforms = { uPath: { value: this.tex }, uPathS: { value: new THREE.Vector3(S0, S1, N) }, uBulge: { value: new THREE.Vector2(0, 0) }, uSoft: { value: 0 } }
    this.open = -1
    this.set(0)
  }

  // open: 0 = closed on the body, 1 = overlap undone, the ends relaxed apart
  set(open) {
    if (Math.abs(open - this.open) < 1e-5) return
    this.open = open
    this.uniforms.uSoft.value = open
    const i0 = Math.round(-S0 / step)
    const k = (i) => {
      const s = S0 + i * step
      const g = s > 0 ? smooth(1.5, 7, s) * 0.78 : smooth(3.5, 15, -s) * 0.64
      return kappa[i] * (1 - Math.min(0.94, open * g))
    }
    const d = this.data
    const put = (i, x, z, a) => {
      const s = S0 + i * step
      // The flap climbs over the end beneath it by one thickness of cloth.
      const lift = 0.2 * smooth(S1 - OVERLAP - 2.2, S1 - OVERLAP + 0.15, s) * (1 - smooth(0, 0.35, open))
      d[i * 4] = x + Math.sin(a) * lift
      d[i * 4 + 1] = z + Math.cos(a) * lift
      d[i * 4 + 2] = a
      d[i * 4 + 3] = 1
    }
    for (const dir of [1, -1]) {
      let a = (-S0 / step - i0) * step * kappa[i0] * -1
      let x = 0
      let z = SIDE
      for (let i = i0; i >= 0 && i < N; i += dir) {
        put(i, x, z, a)
        if (i + dir < 0 || i + dir >= N) break
        const a2 = a + dir * step * 0.5 * (k(i) + k(i + dir))
        const m = (a + a2) / 2
        x += dir * step * Math.cos(m)
        z -= dir * step * Math.sin(m)
        a = a2
      }
    }
    this.tex.needsUpdate = true
  }

  at(s) {
    const f = clamp((s - S0) / step, 0, N - 1.001)
    const i = Math.floor(f)
    const t = f - i
    const d = this.data
    const g = (k) => lerp(d[i * 4 + k], d[i * 4 + 4 + k], t)
    return { x: g(0), z: g(1), a: g(2) }
  }

  // Flat point -> where it is now
  point(s, y, n, out = new THREE.Vector3()) {
    const p = this.at(s)
    return out.set(p.x + Math.sin(p.a) * n, y, p.z + Math.cos(p.a) * n)
  }
}

// A point in the pod's own rigid frame (origin on the skin at s = 0) -> flat space
const closed = new Bend()
export function rigidToFlat(x, y, z) {
  let s = x
  for (let k = 0; k < 7; k++) {
    const p = closed.at(s)
    s += ((x - p.x) * Math.cos(p.a) - (z + SIDE - p.z) * Math.sin(p.a)) * 0.85
  }
  const p = closed.at(s)
  return [s, y, (x - p.x) * Math.sin(p.a) + (z + SIDE - p.z) * Math.cos(p.a)]
}

const HEAD = /* glsl */ `
uniform sampler2D uPath; uniform vec3 uPathS; uniform vec2 uBulge; uniform float uSoft;
// once it's off the body nothing holds the cloth taut: the free ends wave and sag a little
float freeEnd(float s){ return uSoft*(smoothstep(5.4,9.,s)+smoothstep(-3.6,-8.,s)); }
float wave(vec2 p){ return freeEnd(p.x)*(.13*sin(p.x*.85+p.y*.55+.6)+.035*sin(p.x*2.-p.y*1.1)+.02*p.y*sin(p.x*1.3+2.)); }
float sag(float s){ float q = max(0.,abs(s)-5.)*.1; return -uSoft*.55*q*q; }
// the cloth lifts as the probe passes underneath it
float bulge(vec3 p){ vec2 d = vec2(p.x-uBulge.x, p.y); return uBulge.y*exp(-dot(d,d)*1.7)*smoothstep(.1,.2,p.z+.011*p.y*p.y); }
vec3 pathAt(float s){
  float f = clamp((s-uPathS.x)/(uPathS.y-uPathS.x),0.,1.)*(uPathS.z-1.);
  float i = min(floor(f), uPathS.z-2.);
  return mix(texelFetch(uPath,ivec2(int(i),0),0).xyz, texelFetch(uPath,ivec2(int(i)+1,0),0).xyz, f-i);
}
`
export function bendMaterial(mat, bend, extra) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, bend.uniforms)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        { if (uBulge.y > 0.) { float b = bulge(position)*3.4; objectNormal = normalize(objectNormal + vec3(b*(position.x-uBulge.x), b*position.y, 0.)); }
          { vec2 p = position.xy; float w = wave(p); objectNormal = normalize(objectNormal - objectNormal.z*vec3((wave(p+vec2(.05,0.))-w)*20., (wave(p+vec2(0.,.05))-w)*20., 0.)); }
          float a = pathAt(position.x).z; float c = cos(a), q = sin(a);
          objectNormal = vec3(c*objectNormal.x + q*objectNormal.z, objectNormal.y, -q*objectNormal.x + c*objectNormal.z); }`,
      )
      .replace('#include <begin_vertex>', `vec3 pb = pathAt(position.x); float pn = position.z + bulge(position) + wave(position.xy); vec3 transformed = vec3(pb.x + sin(pb.z)*pn, position.y + sag(position.x), pb.y + cos(pb.z)*pn);`)
    extra?.(sh)
  }
  mat.customProgramCacheKey = () => 'bend' + (extra ? extra.name : '')
  return mat
}
export const bendDepth = (bend) => bendMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), bend)

// How far the skin falls away above and below the band's middle.
export const seat = (y) => -0.011 * y * y
// The body is one short, full curve along y, with the band on its crown. x points out
// of the baby's front.
export const HEAD_END = 8.6
export const FOOT_END = -9.4
const dome = (y) => (1 - clamp(Math.abs(y) / (y > 0 ? HEAD_END : -FOOT_END)) ** 2.7) ** (1 / 2.5)
export function bodyPoint(f, y, out) {
  const r = radius(f)
  const e = clamp(y, -2.2, 2.2)
  const k = (1 + seat(e) / 5.2) * (dome(y) / dome(e))
  // the ends settle towards the back, the way a lying body does
  return out.set(r * Math.sin(f) * k - 2.2 * (1 - Math.min(1, k / (1 + seat(e) / 5.2))), y, r * Math.cos(f) * k)
}