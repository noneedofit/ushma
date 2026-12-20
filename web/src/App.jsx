import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { LangCtx, STR } from './i18n'
import { demo, hasApi } from './data/api'
import AshaList from './views/AshaList'
import BabyDetail from './views/BabyDetail'
import FamilyPage from './views/FamilyPage'
import Night from './views/Night'
import { readItem, writeItem } from './views/level'
import Poster from './band/Poster'

const Band = lazy(() => import('./views/Band'))

const LANGS = [['en', 'EN'], ['hi', 'हिंदी'], ['hl', 'Hinglish']]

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
  const [lang, setLang] = useState(() => {
    const l = new URLSearchParams(location.search).get('lang') || readItem('ushmaLang')
    return STR[l] ? l : 'en'
  })
  const [cooling, setCooling] = useState(false)
  const ctx = useMemo(() => ({ lang, t: STR[lang], setLang }), [lang])
  const t = STR[lang]

  useEffect(() => {
    document.documentElement.lang = lang === 'hi' ? 'hi' : lang === 'hl' ? 'hi-Latn' : 'en'
    writeItem('ushmaLang', lang)
  }, [lang])

  const family = view === 'family'
  const langs = (
    <nav className="lang" aria-label="Language">
      {LANGS.map(([k, label]) => (
        <button key={k} className={lang === k ? 'on' : ''} aria-pressed={lang === k} onClick={() => setLang(k)} lang={k === 'hi' ? 'hi' : 'en'}>
          {label}
        </button>
      ))}
    </nav>
  )

  const startDemo = () => {
    demo.start()
    setCooling(true)
    location.hash = '#/'
  }

  if (view === 'night') {
    return (
      <LangCtx.Provider value={ctx}>
        <Night onPhone={startDemo} langs={langs} />
      </LangCtx.Provider>
    )
  }

  if (view === 'band') {
    return (
      <LangCtx.Provider value={ctx}>
        <Suspense fallback={<Poster />}>
          <Band langs={langs} record={id === 'record'} />
        </Suspense>
      </LangCtx.Provider>
    )
  }

  return (
    <LangCtx.Provider value={ctx}>
      <div className={`app ${family ? 'is-family' : ''}`}>
        <header className="top">
          {family ? (
            <span className="brand" lang="hi">ऊष्मा</span>
          ) : (
            <a className="brand" href="#/">
              <span lang="hi">ऊष्मा</span>
            </a>
          )}
          {langs}
        </header>

        <main>
          {view === 'b' && id ? <BabyDetail key={id} id={id} /> : family ? <FamilyPage key={id || 'B01'} id={id || 'B01'} /> : <AshaList key={cooling ? 'demo' : 'home'} />}
        </main>

        {view === 'list' && <footer className="foot">
          <span className="source">{hasApi && !cooling ? t.liveApi : t.mock}</span>
            <button
              className="cool"
              onClick={() => {
                if (cooling) {
                  demo.stop()
                  setCooling(false)
                } else {
                  location.hash = '#/night'
                }
              }}
            >
              {!cooling ? t.tryDemo : hasApi ? t.exitDemo : t.reset}
            </button>
        </footer>}
      </div>
    </LangCtx.Provider>
  )
}
