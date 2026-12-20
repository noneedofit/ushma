// The scene: object, light and camera. It knows nothing about the page or the story;
// it is told a pose and draws it.
import * as THREE from 'three'
import { Bend, bendDepth, bendMaterial, bodyPoint, FOOT_END, HEAD_END, lerp, smooth } from './bend'
import { PROBE_S, bandGeometry, fuzzGeometry, inner, pocketGeometry, threadGeometry } from './cloth'
import { ANCHOR, Lead, buildCircuit } from './circuit'
import { POD_LIFT, SLEEVE, TAIL, lidHeight, podGeometry, probeBack, probeGeometry, sleeveGeometry } from './shapes'
import { brushed, canvas, podFace, weave } from './textures'

const CONTACTS = [[1.42, 0.3, 0.15], [1.42, -0.3, 0.15]]
const GOLD_LIGHT = new THREE.Color('#ffdcb6')
const COOL_LIGHT = new THREE.Color('#96aacd')

// A dark room with one big lamp-lit screen, a cool strip behind, and a warm floor.
function studio(renderer) {
  const s = new THREE.Scene()
  const panel = (color, power, w, h, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }))
    m.position.set(x, y, z)
    m.lookAt(0, 0, 0)
    s.add(m)
  }
  s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color('#3a2440').multiplyScalar(0.55), side: THREE.BackSide })))
  panel('#ffe0bd', 7, 9, 7, -8, 8, 8)
  panel('#ffe2bd', 2.2, 3, 12, 11, 2, 7)
  panel('#a3b0dc', 2.8, 3, 14, 10, 5, -9)
  panel('#a3b0dc', 1.6, 3, 12, -12, 4, -8)
  panel('#b08a78', 0.7, 22, 22, 0, -12, 2)
  panel('#ffe9d2', 1.5, 12, 8, 3, 3, 14)
  const pm = new THREE.PMREMGenerator(renderer)
  const rt = pm.fromScene(s, 0.025)
  pm.dispose()
  s.traverse((o) => {
    o.geometry?.dispose()
    o.material?.dispose()
  })
  return rt
}

// A shallow button, so a small contact still catches a moving highlight
function dome(r) {
  const R = r * 1.7
  const g = new THREE.SphereGeometry(R, 40, 12, 0, Math.PI * 2, 0, Math.asin(r / R))
  g.rotateX(Math.PI / 2)
  return g.translate(0, 0, -R * Math.cos(Math.asin(r / R)) - r * 0.12)
}

