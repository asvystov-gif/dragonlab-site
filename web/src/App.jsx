import { useState } from 'react'
import content from './content/site.json'
import news from './content/news.json'

const NAV = [
  ['#about', 'Про нас'],
  ['#help', 'Майстерня'],
  ['#news', 'Новини'],
  ['#results', 'Результати'],
  ['#faq', 'Питання'],
]

function Header() {
  return (
    <header className="header">
      <div className="container header__inner">
        <a href="#top" className="logo">DragonLab TEAM</a>
        <nav className="nav" aria-label="Головне меню">
          {NAV.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
          <a href="#contact" className="btn btn--outline">Зв'язатися</a>
        </nav>
      </div>
    </header>
  )
}

function Hero() {
  // TODO: autoplay muted FPV video (web/public/video/hero.mp4) with sound toggle, per mockup.
  return (
    <section className="hero" id="top">
      <div className="container">
        <h1>FPV-дрони для захисників України</h1>
        <p>Волонтерська команда DragonLab виготовляє, ретельно тестує і безкоштовно передає дрони на фронт.</p>
        <a href="#support" className="btn">Підтримати</a>
      </div>
    </section>
  )
}

function About() {
  return (
    <section className="section" id="about">
      <div className="container">
        <h2>Про нас</h2>
        <div className="grid-2">
          <div>{/* TODO: team photo */}</div>
          <div>
            <h3>Вітаємо на сторінці DragonLab!</h3>
            <p>Ми — команда волонтерів, яка власноруч створює дрони для наших захисників. Кожен дрон — це крок до перемоги, це шанс знищити техніку окупанта і зберегти життя наших захисників.</p>
            <div className="stats">
              {content.stats.map((s) => (
                <div key={s.label}>
                  <div className="stat__num">{s.value}</div>
                  <div className="stat__label">{s.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="banner">Наші дрони рятують життя на фронті</div>
      </div>
    </section>
  )
}

function Goals() {
  return (
    <section className="section section--accent">
      <div className="container grid-2">
        <h2>Наша мета проста і водночас важлива:</h2>
        <ul className="goals">{content.goals.map((g) => <li key={g}>{g}</li>)}</ul>
      </div>
    </section>
  )
}

function Support() {
  const { monobankUrl, qrImage } = content.donate
  return (
    <section className="section" id="support">
      <div className="container grid-2">
        <div>
          <h2>Підтримати</h2>
          <p><strong>Допомогти просто!</strong> Ваша підтримка = більше дронів для армії. Кожен донат має значення.</p>
          {qrImage && <img src={qrImage} alt="QR-код банки monobank" width="200" height="200" />}
          {monobankUrl && <a className="btn" href={monobankUrl} target="_blank" rel="noopener">Задонатити через monobank</a>}
          {!qrImage && !monobankUrl && <p><em>[Реквізити банки буде додано]</em></p>}
        </div>
        <div>{/* TODO: photos — drone, plane */}</div>
      </div>
    </section>
  )
}

function Help() {
  return (
    <section className="section section--dark" id="help">
      <div className="container">
        <h2>Що ми робимо</h2>
        <div className="cards">
          {content.help.map((h) => (
            <article key={h.title} className="card">
              <h3>{h.title}</h3>
              <p>{h.text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

const fmtDate = (d) =>
  new Date(d).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' })

function NewsCard({ item }) {
  const [open, setOpen] = useState(false)
  return (
    <article className="news-card">
      {item.image && (
        <img src={import.meta.env.BASE_URL + item.image} alt={item.title} loading="lazy" />
      )}
      <div className="news-card__body">
        <time dateTime={item.date}>{fmtDate(item.date)}</time>
        <h3>{item.title}</h3>
        <p className={open ? '' : 'clamp'}>{item.text}</p>
        <div className="news-card__actions">
          <button type="button" className="link-btn" onClick={() => setOpen(!open)}>
            {open ? 'Згорнути' : 'Розгорнути'}
          </button>
          <a href={item.source_url} target="_blank" rel="noopener">
            {item.platform === 'facebook' ? 'Facebook' : 'Instagram'} ↗
          </a>
        </div>
      </div>
    </article>
  )
}

function News() {
  const items = news.slice(0, 9)
  return (
    <section className="section" id="news">
      <div className="container">
        <h2>Новини</h2>
        {items.length > 0 && (
          <div className="news-grid">
            {items.map((n) => <NewsCard key={n.id} item={n} />)}
          </div>
        )}
        <p>Більше — в нашому <a href={content.social.instagram}>Instagram</a>.</p>
      </div>
    </section>
  )
}

function Results() {
  // TODO: carousel of strike footage frames (only already-public, safety-checked material).
  return (
    <section className="section section--dark" id="results">
      <div className="container"><h2>Результати</h2></div>
    </section>
  )
}

function Faq() {
  return (
    <section className="section" id="faq">
      <div className="container">
        <h2>Часті питання</h2>
        {content.faq.map((f) => (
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
  const { instagram, facebook, email } = content.social
  return (
    <footer className="footer" id="contact">
      <div className="container footer__inner">
        <span>© {new Date().getFullYear()} DragonLab. Усі права захищено.</span>
        <span>
          <a href={instagram}>Instagram</a>
          {facebook && <> · <a href={facebook}>Facebook</a></>}
          {email && <> · <a href={`mailto:${email}`}>{email}</a></>}
        </span>
      </div>
    </footer>
  )
}

export default function App() {
  return (
    <>
      <Header />
      <main>
        <Hero />
        <About />
        <Goals />
        <Support />
        <Help />
        <News />
        <Results />
        <Faq />
      </main>
      <Footer />
    </>
  )
}
