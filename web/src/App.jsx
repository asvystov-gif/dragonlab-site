import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import news from './content/news.json'
import {
  LANGS,
  LANG_LABELS,
  LANG_NAMES,
  LangContext,
  applyDocumentLang,
  detectLang,
  getStrings,
  localizeNews,
  saveLang,
  syncUrl,
  useLang,
} from './i18n.js'
import { MerchContext, useHashRoute, useMerch, useMerchStore } from './merch/store.jsx'
import { CartButton, MerchHome, MerchPage } from './merch/Merch.jsx'
import ContactForm from './ContactForm.jsx'

const img = (path) => `${import.meta.env.BASE_URL}img/${path}`

const NAV = [
  ['#about', 'navAbout'],
  ['#help', 'navHelp'],
  ['#news', 'navNews'],
  ['#results', 'navResults'],
  ['#partners', 'navPartners'],
  ['#faq', 'navFaq'],
]

// Mobile (inside the burger menu): all codes in one row, UA · EN · PL · DE · GA.
function LangSwitch() {
  const { lang, setLang, t } = useLang()
  return (
    <div className="lang-switch" role="group" aria-label={t.langSwitch}>
      {LANGS.map((code, i) => (
        <Fragment key={code}>
          {i > 0 && <span className="lang-switch__sep" aria-hidden="true">·</span>}
          <button
            type="button"
            className={`lang-switch__btn${code === lang ? ' lang-switch__btn--active' : ''}`}
            aria-pressed={code === lang}
            aria-label={LANG_NAMES[code]}
            lang={code}
            onClick={() => setLang(code)}
            data-umami-event="lang-switch"
            data-umami-event-lang={code}
          >
            {LANG_LABELS[code]}
          </button>
        </Fragment>
      ))}
    </div>
  )
}

