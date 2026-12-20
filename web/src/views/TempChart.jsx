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
  const area = `${line}L${x(pts.length - 1)},${H - PAD.b}L${x(0)},${H - PAD.b}Z`
  const marks = alerts
    .map((a) => ({ a, i: pts.findIndex((p) => p.ts >= a.ts) }))
    .filter((m) => m.i >= 0)
  const last = pts.at(-1)

  return (
    <figure className="chart">
      <figcaption>{t.chart}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.chart}>
        <defs>
          <linearGradient id="heat" x1="0" y1={y(37.5)} x2="0" y2={y(LO)} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--vital)" stopOpacity=".42" />
            <stop offset={(y(36.2) - y(37.5)) / (y(LO) - y(37.5))} stopColor="var(--ember)" stopOpacity=".38" />
            <stop offset={(y(35.6) - y(37.5)) / (y(LO) - y(37.5))} stopColor="var(--crimson)" stopOpacity=".5" />
            <stop offset="1" stopColor="var(--crimson)" stopOpacity=".7" />
          </linearGradient>
          <linearGradient id="stroke" x1="0" y1={y(37.5)} x2="0" y2={y(LO)} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--vital)" />
            <stop offset={(y(36.2) - y(37.5)) / (y(LO) - y(37.5))} stopColor="var(--ember)" />
            <stop offset={(y(35.6) - y(37.5)) / (y(LO) - y(37.5))} stopColor="var(--crimson)" />
          </linearGradient>
          <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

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
        <line x1={PAD.l} x2={W - PAD.r} y1={y(35)} y2={y(35)} className="refline" filter="url(#glow)" />
        <text x={W - PAD.r + 6} y={y(35) + 4} className="axis ref">
          35.0
        </text>

        <path d={area} fill="url(#heat)" />
        <path d={line} fill="none" stroke="url(#stroke)" strokeWidth="2.5" strokeLinejoin="round" filter="url(#glow)" />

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
