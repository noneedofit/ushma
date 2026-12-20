import { useT, hhmm } from '../i18n'

const W = 390
const H = 220
const PAD = { l: 16, r: 44, t: 14, b: 26 }
const LO = 34
const HI = 38
const N = 36

// Last 36 skin-contact readings, evenly spaced, against the WHO bands.
export default function TempChart({ readings, alerts }) {
  const { t } = useT()
  const pts = readings.filter((r) => r.contact).slice(-N)
  if (pts.length < 2) return null
  const x = (i) => PAD.l + (i * (W - PAD.l - PAD.r)) / (pts.length - 1)
  const y = (v) => PAD.t + ((HI - Math.max(LO, Math.min(HI, v))) * (H - PAD.t - PAD.b)) / (HI - LO)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.tempC).toFixed(1)}`).join('')
  const marks = alerts
    .map((a) => ({ a, i: pts.findIndex((p) => p.ts >= a.ts) }))
    .filter((m) => m.i >= 0)
  const last = pts.at(-1)

  return (
    <figure className="chart">
      <figcaption>{t.chart}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.chart}>

        <rect x={PAD.l} y={y(37.5)} width={W - PAD.l - PAD.r} height={y(36.5) - y(37.5)} className="band normal" />
        <rect x={PAD.l} y={y(36.5)} width={W - PAD.l - PAD.r} height={y(36.0) - y(36.5)} className="band stress" />

        {[37.5, 36.5, 36.0].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="grid" />
            <text x={W - PAD.r + 6} y={y(v) + 4} className="axis">
              {v.toFixed(1)}
            </text>
          </g>
        ))}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(35)} y2={y(35)} className="refline" />
        <text x={W - PAD.r + 6} y={y(35) + 4} className="axis ref">
          35.0
        </text>
        <path d={line} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />

        {marks.map(({ a, i }) => (
          <circle key={a.ts + a.level} cx={x(i)} cy={y(pts[i].tempC)} r="5" className={`mark ${a.level}`} />
        ))}
        <circle cx={x(pts.length - 1)} cy={y(last.tempC)} r="6" className="head" />

        <text x={PAD.l} y={H - 8} className="axis">
          {hhmm(pts[0].ts)}
        </text>
        <text x={W - PAD.r} y={H - 8} className="axis" textAnchor="end">
          {hhmm(last.ts)}
        </text>
      </svg>
      <p className="legend">
        <span className="k normal">{t.band.normal}</span>
        <span className="k stress">{t.band.stress}</span>
        <span className="k ref">{t.band.ref}</span>
      </p>
    </figure>
  )
}