// Desktop: a compact dropdown (five codes inline would make the nav wrap at 861–1280px).
function LangMenu() {
  const { lang, setLang, t } = useLang()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    // pointerdown, not click: the click that opened the menu must not close it again
    const onPointer = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div className="lang-menu" ref={ref}>
      <button
        type="button"
        className="lang-menu__toggle"
        aria-expanded={open}
        aria-controls="lang-menu-list"
        aria-label={`${t.langSwitch}: ${LANG_NAMES[lang]}`}
        onClick={() => setOpen(!open)}
      >
        {LANG_LABELS[lang]}<span className="lang-menu__caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul className="lang-menu__list" id="lang-menu-list">
          {LANGS.map((code) => (
            <li key={code}>
              <button
                type="button"
                className={`lang-menu__item${code === lang ? ' lang-menu__item--active' : ''}`}
                aria-current={code === lang ? 'true' : undefined}
                lang={code}
                onClick={() => { setLang(code); setOpen(false) }}
                data-umami-event="lang-switch"
                data-umami-event-lang={code}
              >
                <span className="lang-menu__code">{LANG_LABELS[code]}</span> {LANG_NAMES[code]}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Header() {
  const { t } = useLang()
  const merch = useMerch()
  const [open, setOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <header className={`header${open ? ' header--open' : ''}`}>
      <div className="container header__inner">
        <a href="#top" className="logo" onClick={close}>
          <img className="logo__img" src={img('site/logo-white.png')} alt="" width="30" height="34" />
          <span>DragonLab <span className="logo__team">TEAM</span></span>
        </a>
        <CartButton onClick={close} />
        <button
          type="button"
          className="nav-toggle"
          aria-expanded={open}
          aria-controls="main-nav"
          aria-label={open ? t.menuClose : t.menuOpen}
          onClick={() => setOpen(!open)}
        >
          <span className="nav-toggle__bar" />
          <span className="nav-toggle__bar" />
          <span className="nav-toggle__bar" />
        </button>
        <nav className="nav" id="main-nav" aria-label={t.mainNav}>
          {NAV.map(([href, key]) => <a key={href} href={href} onClick={close}>{t[key]}</a>)}
          {merch.available && <a href="#/merch" onClick={close}>{t.merch.nav}</a>}
          <a href="#contact" className="btn btn--outline" onClick={(e) => { close(); e.preventDefault(); setContactOpen(true) }} data-umami-event="contact-header">{t.contact}</a>
          <LangSwitch />
          <LangMenu />
        </nav>
      </div>
      {contactOpen && <ContactForm onClose={() => setContactOpen(false)} />}
    </header>
  )
}

// The Play button follows admin → settings (/api/features); where there is no API (GitHub Pages) the game stays on.
function useGameEnabled() {
  const [on, setOn] = useState(null)
  useEffect(() => {
    let alive = true
    fetch('/api/features', { headers: { accept: 'application/json' } })
      .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null))
      .then((d) => alive && setOn(!(d && d.game === false)))
      .catch(() => alive && setOn(true))
    return () => { alive = false }
  }, [])
  return on
}

function Hero() {
  const { t } = useLang()
  const game = useGameEnabled()
  return (
    <section className="hero" id="top">
      <video
        className="hero__video"
        src={`${import.meta.env.BASE_URL}video/hero.mp4`}
        poster={img('site/hero.webp')}
        autoPlay
        muted
        loop
        playsInline
        aria-hidden="true"
      />
      <div className="container hero__content">
        <h1>{t.heroTitle}</h1>
        <p>{t.heroText}</p>
        <div className="hero__actions">
          <a href="#support" className="btn" data-umami-event="support-hero">{t.supportBtn}</a>
          {game && <a href={`${import.meta.env.BASE_URL}game/`} className="btn btn--outline hero__play" data-umami-event="play-hero">▶ {t.playBtn}</a>}
        </div>
      </div>
    </section>
  )
}

function About() {
  const { t, site } = useLang()
  return (
    <section className="section" id="about">
      <div className="container">
        <h2>{t.aboutTitle}</h2>
        <div className="grid-2">
          <img className="photo" src={img('site/team.webp')} alt={t.aboutPhotoAlt} loading="lazy" />
          <div>
            <h3>{t.aboutGreeting}</h3>
            <p>{t.aboutText}</p>
            <div className="stats">
              {site.stats.map((s) => (
                <div key={s.value}>
                  <div className="stat__num">{s.value}</div>
                  <div className="stat__label">{s.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="banner">{t.banner}</div>
      </div>
    </section>
  )
}

function Goals() {
  const { t, site } = useLang()
  return (
    <section className="section section--accent">
      <div className="container grid-2">
        <h2>{t.goalsTitle}</h2>
        <ul className="goals">{site.goals.map((g) => <li key={g}>{g}</li>)}</ul>
      </div>
    </section>
  )
}

// The PayPal email is stored encoded and never rendered, so scrapers can't harvest it from the page.
const decodePayPal = (e) => atob(e).split('').reverse().join('')
const PAYPAL_SEND = 'https://www.paypal.com/myaccount/transfer/homepage/pay'

function PayPal({ e, title, hint, copy, copied, button }) {
  const [done, setDone] = useState(false)
  const copyEmail = () => {
    const address = decodePayPal(e)
    const ok = () => { setDone(true); setTimeout(() => setDone(false), 2500) }
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(address).then(ok, ok)
    const ta = document.createElement('textarea')
    ta.value = address; document.body.appendChild(ta); ta.select()
    try { document.execCommand('copy') } catch { /* ignore */ }
    ta.remove(); ok()
  }
  const onCopy = () => { copyEmail(); window.umami?.track('paypal-copy') }
  const onOpen = () => { copyEmail(); window.umami?.track('paypal-open') }
  return (
    <div className="paypal">
      <p className="paypal__title"><strong>{title}</strong></p>
      <p className="paypal__hint">{hint}</p>
      <div className="paypal__row">
        <button type="button" className="btn btn--outline paypal__copy" onClick={onCopy} aria-live="polite">{done ? copied : copy}</button>
        <a className="btn paypal__btn" href={PAYPAL_SEND} target="_blank" rel="noopener" onClick={onOpen}>{button}</a>
      </div>
    </div>
  )
}

function Support() {
  const { t, site } = useLang()
  const { monobankUrl, qrImage, jarName, uses = [], collage = [], paypal } = site.donate
  return (
    <section className="section support" id="support">
      <div className="container">
        <div className="support__grid">
          <div className="support__main">
            <h2>{t.supportTitle}</h2>
            <p className="support__lead"><strong>{t.supportLeadStrong}</strong> {t.supportLead}</p>
            <p>{t.supportNoProfit}</p>
            {uses.length > 0 && (
              <>
                <h3 className="support__subtitle">{t.supportUsesTitle}</h3>
                <ul className="support__uses">
                  {uses.map((u) => (
                    <li key={u.title}><strong>{u.title}</strong><span>{u.text}</span></li>
                  ))}
                </ul>
              </>
            )}
            <div className="donate">
              {qrImage && <img className="donate__qr" src={img(qrImage)} alt={t.qrAlt} width="160" height="160" />}
              <div className="donate__body">
                <p className="donate__jar"><strong>{jarName}</strong><br />
                  <a href={monobankUrl} target="_blank" rel="noopener" data-umami-event="donate-link">{monobankUrl.replace('https://', '')}</a></p>
                <p className="donate__hint">{t.donateHint}</p>
                <a className="btn donate__btn" href={monobankUrl} target="_blank" rel="noopener" data-umami-event="donate-button">{t.donateBtn}</a>
              </div>
            </div>
            {paypal && <PayPal {...paypal} />}
          </div>
          <div className="collage">
            {collage.map((c, i) => (
              <img key={c.image} className={`collage__item collage__item--${i + 1}`} src={img(c.image)} alt={c.alt} loading="lazy" />
            ))}
          </div>
        </div>
        <div className="support__stats">
          {site.stats.map((s) => (
            <div key={s.value}>
              <div className="support__num">{s.value}</div>
              <div className="stat__label">{s.label}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function Help() {
  const { t, site } = useLang()
  return (
    <section className="section section--dark" id="help">
      <div className="container">
        <h2>{t.helpTitle}</h2>
        <div className="cards">
          {site.help.map((h) => (
            <article key={h.image || h.title} className="card">
              {h.image && <img className="card__img" src={img(h.image)} alt={h.alt || h.title} loading="lazy" />}
              <h3>{h.title}</h3>
              <p>{h.text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function NewsCard({ item }) {
  const { lang, t, fmtDate } = useLang()
  const [open, setOpen] = useState(false)
  // untranslated items fall back to Ukrainian: mark their text language for screen readers
  const textLang = item.lang !== lang ? item.lang : undefined
  return (
    <article className="news-card">
      {item.image && (
        <img src={import.meta.env.BASE_URL + item.image} alt={item.title} lang={textLang} loading="lazy" />
      )}
      <div className="news-card__body">
        <time dateTime={item.date}>{fmtDate(item.date)}</time>
        <h3 lang={textLang}>{item.title}</h3>
        <p className={open ? '' : 'clamp'} lang={textLang}>{item.text}</p>
        <div className="news-card__actions">
          <button type="button" className="link-btn" onClick={() => setOpen(!open)}>
            {open ? t.collapse : t.expand}
          </button>
          <a href={item.source_url} target="_blank" rel="noopener" data-umami-event="news-source" data-umami-event-id={item.id}>
            {item.platform === 'facebook' ? 'Facebook' : 'Instagram'} ↗
          </a>
        </div>
      </div>
    </article>
  )
}

function News() {
  const { lang, t, site } = useLang()
  const [count, setCount] = useState(8)
  const items = news.slice(0, count).map((n) => localizeNews(n, lang))
  return (
    <section className="section" id="news">
      <div className="container">
        <h2>{t.newsTitle}</h2>
        {items.length > 0 && (
          <div className="news-grid">
            {items.map((n) => <NewsCard key={n.id} item={n} />)}
          </div>
        )}
        {count < news.length && (
          <p className="news-more">
            <button type="button" className="btn" data-umami-event="news-more" onClick={() => setCount(count + 8)}>
              {t.showMore} ({news.length - count})
            </button>
          </p>
        )}
        <p>{t.moreBefore}<a href={site.social.instagram} data-umami-event="social-instagram">{t.moreLink}</a>{t.moreAfter}</p>
      </div>
    </section>
  )
}

function Results() {
  const { t } = useLang()
  return (
    <section className="section section--dark" id="results">
      <div className="container">
        <h2>{t.resultsTitle}</h2>
        <p className="results__lead">{t.resultsLead}</p>
        <video
          className="results__video"
          src={`${import.meta.env.BASE_URL}video/results.mp4`}
          poster={img('site/results-poster.webp')}
          controls
          muted
          playsInline
          preload="none"
          onPlay={() => window.umami?.track('results-video-play')}
        />
      </div>
    </section>
  )
}

function Partners() {
  const { t, site } = useLang()
  return (
    <section className="section section--dark" id="partners">
      <div className="container">
        <h2>{t.partnersTitle}</h2>
        <div className="cards">
          {site.partners.map((p) => (
            <a key={p.url} className="card partner" href={p.url} target="_blank" rel="noopener" data-umami-event="partner" data-umami-event-name={p.name}>
              <h3>{p.name}</h3>
              <p>{p.text}</p>
              <span className="partner__link">{p.platform} ↗</span>
            </a>
          ))}
        </div>
      </div>
    </section>
  )
}

function Faq() {
  const { t, site } = useLang()
  return (
    <section className="section" id="faq">
      <div className="container">
        <h2>{t.faqTitle}</h2>
        {site.faq.map((f) => (
          <details key={f.q}>
            <summary>{f.q}</summary>
            <p>{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

function Footer() {
  const { t, site } = useLang()
  const { instagram, facebook, email } = site.social
  return (
    <footer className="footer" id="contact">
      <div className="container footer__inner">
        <span>© {new Date().getFullYear()} DragonLab. {t.rights}</span>
        <span>
          <a href={instagram} data-umami-event="social-instagram">Instagram</a>
          {facebook && <> · <a href={facebook} data-umami-event="social-facebook">Facebook</a></>}
          {email && <> · <a href={`mailto:${email}`} data-umami-event="email">{email}</a></>}
        </span>
      </div>
    </footer>
  )
}

export default function App() {
  const [lang, setLangState] = useState(detectLang)
  const merch = useMerchStore()
  const route = useHashRoute()

  // returning from a merch page to a home anchor (#about…): scroll once the home page is rendered
  useEffect(() => {
    const h = window.location.hash
    if (!route && h.length > 1) document.getElementById(h.slice(1))?.scrollIntoView()
  }, [route])

  useEffect(() => {
    applyDocumentLang(lang)
  }, [lang])

  const value = useMemo(() => {
    const setLang = (next) => {
      saveLang(next)
      syncUrl(next)
      setLangState(next)
    }
    return { ...getStrings(lang), lang, setLang }
  }, [lang])

  return (
    <LangContext.Provider value={value}>
     <MerchContext.Provider value={merch}>
      <Header />
      {route ? <main><MerchPage route={route} /></main> : (
      <main>
        <Hero />
        <About />
        <Goals />
        <MerchHome />
        <Support />
        <Help />
        <News />
        <Results />
        <Partners />
        <Faq />
      </main>
      )}
      <Footer />
     </MerchContext.Provider>
    </LangContext.Provider>
  )
}
