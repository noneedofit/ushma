import { useEffect, useMemo, useState } from 'react'
import { LangCtx, STR } from './i18n'
import { demo, isLive } from './data/api'
import AshaList from './views/AshaList'
import BabyDetail from './views/BabyDetail'
import FamilyPage from './views/FamilyPage'
import mark from './assets/art/ushma-ember-mark.svg'

function useRoute() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => {
      setHash(location.hash)
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const [, view, id] = hash.replace(/^#\/?/, '/').split('/')
  return { view: view || 'list', id }
}

export default function App() {
  const { view, id } = useRoute()
  const [lang, setLang] = useState(() => new URLSearchParams(location.search).get('lang') || localStorage.ushmaLang || 'en')
  const [cooling, setCooling] = useState(false)
  const ctx = useMemo(() => ({ lang, t: STR[lang], setLang }), [lang])
  const t = STR[lang]

  useEffect(() => {
    document.documentElement.lang = lang
    localStorage.ushmaLang = lang
  }, [lang])

  const family = view === 'family'

  return (
    <LangCtx.Provider value={ctx}>
      <div className={`app ${family ? 'is-family' : ''}`}>
        <header className="top">
          <a className="brand" href="#/">
            <img src={mark} alt="" width="22" height="22" />
            <span>{t.brand}</span>
          </a>
          <button className="lang" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')} aria-label="Switch language">
            <span className={lang === 'en' ? 'on' : ''}>EN</span>
            <span className={lang === 'hi' ? 'on' : ''}>हिन्दी</span>
          </button>
        </header>

        <main>
          {view === 'b' && id ? <BabyDetail id={id} /> : family ? <FamilyPage id={id || 'B01'} /> : <AshaList />}
        </main>

        <footer className="foot">
          <span className={`source ${isLive ? 'live' : ''}`}>{isLive ? t.liveApi : t.mock}</span>
          {demo && !family && (
            <button
              className="cool"
              onClick={() => {
                if (cooling) {
                  demo.reset()
                  setCooling(false)
                } else {
                  demo.start()
                  setCooling(true)
                  location.hash = '#/'
                }
              }}
            >
              {cooling ? t.reset : t.cool}
            </button>
          )}
          <span className="proto">{t.prototype}</span>
        </footer>
      </div>
    </LangCtx.Provider>
  )
}
