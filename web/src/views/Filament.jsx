import { useT } from '../i18n'

// Coached -> ASHA alerted -> Referral. Reached steps are bright, the current one underlined.
export default function Ladder({ level }) {
  const { t } = useT()
  const keys = ['coach', 'asha', 'referral']
  return (
    <ol className="ladder" aria-label={t.rung[keys[level - 1]]}>
      {keys.map((k, i) => (
        <li key={k} className={i < level ? (i === level - 1 ? 'now' : 'done') : ''}>
          {t.rung[k]}
        </li>
      ))}
    </ol>
  )
}
