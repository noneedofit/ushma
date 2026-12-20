import { useEffect, useRef } from 'react'
import { createStage } from '../band/stage'
import './band.css'

// A breath of noise over the night, so the soft gradient never shows steps
const noise = () => {
  const c = document.createElement('canvas')
  c.width = c.height = 160
  const g = c.getContext('2d')
  const d = g.createImageData(160, 160)
  for (let i = 0; i < d.data.length; i += 4) {
    d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() < 0.5 ? 0 : 255
    d.data[i + 3] = Math.random() * 7
  }
  g.putImageData(d, 0, 0)
  return `url(${c.toDataURL()})`
}

export default function Band() {
  const host = useRef(null)
  useEffect(() => {
    let stage
    let dead = false
    const canvas = document.createElement('canvas')
    host.current.append(canvas)
    host.current.style.setProperty('--grain', noise())
    createStage(canvas).then((s) => {
      if (dead) return s.dispose()
      stage = s
      s.resize(innerWidth, innerHeight, devicePixelRatio)
      s.render()
      window.__band = s
    })
    return () => {
      dead = true
      stage?.dispose()
      canvas.remove()
    }
  }, [])
  return <div className="band" ref={host} />
}
