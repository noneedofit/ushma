// The scene: object, light and camera. It knows nothing about the page or the story;
// it is told a pose and draws it.
import * as THREE from 'three'
import { Bend, bendDepth, bendMaterial, bodyPoint, lerp, smooth } from './bend'
import { PROBE_S, bandGeometry, fuzzGeometry, inner, pocketGeometry, threadGeometry } from './cloth'
import { Lead, buildCircuit } from './circuit'
import { POD_LIFT, SLEEVE, TAIL, lidHeight, podGeometry, probeBack, probeGeometry, sleeveGeometry } from './shapes'
import { brushed, podFace, weave } from './textures'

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
  panel('#8fa3ff', 3.2, 3, 14, 10, 5, -9)
  panel('#8fa3ff', 1.8, 3, 12, -12, 4, -8)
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
  for (let y = -11; y < -2.6; y += 0.28) ys.push(y)
  for (let y = -2.6; y < 2.6; y += 0.07) ys.push(y)
  for (let y = 2.6; y <= 10; y += 0.28) ys.push(y)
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
      const a = d < 0 ? 0.35 : 1 - 0.5 * Math.exp(-d / 0.14) - 0.2 * Math.exp(-d / 0.75)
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

export async function createStage(el, { high = true, alpha = true } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha, powerPreference: 'high-performance', preserveDrawingBuffer: false })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.setClearColor(0, 0)

  const scene = new THREE.Scene()
  const env = studio(renderer)
  scene.environment = env.texture
  scene.environmentIntensity = 0.5
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 200)

  const key = new THREE.DirectionalLight(GOLD_LIGHT, 2.7)
  key.position.set(-13, 15, 15)
  key.castShadow = true
  key.shadow.mapSize.setScalar(high ? 4096 : 1536)
  Object.assign(key.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 4, far: 48 })
  key.shadow.radius = high ? 7 : 3
  key.shadow.bias = -0.0006
  key.shadow.normalBias = 0.035
  const rim = new THREE.DirectionalLight('#93a6ff', 1.5)
  rim.position.set(14, 8, -13)
  const rim2 = new THREE.DirectionalLight('#8d9cff', 0.8)
  rim2.position.set(-15, 6, -10)
  scene.add(key, key.target, rim, rim2)

  const detail = high ? 1 : 0.62
  const bend = new Bend()
  const root = new THREE.Group()
  scene.add(root)

  // --- cloth
  const cotton = weave(high ? 1024 : 512)
  const clothOpts = {
    map: cotton.map,
    normalMap: cotton.normalMap,
    vertexColors: true,
    roughness: 0.95,
    sheen: 0.55,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color('#fff1e0'),
    envMapIntensity: 1,
  }
  const cloth = bendMaterial(new THREE.MeshPhysicalMaterial({ ...clothOpts, color: '#f6ecdb', normalScale: new THREE.Vector2(0.85, 0.85) }), bend)
  const bound = bendMaterial(new THREE.MeshPhysicalMaterial({ ...clothOpts, color: '#ecdcc2', normalScale: new THREE.Vector2(0.7, 0.7) }), bend)
  const thread = bendMaterial(new THREE.MeshPhysicalMaterial({ color: '#fff6e6', roughness: 0.7, sheen: 0.6, sheenRoughness: 0.4, sheenColor: new THREE.Color('#fff0da') }), bend)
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
  sewn(bandGeometry(detail), cloth)
  const pocket = pocketGeometry(detail)
  const pocketMat = cloth.clone()
  bendMaterial(pocketMat, bend)
  pocketMat.side = THREE.DoubleSide
  sewn(pocket.face, pocketMat)
  sewn(pocket.binding, bound)
  sewn(threadGeometry(detail), thread, false)
  const fuzz = sewn(fuzzGeometry(high ? 26000 : 8000), fuzzMat, false)
  fuzz.renderOrder = 3
  root.add(band)

  // --- body
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: '#9a7d77', roughness: 0.6, vertexColors: true, transparent: true, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ffd9c4') })
  bodyMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vY;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvY = position.y;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vY;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= smoothstep(-9.4,-5.,vY) * (1.-smoothstep(4.2,8.4,vY));')
  }
  const body = new THREE.Mesh(bodyGeometry(), bodyMat)
  body.receiveShadow = true
  body.renderOrder = 1
  root.add(body)

  // --- pod
  const face = await podFace(CONTACTS, { x: -0.12, y: 0.02, size: 1.02 })
  const plum = { color: '#4d3274', roughness: 0.5, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color('#9a78b8'), envMap: env.texture, envMapIntensity: 0.85 }
  const silicone = new THREE.MeshPhysicalMaterial({ ...plum, map: face.map, normalMap: face.normalMap, roughnessMap: face.roughnessMap, roughness: 0.62, normalScale: new THREE.Vector2(1, 1) })
  const plain = new THREE.MeshPhysicalMaterial({ ...plum })
  const insideMat = new THREE.MeshPhysicalMaterial({ color: '#4a2f68', roughness: 0.62, side: THREE.DoubleSide, envMapIntensity: 0.8 })
  const rimMat = new THREE.MeshPhysicalMaterial({ ...plum, color: '#6a4796', roughness: 0.42, side: THREE.DoubleSide })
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
  solid(sleeveGeometry(), plain, base)
  const free = 2
  const circuit = buildCircuit({ env: env.texture, high, reach: free + SLEEVE.end - SLEEVE.x, sleeveZ: SLEEVE.z })
  base.add(circuit.group)
  const lead = new Lead(circuit, env.texture)
  root.add(lead.group)

  const pose = { open: 0, body: 1, warm: 1, yaw: 0, pitch: 0, roll: 0, slide: 0, apart: 0, lid: 0, turn: [0, 0], band: [0, 0, 0], pod: [0, 0, 6, 0, 0, 0], cam: [0, 0, 34], look: [0, 0, 0] }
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
    body.visible = pose.body > 0.004
    body.castShadow = pose.body > 0.5
    // The story's own turn, then whatever the viewer's hand adds
    story.setFromEuler(eul.set(pose.pitch, pose.yaw, pose.roll, 'XYZ'))
    root.quaternion.setFromEuler(eul.set(pose.turn[1], pose.turn[0], 0, 'XYZ')).multiply(story)
    back.copy(story).invert()
    band.position.set(...pose.band).applyQuaternion(back)

    // Out through the pocket's mouth: pod first, straight back; then lead and probe,
    // following the channel inside the cloth.
    const d = pose.slide * 7.6
    const away = smooth(2.6, 7.6, d)
    pod.position.set(-d, 0, bend.at(0).z + POD_LIFT + away * 1.1).add(band.position)
    pod.quaternion.setFromAxisAngle(UP, -0.16 * away)
    const s = PROBE_S - d + 0.55 * smooth(0.3, 2, d)
    const inCloth = smooth(1.5, 2.9, s)
    const q = bend.at(Math.max(s, 0))
    const n = lerp(inner(PROBE_S, 0), 0.17, smooth(0, 0.45, d))
    probe.position.set(lerp(s, q.x + Math.sin(q.a) * n, inCloth), 0, lerp(bend.at(0).z + 0.56 + away * 0.8, q.z + Math.cos(q.a) * n, inCloth)).add(band.position)
    probe.quaternion.setFromAxisAngle(UP, Math.PI + q.a * inCloth)
    bend.uniforms.uBulge.value.set(s, 0.2 * smooth(0.15, 0.8, d) * smooth(-2.6, -1.2, s))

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
    lid.position.set(-0.35 * smooth(0.3, 1, L), 3.35 * smooth(0.22, 1, L), 1.7 * smooth(0, 0.4, L) - 3.4 * smooth(0.45, 1, L))
    lid.rotation.set(-0.5 * smooth(0.15, 1, L), 0.16 * L, 0.05 * L)

    const [e0, e1] = ends
    e0.p.set(SLEEVE.end - 0.03, 0, SLEEVE.z).applyQuaternion(pod.quaternion).add(pod.position)
    e0.d.set(1, 0, 0).applyQuaternion(pod.quaternion)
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
    key.color.lerpColors(COOL_LIGHT, GOLD_LIGHT, pose.warm)
    key.intensity = lerp(1.6, 2.7, pose.warm)
    scene.environmentIntensity = lerp(0.32, 0.5, pose.warm)
    camera.position.set(...pose.cam)
    camera.lookAt(...pose.look)
  }

  return {
    scene, camera, renderer, root, key, pose, THREE, circuit, pod, probe, lid,
    set(p) {
      Object.assign(pose, p)
    },
    resize(w, h, dpr) {
      renderer.setPixelRatio(dpr)
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    },
    render() {
      place()
      renderer.render(scene, camera)
    },
    dispose() {
      const seen = new Set()
      scene.traverse((o) => {
        o.geometry?.dispose()
        for (const m of [o.material, o.customDepthMaterial].flat()) {
          if (!m || seen.has(m)) continue
          seen.add(m)
          for (const v of Object.values(m)) if (v?.isTexture) v.dispose()
          m.dispose()
        }
      })
      bend.tex.dispose()
      env.dispose()
      key.shadow.map?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
    smooth,
  }
}
