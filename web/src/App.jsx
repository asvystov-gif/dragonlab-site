import { useState } from 'react'
import content from './content/site.json'
import news from './content/news.json'

const img = (path) => `${import.meta.env.BASE_URL}img/${path}`

const NAV = [
  ['#about', 'Про нас'],
  ['#help', 'Майстерня'],
  ['#news', 'Новини'],
  ['#results', 'Результати'],
  ['#partners', 'Партнери'],
  ['#faq', 'Питання'],
]

function Header() {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <header className={`header${open ? ' header--open' : ''}`}>
      <div className="container header__inner">
        <a href="#top" className="logo" onClick={close}>
          <img className="logo__img" src={img('site/logo-white.png')} alt="" width="30" height="34" />
          <span>DragonLab <span className="logo__team">TEAM</span></span>
        </a>
        <button
          type="button"
          className="nav-toggle"
          aria-expanded={open}
          aria-controls="main-nav"
          aria-label={open ? 'Закрити меню' : 'Відкрити меню'}
          onClick={() => setOpen(!open)}
        >
          <span className="nav-toggle__bar" />
          <span className="nav-toggle__bar" />
          <span className="nav-toggle__bar" />
        </button>
        <nav className="nav" id="main-nav" aria-label="Головне меню">
          {NAV.map(([href, label]) => <a key={href} href={href} onClick={close}>{label}</a>)}
          <a href="#contact" className="btn btn--outline" onClick={close} data-umami-event="contact-header">Зв'язатися</a>
        </nav>
      </div>
    </header>
  )
}

function Hero() {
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
        <h1>FPV-дрони для захисників України</h1>
        <p>З перших днів повномасштабного вторгнення волонтерська команда DragonLab допомагає ЗСУ: виготовляє, ретельно тестує і безкоштовно передає дрони на фронт.</p>
        <a href="#support" className="btn" data-umami-event="support-hero">Підтримати</a>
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
          <img className="photo" src={img('site/team.webp')} alt="Команда DragonLab у майстерні з прапором батальйону" loading="lazy" />
          <div>
            <h3>Вітаємо на сторінці DragonLab!</h3>
            <p>Ми — волонтерська команда з Львівщини з власною майстернею. Допомагаємо ЗСУ з перших днів повномасштабного вторгнення: спершу закривали запити військових, згодом друкували деталі на 3D-принтерах, а з липня 2023 року виготовляємо FPV-дрони. Сьогодні робимо FPV-дрони (зокрема на оптоволокні), FPV-літаки, бомбери, системи скиду та «Нитку». Виготовляємо і передаємо все згідно із запитами військових, без жодної комерційної вигоди. Кожен виріб облітуємо і тестуємо, перш ніж передати військовим.</p>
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
  const { monobankUrl, qrImage, jarName, uses = [], collage = [] } = content.donate
  return (
    <section className="section support" id="support">
      <div className="container">
        <div className="support__grid">
          <div className="support__main">
            <h2>Підтримати</h2>
            <p className="support__lead"><strong>Допомогти просто!</strong> Ваша підтримка = більше дронів для армії. Кожен донат має значення.</p>
            <p>Ми виготовляємо і передаємо дрони згідно із запитами та потребами військових, без будь-якої комерційної вигоди.</p>
            {uses.length > 0 && (
              <>
                <h3 className="support__subtitle">На що йдуть кошти</h3>
                <ul className="support__uses">
                  {uses.map((u) => (
                    <li key={u.title}><strong>{u.title}</strong><span>{u.text}</span></li>
                  ))}
                </ul>
              </>
            )}
            <div className="donate">
              {qrImage && <img className="donate__qr" src={img(qrImage)} alt="QR-код банки DragonLab на monobank" width="160" height="160" />}
              <div className="donate__body">
                <p className="donate__jar"><strong>{jarName}</strong><br />
                  <a href={monobankUrl} target="_blank" rel="noopener" data-umami-event="donate-link">{monobankUrl.replace('https://', '')}</a></p>
                <p className="donate__hint">Відскануйте QR-код камерою телефона або натисніть кнопку — можна задонатити з будь-якої картки, не лише monobank.</p>
                <a className="btn donate__btn" href={monobankUrl} target="_blank" rel="noopener" data-umami-event="donate-button">Задонатити</a>
              </div>
            </div>
          </div>
          <div className="collage">
            {collage.map((c, i) => (
              <img key={c.image} className={`collage__item collage__item--${i + 1}`} src={img(c.image)} alt={c.alt} loading="lazy" />
            ))}
          </div>
        </div>
        <div className="support__stats">
          {content.stats.map((s) => (
            <div key={s.label}>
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
  return (
    <section className="section section--dark" id="help">
      <div className="container">
        <h2>Що ми робимо</h2>
        <div className="cards">
          {content.help.map((h) => (
            <article key={h.title} className="card">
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
          <a href={item.source_url} target="_blank" rel="noopener" data-umami-event="news-source" data-umami-event-id={item.id}>
            {item.platform === 'facebook' ? 'Facebook' : 'Instagram'} ↗
          </a>
        </div>
      </div>
    </article>
  )
}

function News() {
  const [count, setCount] = useState(8)
  const items = news.slice(0, count)
  return (
    <section className="section" id="news">
      <div className="container">
        <h2>Новини</h2>
        {items.length > 0 && (
          <div className="news-grid">
            {items.map((n) => <NewsCard key={n.id} item={n} />)}
          </div>
        )}
        {count < news.length && (
          <p><button type="button" className="btn btn--outline" onClick={() => setCount(count + 8)}>Показати ще</button></p>
        )}
        <p>Більше — в нашому <a href={content.social.instagram} data-umami-event="social-instagram">Instagram</a>.</p>
      </div>
    </section>
  )
}

function Results() {
  return (
    <section className="section section--dark" id="results">
      <div className="container">
        <h2>Результати</h2>
        <p className="results__lead">Дрони DragonLab у роботі: ураження техніки, укриттів і станцій РЕБ ворога. Відео надали пілоти 77-ї бригади.</p>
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
  return (
    <section className="section section--dark" id="partners">
      <div className="container">
        <h2>Партнери</h2>
        <div className="cards">
          {content.partners.map((p) => (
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
          <a href={instagram} data-umami-event="social-instagram">Instagram</a>
          {facebook && <> · <a href={facebook} data-umami-event="social-facebook">Facebook</a></>}
          {email && <> · <a href={`mailto:${email}`} data-umami-event="email">{email}</a></>}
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
        <Partners />
        <Faq />
      </main>
      <Footer />
    </>
  )
}
