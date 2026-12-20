import { useT } from '../i18n'

// Three thin bars, Coached -> ASHA -> Referral, lit up to the current level.
export default function Filament({ level }) {
  const { t } = useT()
  const keys = ['coach', 'asha', 'referral']
  return (
    <span className="filament" aria-label={t.rung[keys[level - 1]]}>
      {keys.map((k, i) => (
        <span key={k} className={`seg ${k} ${i < level ? 'lit' : ''}`}>
          <i />
          <b>{t.rung[k]}</b>
        </span>
      ))}
    </span>
  )
}