function bodyGeometry() {
  const nf = 180
  const ys = []
  for (let i = 60; i > 0; i--) ys.push(-2.6 + (FOOT_END + 2.6) * Math.sin((i / 60) * Math.PI * 0.5))
  for (let y = -2.6; y < 2.6; y += 0.07) ys.push(y)
  for (let i = 0; i <= 60; i++) ys.push(2.6 + (HEAD_END - 2.6) * Math.sin((i / 60) * Math.PI * 0.5))
  const pos = []
  const col = []
  const idx = []
  const p = new THREE.Vector3()
  for (const y of ys)
    for (let i = 0; i <= nf; i++) {
      bodyPoint((i / nf) * Math.PI * 2, y, p)
      pos.push(p.x, p.y, p.z)
      const d = Math.abs(y) - 1.98
      // light that can't reach the crease beside the cloth
      const a = d < 0 ? 0.35 : 1 - 0.5 * Math.exp(-d / 0.2) - 0.26 * Math.exp(-d / 0.95)
      col.push(a, a * lerp(0.93, 1, a), a * lerp(0.9, 1, a))
    }
  const w = nf + 1
  for (let j = 0; j < ys.length - 1; j++)
    for (let i = 0; i < nf; i++) {
      const a = j * w + i
      idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  const n = g.attributes.normal
  for (let j = 0; j < ys.length; j++) {
    const a = j * w
    const v = new THREE.Vector3(n.getX(a) + n.getX(a + nf), n.getY(a) + n.getY(a + nf), n.getZ(a) + n.getZ(a + nf)).normalize()
    n.setXYZ(a, v.x, v.y, v.z)
    n.setXYZ(a + nf, v.x, v.y, v.z)
  }
  return g
}

// A soft pool of dark, for where the body rests
function pool() {
  const [c, g] = canvas(256, 256)
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  for (const [at, v] of [[0, 255], [0.35, 190], [0.62, 70], [0.82, 16], [1, 0]]) r.addColorStop(at, `rgb(${v},${v},${v})`)
  g.fillStyle = r
  g.fillRect(0, 0, 256, 256)
  return new THREE.CanvasTexture(c)
}

// Warmth comes back across the cloth from where the hand is: uWarm 0 cold, 1 warm
const warmUniform = { value: 1 }
function warmth(sh) {
  sh.uniforms.uWarm = warmUniform
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vS;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvS = abs(position.x - 1.5);')
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vS; uniform float uWarm;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      { float w = smoothstep(0., 1., clamp(uWarm*2.6 - vS*.16, 0., 1.)); diffuseColor.rgb *= mix(vec3(.66,.8,1.08), vec3(1.), w); }`)
}

const breathe = () => new Promise((ok) => setTimeout(ok))

// dead() lets a page that was left while loading stop the work early
export async function createStage(el, { high = true, dead = () => false } = {}) {
  const context = el.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance' })
  if (!context) throw new Error('No WebGL here')
  const renderer = new THREE.WebGLRenderer({ canvas: el, context })
  const scene = new THREE.Scene()
  let bend
  let env
  let key
  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    const seen = new Set()
    scene.traverse((o) => {
      o.geometry?.dispose()
      for (const m of [o.material, o.customDepthMaterial].flat()) {
        if (!m || seen.has(m)) continue
        seen.add(m)
        for (const val of Object.values(m)) if (val?.isTexture) val.dispose()
        m.dispose()
      }
    })
    bend?.tex?.dispose()
    env?.dispose()
    key?.shadow?.map?.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }

  try {
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false // only when something has moved: see render()
  renderer.setClearColor(0, 0)

  env = studio(renderer)
  scene.environment = env.texture
  scene.environmentIntensity = 0.5
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 200)

  key = new THREE.DirectionalLight(GOLD_LIGHT, 2.7)
  key.position.set(-13, 15, 15)
  key.castShadow = true
  key.shadow.mapSize.setScalar(high ? 2048 : 1280)
  Object.assign(key.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 4, far: 48 })
  key.shadow.radius = high ? 10 : 6
  key.shadow.bias = -0.0006
  key.shadow.normalBias = 0.035
  const rim = new THREE.DirectionalLight('#a9b6dc', 1.25)
  rim.position.set(14, 8, -13)
  const rim2 = new THREE.DirectionalLight('#a9b6dc', 0.6)
  rim2.position.set(-15, 6, -10)
  scene.add(key, key.target, rim, rim2)

  const detail = high ? 1 : 0.62
  bend = new Bend()
  await breathe()
  if (dead()) { cleanup(); return null }
  const root = new THREE.Group()
  scene.add(root)

  // --- cloth
  const cotton = weave(high ? 1024 : 512)
  const clothOpts = {
    map: cotton.map,
    normalMap: cotton.normalMap,
    vertexColors: true,
    roughness: 0.95,
    sheen: 0.8,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color('#fff1e0'),
    envMapIntensity: 1,
  }
  const cloth = bendMaterial(new THREE.MeshPhysicalMaterial({ ...clothOpts, color: '#f7eddd', normalScale: new THREE.Vector2(0.55, 0.55) }), bend, warmth)
  const bound = bendMaterial(new THREE.MeshPhysicalMaterial({ ...clothOpts, color: '#eee0c9', normalScale: new THREE.Vector2(0.7, 0.7) }), bend, warmth)
  const thread = bendMaterial(new THREE.MeshPhysicalMaterial({ color: '#f1e3c8', roughness: 0.8, sheen: 0.6, sheenRoughness: 0.4, sheenColor: new THREE.Color('#fff0da') }), bend, warmth)
  const fuzzMat = bendMaterial(new THREE.MeshStandardMaterial({ color: '#fff4e4', roughness: 1, side: THREE.DoubleSide, transparent: true, opacity: 0.42, depthWrite: false }), bend)
  const depth = bendDepth(bend)
  const band = new THREE.Group()
  const sewn = (geo, mat, cast = true) => {
    const m = new THREE.Mesh(geo, mat)
    m.frustumCulled = false
    m.castShadow = cast
    m.receiveShadow = true
    m.customDepthMaterial = depth
    band.add(m)
    return m
  }
  await breathe()
  if (dead()) { cleanup(); return null }
  sewn(bandGeometry(detail), cloth)
  await breathe()
  if (dead()) { cleanup(); return null }
  const pocket = pocketGeometry(detail)
  const pocketMat = cloth.clone()
  bendMaterial(pocketMat, bend, warmth)
  pocketMat.side = THREE.DoubleSide
  sewn(pocket.face, pocketMat)
  sewn(pocket.binding, bound)
  await breathe()
  if (dead()) { cleanup(); return null }
  sewn(threadGeometry(detail), thread, false)
  await breathe()
  if (dead()) { cleanup(); return null }
  const fuzz = sewn(fuzzGeometry(high ? 42000 : 11000), fuzzMat, false)
  fuzz.renderOrder = 3
  root.add(band)

  // --- body
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: '#ab948a', roughness: 0.74, vertexColors: true, transparent: true, sheen: 0.22, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ffd9c4') })
  const body = new THREE.Mesh(bodyGeometry(), bodyMat)
  body.receiveShadow = true
  body.renderOrder = 1
  root.add(body)
  // What the baby lies on: nothing but the shadow
  const bed = new THREE.Group()
  const floor = new THREE.ShadowMaterial({ color: '#0b0512' })
  const rest = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), floor)
  rest.receiveShadow = true
  const under = new THREE.MeshBasicMaterial({ color: '#0b0512', alphaMap: pool(), transparent: true, depthWrite: false })
  bed.add(rest, new THREE.Mesh(new THREE.PlaneGeometry(17, 25), under))
  bed.children[1].position.set(0, -0.6, 0.01)
  bed.rotation.set(0, Math.PI / 2, 0)
  bed.position.x = -5.25
  bed.renderOrder = -1
  root.add(bed)

  // --- pod
  const face = await podFace(CONTACTS, { x: -0.12, y: 0.02, size: 1.02 })
  if (dead()) { cleanup(); return null }
  const plum = { color: '#3f2a5e', roughness: 0.52, sheen: 0.22, sheenRoughness: 0.5, sheenColor: new THREE.Color('#a58fae'), envMap: env.texture, envMapIntensity: 0.75 }
  const silicone = new THREE.MeshPhysicalMaterial({ ...plum, map: face.map, normalMap: face.normalMap, roughnessMap: face.roughnessMap, roughness: 0.62, normalScale: new THREE.Vector2(1, 1) })
  const plain = new THREE.MeshPhysicalMaterial({ ...plum })
  const insideMat = new THREE.MeshPhysicalMaterial({ color: '#36234a', roughness: 0.62, side: THREE.DoubleSide, envMapIntensity: 0.8 })
  const rimMat = new THREE.MeshPhysicalMaterial({ ...plum, color: '#4a3060', roughness: 0.46, side: THREE.DoubleSide })
  const geo = podGeometry(detail)
  const pod = new THREE.Group()
  const lid = new THREE.Group()
  const base = new THREE.Group()
  const solid = (g, m, parent) => {
    const x = new THREE.Mesh(g, m)
    x.castShadow = x.receiveShadow = true
    parent.add(x)
    return x
  }
  solid(geo.lid, silicone, lid)
  solid(geo.lidIn, insideMat, lid)
  solid(geo.lidLip, insideMat, lid)
  solid(geo.base, plain, base)
  solid(geo.baseIn, insideMat, base)
  solid(geo.baseLip, rimMat, base)
  const gold = new THREE.MeshPhysicalMaterial({ color: '#f8dcae', metalness: 1, roughness: 0.28, envMap: env.texture, envMapIntensity: 1.5 })
  for (const [x, y, r] of CONTACTS) {
    const c = solid(dome(r), gold, lid)
    c.castShadow = false
    const e = 0.05
    const nx = (lidHeight(x - e, y) - lidHeight(x + e, y)) / (2 * e)
    const ny = (lidHeight(x, y - e) - lidHeight(x, y + e)) / (2 * e)
    const n = new THREE.Vector3(nx, ny, 1).normalize()
    c.position.set(x, y, lidHeight(x, y)).addScaledVector(n, 0.008)
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
  }
  pod.add(base, lid)
  root.add(pod)

  // --- probe
  const steel = new THREE.MeshPhysicalMaterial({ color: '#eaddcd', metalness: 1, roughness: 0.32, normalMap: brushed(512, 256, 0.9), normalScale: new THREE.Vector2(0.35, 0.35), anisotropy: 0.45, envMap: env.texture, envMapIntensity: 1.35 })
  steel.normalMap.repeat.set(2, 1)
  const probe = new THREE.Group()
  root.add(probe)
  solid(probeGeometry(), steel, probe)
  for (const g of probeBack()) solid(g, plain, probe)

  // --- inside, and the lead
  const sleeve = solid(sleeveGeometry(), plain, base)
  const free = 2
  await breathe()
  if (dead()) { cleanup(); return null }
  const circuit = buildCircuit({ env: env.texture, high, reach: free + SLEEVE.end - SLEEVE.x, sleeveZ: SLEEVE.z })
  base.add(circuit.group)
  const lead = new Lead(circuit)
  root.add(lead.group)

  // The reading leaving: one faint wave, outwards from the antenna
  const waveMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { t: { value: 0 }, on: { value: 0 } },
    vertexShader: 'varying vec2 q; void main(){ q = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 q; uniform float t; uniform float on; void main(){ float r = length(q); float e = 1.-pow(1.-t,2.); float w = .05+.22*e; float a = exp(-pow((r-.35-3.1*e)/w,2.)); float side = smoothstep(-.1,.85,-q.x/max(r,.001)); float f = a*side*on*smoothstep(0.,.08,t)*pow(1.-t,1.6)*.5; gl_FragColor = vec4(vec3(1.,.8,.5)*f, f*.3); }',
  })
  const wave = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), waveMat)
  wave.position.set(-1.5, 0.2, 0.05)
  wave.renderOrder = 6
  wave.raycast = () => {}
  base.add(wave)

  const pose = { open: 0, body: 1, warm: 1, yaw: 0, pitch: 0, roll: 0, slide: 0, apart: 0, lid: 0, lidTo: [0, 0, 0], pivot: [0, 0, 0], turn: [0, 0], band: [0, 0, 0], pod: [0, 0, 6, 0, 0, 0], cam: [0, 0, 34], look: [0, 0, 0] }
  const eul = new THREE.Euler()
  const story = new THREE.Quaternion()
  const back = new THREE.Quaternion()
  const qa = new THREE.Quaternion()
  const qb = new THREE.Quaternion()
  const v = new THREE.Vector3()
  const UP = new THREE.Vector3(0, 1, 0)
  const ends = [0, 1].map(() => ({ p: new THREE.Vector3(), d: new THREE.Vector3(), y: new THREE.Vector3() }))
  function place() {
    bend.set(pose.open)
    bodyMat.opacity = pose.body
    // The body itself stays hidden: a faceless shape read as a loaf, so the band shows as a worn loop.
    // It still catches taps for Hold to warm, and its shadow pool stays.
    body.visible = false
    bed.visible = pose.body > 0.004
    floor.opacity = 0.34 * pose.body
    under.opacity = 0.8 * pose.body
    body.castShadow = false
    warmUniform.value = pose.warm
    // The story's own turn, then whatever the viewer's hand adds
    story.setFromEuler(eul.set(pose.pitch, pose.yaw, pose.roll, 'XYZ'))
    root.quaternion.setFromEuler(eul.set(pose.turn[1], pose.turn[0], 0, 'XYZ'))
    v.set(...pose.pivot)
    root.position.copy(v).sub(v.clone().applyQuaternion(root.quaternion))
    root.quaternion.multiply(story)
    back.copy(story).invert()
    band.position.set(...pose.band).applyQuaternion(back)

    // Out through the pocket's mouth: pod first, straight back; then lead and probe,
    // following the channel inside the cloth.
    const d = pose.slide * 7.6
    const away = smooth(2.6, 7.6, d)
    pod.position.set(-d, 0, bend.at(0).z + POD_LIFT + away * 1.1).add(band.position)
    pod.quaternion.setFromAxisAngle(UP, -0.16 * away)
    const s = PROBE_S - d + 0.55 * smooth(0.3, 2, d)
    const inCloth = smooth(0.8, 2.1, s)
    const q = bend.at(Math.max(s, 0))
    const n = lerp(inner(PROBE_S, 0), 0.12, smooth(0, 0.45, d))
    probe.position.set(lerp(s, q.x + Math.sin(q.a) * n, inCloth), 0, lerp(bend.at(0).z + 0.56 + away * 0.8, q.z + Math.cos(q.a) * n, inCloth)).add(band.position)
    probe.quaternion.setFromAxisAngle(UP, Math.PI + q.a * inCloth)
    bend.uniforms.uBulge.value.set(s, 0.36 * smooth(0, 0.32, d) * smooth(0.4, 1.6, s))

    // Then apart, each to its own place
    if (pose.apart > 0) {
      const [x, y, z, rx, ry, rz] = pose.pod
      const k = pose.apart
      qa.copy(back).multiply(qb.setFromEuler(eul.set(rx, ry, rz)))
      v.set(x, y, z).applyQuaternion(back)
      const reach = pose.reach ?? [5.62, -0.1, 0.02]
      pod.position.lerp(v, k)
      pod.quaternion.slerp(qa, k)
      v.add(new THREE.Vector3(...reach).applyQuaternion(qa))
      probe.position.lerp(v, k)
      qa.multiply(qb.setFromEuler(eul.set(...(pose.probeTurn ?? [-0.22, 0.28, Math.PI]))))
      probe.quaternion.slerp(qa, k)
    }
    const L = pose.lid
    // straight up off its seam first, then aside and behind
    const aside = smooth(0.2, 1, L)
    lid.position.set(pose.lidTo[0] * aside, pose.lidTo[1] * aside, 2.2 * smooth(0, 0.42, L) * (1 - smooth(0.4, 1, L)) + pose.lidTo[2] * smooth(0.4, 1, L))
    lid.rotation.set(-0.42 * aside, -0.3 * aside, 0.1 * aside)

    const [e0, e1] = ends
    const worn = 1 - smooth(0.1, 1.3, d)
    sleeve.morphTargetInfluences[0] = worn
    e0.p.set(SLEEVE.end - 0.03, 0, SLEEVE.z - SLEEVE.dip * 0.92 * worn).applyQuaternion(pod.quaternion).add(pod.position)
    e0.d.set(1, 0, -2 * worn).normalize().applyQuaternion(pod.quaternion)
    e0.y.set(0, 1, 0).applyQuaternion(pod.quaternion)
    e1.p.set(...TAIL).applyQuaternion(probe.quaternion).add(probe.position)
    e1.d.set(-1, 0, 0).applyQuaternion(probe.quaternion)
    e1.y.set(0, 1, 0).applyQuaternion(probe.quaternion)
    lead.set(e0, e1, free)
    lead.group.visible = d > 0.02
    circuit.group.visible = L > 0.001
    circuit.u.head.value = pose.head ?? -9
    circuit.u.glow.value = pose.glow ?? 0
    circuit.ua.head.value = pose.antHead ?? -9
    circuit.ua.glow.value = pose.antGlow ?? 0
    waveMat.uniforms.t.value = pose.wave ?? 0
    waveMat.uniforms.on.value = pose.waveOn ?? 0
    wave.visible = pose.waveOn > 0 && pose.wave > 0 && pose.wave < 1
    key.color.lerpColors(COOL_LIGHT, GOLD_LIGHT, pose.warm)
    key.intensity = lerp(1.6, 2.7, pose.warm)
    scene.environmentIntensity = lerp(0.32, 0.5, pose.warm)
    camera.position.set(...pose.cam)
    camera.lookAt(...pose.look)
  }

  let size = [1, 1, 1]
  let cap = 2
  let level = 0
  let moved = ''
  let facing = ''
  let skipped = 0
  const ray = new THREE.Raycaster()
  if (dead()) {
    cleanup()
    return null
  }
  // Draw everything once, small and unseen, so nothing stutters when it first appears
  renderer.setSize(64, 64, false)
  Object.assign(pose, { open: 1, slide: 1, apart: 1, lid: 1, waveOn: 1, wave: 0.5 })
  place()
  renderer.shadowMap.needsUpdate = true
  renderer.compile(scene, camera)
  renderer.render(scene, camera)
  await breathe()
  if (dead()) {
    cleanup()
    return null
  }

  return {
    circuit, pose, root,
    set(p) {
      Object.assign(pose, p)
    },
    resize(w, h, dpr) {
      if (!w || !h) return
      size = [w, h, dpr]
      renderer.setPixelRatio(Math.min(dpr, cap))
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    },
    // Where a labelled part is on the page, and whether it faces the viewer
    project(name) {
      const on = name === 'probe' ? probe : base
      v.set(...(name === 'probe' ? [0, 0, 0.2] : ANCHOR[name]))
      on.localToWorld(v)
      const n = new THREE.Vector3(0, 0, 1).transformDirection(on.matrixWorld)
      const see = camera.position.clone().sub(v).normalize()
      const facing = smooth(0.12, 0.36, n.dot(see))
      v.project(camera)
      return { x: (v.x * 0.5 + 0.5) * size[0], y: (0.5 - v.y * 0.5) * size[1], facing }
    },
    // Is this point on the baby, the band or its pod?
    touches(x, y) {
      ray.setFromCamera(new THREE.Vector2((x / size[0]) * 2 - 1, 1 - (y / size[1]) * 2), camera)
      if (ray.intersectObject(pod, true).length) return true
      return ray.intersectObject(body).length > 0
    },
    // One step cheaper, for a device that can't keep up. False when there is nothing left.
    lower() {
      level++
      if (level === 1) fuzz.visible = false
      else if (level === 2) {
        key.shadow.mapSize.setScalar(1024)
        key.shadow.map?.dispose()
        key.shadow.map = null
      } else if (level === 3) cap = 1.5
      else if (level === 4) cap = 1.15
      else return false
      this.resize(...size)
      return true
    },
    render() {
      place()
      // out of the frame in Circuit, so don't spend time on it
      band.visible = pose.band[0] < 20
      // Parts moving against each other need new shadows every frame; a slow turn of the
      // whole, every third, which nobody can see
      const parts = [pose.open, pose.slide, pose.apart, pose.lid, pose.band, pose.pod, pose.body > 0.5, level].join()
      const turned = root.quaternion.toArray().join()
      if (parts !== moved || (turned !== facing && ++skipped > 2)) {
        renderer.shadowMap.needsUpdate = true
        moved = parts
        facing = turned
        skipped = 0
      }
      renderer.render(scene, camera)
    },
    dispose: cleanup,
  }
  } catch (err) {
    cleanup()
    throw err
  }
}
