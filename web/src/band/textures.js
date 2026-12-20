// Every surface is drawn here in code: no image files to download.
import * as THREE from 'three'
import { clamp } from './bend'

export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hash = (x, y) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
// Smooth value noise, 0..1. With px/py it repeats, so textures tile.
export function noise(x, y, px = 0, py = 0) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const u = x - xi
  const v = y - yi
  const a = u * u * (3 - 2 * u)
  const b = v * v * (3 - 2 * v)
  const w = (i, p) => (p ? ((i % p) + p) % p : i)
  const x0 = w(xi, px)
  const x1 = w(xi + 1, px)
  const y0 = w(yi, py)
  const y1 = w(yi + 1, py)
  return (hash(x0, y0) * (1 - a) + hash(x1, y0) * a) * (1 - b) + (hash(x0, y1) * (1 - a) + hash(x1, y1) * a) * b
}
export const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.3 + noise(x * 4.3 + 1, y * 4.3 + 9) * 0.15

function texture(data, w, h, { srgb, repeat = true } = {}) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

export function normalFrom(height, w, h, strength, repeat = true) {
  const out = new Uint8Array(w * h * 4)
  const at = repeat ? (x, y) => height[((y + h) % h) * w + ((x + w) % w)] : (x, y) => height[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength
      const l = 1 / Math.hypot(dx, dy, 1)
      const i = (y * w + x) * 4
      out[i] = (dx * l * 0.5 + 0.5) * 255
      out[i + 1] = (dy * l * 0.5 + 0.5) * 255
      out[i + 2] = (l * 0.5 + 0.5) * 255
      out[i + 3] = 255
    }
  return texture(out, w, h, { repeat })
}

// Plain-weave cotton: warp and weft really pass over and under each other,
// with yarns that vary in width, the odd slub, and a visible twist.
export function weave(size) {
  const T = 28
  const height = new Float32Array(size * size)
  const color = new Uint8Array(size * size * 4)
  const r = rng(11)
  const yarn = () => Array.from({ length: T }, () => ({ w: 0.86 + r() * 0.26, o: (r() - 0.5) * 0.16, t: 0.93 + r() * 0.07 }))
  const warp = yarn()
  const weft = yarn()
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x / size) * T
      const v = (y / size) * T
      const i = Math.floor(u)
      const j = Math.floor(v)
      const a = warp[i]
      const b = weft[j]
      const wob = (noise(u * 0.5, v * 0.9, T / 2, 0) - 0.5) * 0.18
      const wob2 = (noise(u * 0.9 + 40, v * 0.5, 0, T / 2) - 0.5) * 0.18
      const slubA = 1 + 0.28 * Math.max(0, noise(i * 3.1, v * 0.25 + i * 7, 0, 7) - 0.62)
      const slubB = 1 + 0.28 * Math.max(0, noise(u * 0.25 + j * 5, j * 2.7, 7, 0) - 0.62)
      const ca = ((u - i - 0.5 - a.o - wob) * 2) / (a.w * slubA)
      const cb = ((v - j - 0.5 - b.o - wob2) * 2) / (b.w * slubB)
      const pa = Math.sqrt(Math.max(0, 1 - ca * ca))
      const pb = Math.sqrt(Math.max(0, 1 - cb * cb))
      const za = 0.42 * Math.cos(Math.PI * (v - 0.5 + i))
      const zb = -0.42 * Math.cos(Math.PI * (u - 0.5 + j))
      const ha = pa > 0 ? za + pa * 0.8 : -0.6
      const hb = pb > 0 ? zb + pb * 0.8 : -0.6
      const top = ha > hb
      const h = Math.max(ha, hb)
      // twist: fine fibres running at an angle along each yarn
      const tw = top ? Math.sin((v * 5.2 + ca * 1.1) * Math.PI * 2) : Math.sin((u * 5.2 + cb * 1.1) * Math.PI * 2)
      const k = y * size + x
      height[k] = h + tw * 0.05 + (noise(x * 0.35, y * 0.35) - 0.5) * 0.12
      const shade = clamp(0.8 + 0.2 * clamp((h + 0.25) / 1.1)) * (top ? a.t : b.t)
      color[k * 4] = 255 * clamp(shade)
      color[k * 4 + 1] = 255 * clamp(shade * 0.992)
      color[k * 4 + 2] = 255 * clamp(shade * 0.975)
      color[k * 4 + 3] = 255
    }
  return { map: texture(color, size, size, { srgb: true }), normalMap: normalFrom(height, size, size, 1.5 * (size / 1024)) }
}

// Fine moulded grain, for silicone and ceramic
export function grain(size, strength, scale = 0.5) {
  const h = new Float32Array(size * size)
  const p = size * scale
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = noise(x * scale, y * scale, p, p) + 0.5 * noise(x * scale * 0.5, y * scale * 0.5, p / 2, p / 2)
  return normalFrom(h, size, size, strength)
}

// Straight brushing: stretched noise. On the probe its uv runs around the disc.
export function brushed(w, h, strength) {
  const a = new Float32Array(w * h)
  const r = rng(5)
  const row = Array.from({ length: h }, () => r())
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = row[y] * 0.6 + noise((x / w) * 24, y * 0.9, 24, 0) * 0.5
  return normalFrom(a, w, h, strength)
}

export function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d', { willReadFrequently: true })]
}

const gray = (ctx, w, h) => {
  const d = ctx.getImageData(0, 0, w, h).data
  const out = new Float32Array(w * h)
  // canvases start at the top, textures at the bottom
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[(h - 1 - y) * w + x] = d[(y * w + x) * 4] / 255
  return out
}

// The pod's outer face: the pressed word, two recessed charging wells, a soft grain.
// The word is drawn by the browser, so its joined letters stay correct.
export async function podFace(contacts, word) {
  const W = 1472
  const H = 1024
  try {
    await document.fonts.load('600 200px Mukta', 'ऊष्मा')
    await document.fonts.ready
  } catch {
    /* the fallback font still shapes the word */
  }
  const px = W / 4.6
  const [c, g] = canvas(W, H)
  g.fillStyle = '#fff'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#000'
  g.font = `600 ${word.size * px}px Mukta, 'Noto Sans Devanagari', 'Nirmala UI', sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.filter = 'blur(2.6px)'
  g.fillText('ऊष्मा', W / 2 + word.x * px, H / 2 + word.y * px)
  g.filter = 'blur(2px)'
  for (const [x, y, r] of contacts) {
    g.beginPath()
    g.arc(W / 2 + x * px, H / 2 - y * px, r * px * 1.28, 0, 7)
    g.fill()
  }
  g.filter = 'none'
  const h = gray(g, W, H)
  const rough = new Uint8Array(W * H * 4)
  const map = new Uint8Array(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    const cut = 1 - h[i]
    rough[i * 4] = 255
    rough[i * 4 + 1] = 255 * (0.86 - cut * 0.26)
    rough[i * 4 + 2] = 0
    rough[i * 4 + 3] = 255
    const shade = 255 * (1 - cut * 0.4)
    map[i * 4] = map[i * 4 + 1] = map[i * 4 + 2] = shade
    map[i * 4 + 3] = 255
    h[i] += (noise((i % W) * 0.4, Math.floor(i / W) * 0.4) - 0.5) * 0.035
  }
  c.width = 0
  return { normalMap: normalFrom(h, W, H, 4.2, false), roughnessMap: texture(rough, W, H, { repeat: false }), map: texture(map, W, H, { srgb: true, repeat: false }) }
}
