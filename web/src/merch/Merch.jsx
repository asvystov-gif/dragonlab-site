import { useEffect, useMemo, useRef, useState } from 'react'
import './merch.css'
import { useLang } from '../i18n.js'
import { fmt, imgUrl, money, readOrder, saveOrder, tr, trLang, useMerch, visibleFor } from './store.jsx'

const PAGE = 12
const asset = (path) => `${import.meta.env.BASE_URL}img/${path}`

const CartIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M6 7h12l-1.2 12H7.2z" />
    <path d="M9 7a3 3 0 0 1 6 0" />
  </svg>
)
const DroneIcon = () => (
  <svg width="30" height="30" viewBox="0 0 32 32" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true">
    <circle cx="7" cy="7" r="4" /><circle cx="25" cy="7" r="4" /><circle cx="7" cy="25" r="4" /><circle cx="25" cy="25" r="4" />
    <path d="M10 10l12 12M22 10L10 22" /><rect x="13" y="13" width="6" height="6" fill="#fff" />
  </svg>
)
const Placeholder = () => (
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <rect x="18" y="18" width="64" height="64" rx="4" fill="#fff" stroke="#1f5650" strokeWidth="3" />
    <text x="50" y="58" textAnchor="middle" fontWeight="800" fontSize="16" fill="#1f5650">DL</text>
  </svg>
)

function ItemImage({ item, alt }) {
  return item.image ? <img src={imgUrl(item.image)} alt={alt} loading="lazy" /> : <Placeholder />
}

export function CartButton({ onClick }) {
  const { available, count } = useMerch()
  const { t } = useLang()
  if (!available) return null
  return (
    <a href="#/cart" className="cartbtn" onClick={onClick} aria-label={`${t.merch.cart}: ${count}`}>
      <CartIcon /> <span className="cartbtn__label">{t.merch.cart}</span> <b>{count}</b>
    </a>
  )
}

function Explain({ short = false }) {
  const { t } = useLang()
  const m = t.merch
  return (
    <div className="explain">
      <div className="explain__icon"><DroneIcon /></div>
      <div className="explain__text">
        <strong>{m.explainTitle}</strong>
        {!short && <span>{m.explainText}</span>}
      </div>
      <div className="explain__bar">
        <div className="split"><i className="split__c" /><i className="split__d" /></div>
        <div className="legend"><span className="legend__c">{m.legendCost}</span><span className="legend__d">{m.legendDrones}</span></div>
      </div>
    </div>
  )
}

function ProductCard({ item, showLang = false }) {
  const { lang, t } = useLang()
  const { add, inCart, collById } = useMerch()
  const m = t.merch
  const [variant, setVariant] = useState('')
  const [needVariant, setNeedVariant] = useState(false)
  const title = tr(item.title, lang)
  const textLang = trLang(item.title, lang) !== lang ? 'uk' : undefined
  const desc = tr(item.description, lang)
  const coll = collById.get(item.collection)
  const has = item.variants.length ? variant && inCart(item.id, variant) : inCart(item.id)
  const onAdd = () => {
    if (item.variants.length && !variant) return setNeedVariant(true)
    add(item.id, variant)
    window.umami?.track('merch-add', { id: item.id })
  }
  return (
    <article className="pcard">
      <div className="pcard__img">
        <ItemImage item={item} alt={title} />
        {showLang && <span className="pcard__lang">{item.lang === 'any' ? m.anyLang : item.lang.toUpperCase()}</span>}
      </div>
      <div className="pcard__body">
        {coll && <span className="pcard__coll">{tr(coll.name, lang)}</span>}
        <h3 lang={textLang}>{title}</h3>
        {desc && <p className="pcard__desc" lang={textLang}>{desc}</p>}
        {item.variants.length > 0 && (
          <label className={`pcard__variant${needVariant ? ' is-err' : ''}`}>
            <span className="visually-hidden">{m.variant}</span>
            <select className="input input--sm" value={variant} onChange={(e) => { setVariant(e.target.value); setNeedVariant(false) }}>
              <option value="">{m.chooseVariant}</option>
              {item.variants.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
        )}
        <div className="pcard__foot">
          <div className="price">{money(item.price)}<small>{fmt(m.dronesPart, { n: money(item.drones) })}</small></div>
          <button type="button" className={`btn btn--sm${has ? ' btn--added' : ''}`} onClick={onAdd}>
            {has ? m.inCart : m.addToCart}
          </button>
        </div>
      </div>
    </article>
  )
}

// Home page block: top-5 for the current language (falls back to the first visible items).
export function MerchHome() {
  const { lang, t } = useLang()
  const { available, catalog, byId } = useMerch()
  const items = useMemo(() => {
    if (!catalog) return []
    const visible = catalog.items.filter((i) => visibleFor(i, lang))
    const top = (catalog.top[lang] || []).map((id) => byId.get(id)).filter((i) => i && visibleFor(i, lang))
    return (top.length ? top : visible).slice(0, 5)
  }, [catalog, byId, lang])
  if (!available || !items.length) return null
  const m = t.merch
  return (
    <section className="section section--soft merch-home" id="merch">
      <div className="container">
        <div className="merch-home__head">
          <div>
            <div className="eyebrow">{m.eyebrow}</div>
            <h2>{m.homeTitle}</h2>
            <p className="muted">{m.homeText}</p>
          </div>
          <a className="btn btn--outline btn--accent-text" href="#/merch" data-umami-event="merch-all">{m.allCollections}</a>
        </div>
        <Explain />
        <div className="pgrid pgrid--5">{items.map((i) => <ProductCard key={i.id} item={i} />)}</div>
      </div>
    </section>
  )
}

function Steps({ step }) {
  const { t } = useLang()
  return (
    <ol className="steps">
      {t.merch.steps.map((s, i) => (
        <li key={s} className={i === step ? 'is-on' : ''} aria-current={i === step ? 'step' : undefined}>
          <b>{i < step ? '✓' : i + 1}</b>{s}
        </li>
      ))}
    </ol>
  )
}

function Catalog() {
  const { lang, t } = useLang()
  const { catalog, count, total } = useMerch()
  const m = t.merch
  const [coll, setColl] = useState(0)
  const [limit, setLimit] = useState(PAGE)
  const visible = catalog.items.filter((i) => visibleFor(i, lang))
  const counts = new Map()
  for (const i of visible) counts.set(i.collection, (counts.get(i.collection) || 0) + 1)
  const shown = coll ? visible.filter((i) => i.collection === coll) : visible
  const pick = (id) => { setColl(id); setLimit(PAGE) }
  return (
    <section className="section merch-page">
      <div className="container">
        <nav className="crumbs" aria-label="breadcrumbs"><a href="#top">{m.home}</a> / {m.catalogTitle}</nav>
        <h1 className="merch-page__title">{m.catalogTitle}</h1>
        <Explain />
        <div className="chips" role="group">
          <button type="button" className={`chip${!coll ? ' is-on' : ''}`} aria-pressed={!coll} onClick={() => pick(0)}>
            {m.all} <em>{visible.length}</em>
          </button>
          {catalog.collections.filter((c) => counts.get(c.id)).map((c) => (
            <button key={c.id} type="button" className={`chip${coll === c.id ? ' is-on' : ''}`} aria-pressed={coll === c.id} onClick={() => pick(c.id)}>
              {tr(c.name, lang)} <em>{counts.get(c.id)}</em>
            </button>
          ))}
        </div>
        {shown.length ? (
          <div className="pgrid pgrid--4">{shown.slice(0, limit).map((i) => <ProductCard key={i.id} item={i} showLang />)}</div>
        ) : (
          <p className="muted">{m.empty}</p>
        )}
        {shown.length > limit && (
          <p className="center"><button type="button" className="btn btn--outline btn--accent-text" onClick={() => setLimit(limit + PAGE)}>{m.showMore}</button></p>
        )}
      </div>
      {count > 0 && (
        <a href="#/cart" className="mbar">
          <span>{count} · {money(total)}</span><b>{m.barCart}</b>
        </a>
      )}
    </section>
  )
}

function Summary({ children, abroad }) {
  const { t } = useLang()
  const { count, total, drones } = useMerch()
  const m = t.merch
  return (
    <aside className="box summary">
      <h3>{m.summary}</h3>
      <div className="sumrow"><span>{fmt(m.itemsLine, { n: count })}</span><span>{money(total)}</span></div>
      <div className="sumrow"><span>{m.delivery}</span><span className="muted">{abroad ? m.abroadNote : m.deliveryPaid}</span></div>
      <div className="sumrow sumrow--drones"><span>{m.dronesLine}</span><span>{money(drones)}</span></div>
      <div className="sumrow sumrow--total"><span>{m.total}</span><span>{money(total)}</span></div>
      {children}
    </aside>
  )
}

function Cart() {
  const { lang, t } = useLang()
  const { lines, setQty, remove, collById } = useMerch()
  const m = t.merch
  if (!lines.length) {
    return (
      <section className="section merch-page">
        <div className="container cart-empty">
          <CartIcon />
          <h1>{m.cartEmpty}</h1>
          <a className="btn" href="#/merch">{m.toCollections}</a>
        </div>
      </section>
    )
  }
  return (
    <section className="section merch-page">
      <div className="container">
        <Steps step={0} />
        <div className="merch-grid">
          <div>
            <h1 className="merch-page__h">{m.cartTitle}</h1>
            {lines.map(({ item, qty, variant }) => {
              const coll = collById.get(item.collection)
              const title = tr(item.title, lang)
              return (
                <div className="crow" key={`${item.id}-${variant}`}>
                  <div className="pcard__img crow__img"><ItemImage item={item} alt="" /></div>
                  <div className="crow__info">
                    {coll && <div className="pcard__coll">{tr(coll.name, lang)}</div>}
                    <strong>{title}</strong>
                    {variant && <div className="small muted">{m.variant}: {variant}</div>}
                  </div>
                  <div className="qty">
                    <button type="button" aria-label={m.decrease} onClick={() => setQty(item.id, variant, qty - 1)}>−</button>
                    <span aria-live="polite">{qty}</span>
                    <button type="button" aria-label={m.increase} onClick={() => setQty(item.id, variant, qty + 1)} disabled={qty >= 20}>+</button>
                  </div>
                  <div className="crow__sum">
                    <div className="price">{money(item.price * qty)}</div>
                    <div className="small muted">{money(item.price)} × {qty}</div>
                  </div>
                  <button type="button" className="crow__del" aria-label={`${m.remove}: ${title}`} onClick={() => remove(item.id, variant)}>×</button>
                </div>
              )
            })}
            <div className="more-hint small"><span aria-hidden="true">♥</span><span>{m.moreHint}</span></div>
            <a href="#/merch" className="small link-accent">{m.continue}</a>
          </div>
          <Summary>
            <p className="small muted">{m.payNote}</p>
            <a className="btn btn--block" href="#/checkout">{m.checkoutBtn}</a>
          </Summary>
        </div>
      </div>
    </section>
  )
}

function Field({ id, label, error, hint, required, children, wide }) {
  return (
    <div className={`field${error ? ' is-err' : ''}${wide ? ' field--wide' : ''}`}>
      <label htmlFor={id}>{label}{required && ' *'}</label>
      {children}
      {(error || hint) && <div className="hint" id={`${id}-hint`}>{error || hint}</div>}
    </div>
  )
}

const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/
const PHONE_RE = /^\+?[\d\s()-]{7,20}$/

function Checkout({ onPrivacy }) {
  const { lang, t } = useLang()
  const { lines, clear } = useMerch()
  const m = t.merch
  const [f, setF] = useState({ name: '', phone: '', email: '', city: '', branch: '', country: '', postcode: '', address: '', comment: '' })
  const [type, setType] = useState('ua')
  const [consent, setConsent] = useState(false)
  const [sendCopy, setSendCopy] = useState(true)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState('')
  const placed = useRef(false)
  useEffect(() => {
    // after a successful order the cart is cleared — don't bounce to the empty cart
    if (!lines.length && !placed.current) window.location.hash = '#/cart'
  }, [lines.length])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const validate = () => {
    const e = {}
    const req = ['name', 'phone', 'email', ...(type === 'ua' ? ['city', 'branch'] : ['country', 'city', 'postcode', 'address'])]
    for (const k of req) if (!f[k].trim()) e[k] = m.required
    if (f.email.trim() && !EMAIL_RE.test(f.email.trim())) e.email = m.badEmail
    if (f.phone.trim() && !PHONE_RE.test(f.phone.trim())) e.phone = m.badPhone
    if (!consent) e.consent = m.needConsent
    return e
  }

  const submit = async (ev) => {
    ev.preventDefault()
    const e = validate()
    setErrors(e)
    setFail('')
    if (Object.keys(e).length) {
      document.getElementById(`co-${Object.keys(e)[0]}`)?.focus()
      return
    }
    setBusy(true)
    const delivery = type === 'ua' ? { type, city: f.city, branch: f.branch } : { type, country: f.country, city: f.city, postcode: f.postcode, address: f.address }
    try {
      const res = await fetch('/api/order', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          lang, name: f.name, phone: f.phone, email: f.email, comment: f.comment, delivery, consent, sendCopy,
          items: lines.map((l) => ({ id: l.id, variant: l.variant, qty: l.qty })),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 429) setFail(m.errTooMany)
        else if (data.error === 'item_unavailable') setFail(m.errUnavailable)
        else if (data.fields) {
          setErrors(Object.fromEntries(data.fields.map((k) => [k, k === 'email' ? m.badEmail : k === 'phone' ? m.badPhone : m.required])))
          setFail(m.errGeneric)
        } else setFail(m.errGeneric)
        return
      }
      saveOrder({ code: data.code, total: data.total, name: f.name.trim().split(/\s+/)[0], email: data.emailCopy ? f.email.trim() : '' })
      window.umami?.track('merch-order', { total: data.total })
      placed.current = true
      window.location.hash = '#/order'
      clear()
    } catch {
      setFail(m.errGeneric)
    } finally {
      setBusy(false)
    }
  }

  const input = (k, props = {}) => (
    <input id={`co-${k}`} className="input" value={f[k]} onChange={set(k)} aria-invalid={!!errors[k]} aria-describedby={errors[k] ? `co-${k}-hint` : undefined} {...props} />
  )

  return (
    <section className="section merch-page">
      <div className="container">
        <Steps step={1} />
        <div className="merch-grid">
          <form className="box checkout" onSubmit={submit} noValidate>
            <h1 className="merch-page__h">{m.checkoutTitle}</h1>
            <h3>{m.contacts}</h3>
            <div className="fgrid">
              <Field id="co-name" label={m.name} error={errors.name} required wide>{input('name', { autoComplete: 'name', maxLength: 120 })}</Field>
              <Field id="co-phone" label={m.phone} error={errors.phone} hint={m.phoneHint} required>{input('phone', { type: 'tel', autoComplete: 'tel', maxLength: 30 })}</Field>
              <Field id="co-email" label={m.email} error={errors.email} hint={m.emailHint} required>{input('email', { type: 'email', autoComplete: 'email', maxLength: 160 })}</Field>
            </div>
            <h3>{m.deliveryTitle}</h3>
            <div className="seg" role="radiogroup" aria-label={m.deliveryTitle}>
              <button type="button" role="radio" aria-checked={type === 'ua'} className={type === 'ua' ? 'is-on' : ''} onClick={() => setType('ua')}>{m.tabUa}</button>
              <button type="button" role="radio" aria-checked={type === 'abroad'} className={type === 'abroad' ? 'is-on' : ''} onClick={() => setType('abroad')}>{m.tabAbroad}</button>
            </div>
            {type === 'ua' ? (
              <div className="fgrid">
                <Field id="co-city" label={m.city} error={errors.city} required>{input('city', { autoComplete: 'address-level2', maxLength: 80 })}</Field>
                <Field id="co-branch" label={m.branch} error={errors.branch} required>{input('branch', { maxLength: 160 })}</Field>
                <p className="hint field--wide">{m.uaNote}</p>
              </div>
            ) : (
              <div className="fgrid fgrid--3">
                <Field id="co-country" label={m.country} error={errors.country} required>{input('country', { autoComplete: 'country-name', maxLength: 80 })}</Field>
                <Field id="co-city" label={m.city} error={errors.city} required>{input('city', { autoComplete: 'address-level2', maxLength: 80 })}</Field>
                <Field id="co-postcode" label={m.postcode} error={errors.postcode} required>{input('postcode', { autoComplete: 'postal-code', maxLength: 20 })}</Field>
                <Field id="co-address" label={m.address} error={errors.address} required wide>{input('address', { autoComplete: 'street-address', maxLength: 200 })}</Field>
                <p className="hint field--wide">{m.abroadNote}</p>
              </div>
            )}
            <Field id="co-comment" label={m.comment}>
              <textarea id="co-comment" className="input" rows="2" value={f.comment} onChange={set('comment')} maxLength={1000} />
            </Field>
            <div className={`check${errors.consent ? ' is-err' : ''}`}>
              <label>
                <input id="co-consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>{m.consent} (<button type="button" className="link-btn link-accent" onClick={onPrivacy}>{m.privacyLink}</button>) *</span>
              </label>
              {errors.consent && <div className="hint">{errors.consent}</div>}
            </div>
            <div className="check">
              <label>
                <input type="checkbox" checked={sendCopy} onChange={(e) => setSendCopy(e.target.checked)} />
                <span>{m.sendCopy}</span>
              </label>
            </div>
            {fail && <p className="form-error" role="alert">{fail}</p>}
            <div className="checkout__foot">
              <a href="#/cart" className="small link-accent">{m.back}</a>
              <button type="submit" className="btn" disabled={busy}>{busy ? m.sending : m.submit}</button>
            </div>
          </form>
          <Summary abroad={type === 'abroad'}>
            <p className="small muted">{type === 'ua' ? m.uaNote : m.abroadNote}</p>
          </Summary>
        </div>
      </div>
    </section>
  )
}

function Done() {
  const { t, site } = useLang()
  const m = t.merch
  const order = readOrder()
  const [copied, setCopied] = useState(false)
  if (!order) {
    return (
      <section className="section merch-page"><div className="container cart-empty"><h1>{m.noOrder}</h1><a className="btn" href="#/merch">{m.toCollections}</a></div></section>
    )
  }
  const { monobankUrl, qrImage, jarName } = site.donate
  const copy = () => {
    const ok = () => { setCopied(true); setTimeout(() => setCopied(false), 2500) }
    navigator.clipboard?.writeText(order.code).then(ok, ok)
  }
  return (
    <section className="section section--soft merch-page">
      <div className="container merch-done">
        <Steps step={2} />
        <div className="box merch-done__box">
          <div className="eyebrow">{m.doneEyebrow}</div>
          <h1 className="merch-page__h">{fmt(m.doneTitle, { name: order.name })}</h1>
          <p className="muted">{m.yourCode}</p>
          <div className="code-row">
            <span className="order-code" aria-label={order.code}>{order.code.slice(0, 3)}&nbsp;{order.code.slice(3)}</span>
            <button type="button" className="btn btn--outline btn--sm btn--accent-text" onClick={copy} aria-live="polite">{copied ? m.copied : m.copy}</button>
          </div>
          {order.email && <p className="small muted">{fmt(m.emailSent, { email: order.email })}</p>}
        </div>
        <div className="donate merch-done__pay">
          {qrImage && <img className="donate__qr" src={asset(qrImage)} alt={t.qrAlt} width="160" height="160" />}
          <ol className="merch-done__steps">
            <li>{fmt(m.step1, { sum: <b className="merch-done__sum">{money(order.total)}</b> })}</li>
            <li>{fmt(m.step2, { code: <b className="order-code--inline">{order.code}</b> })}</li>
            <li>{m.step3}</li>
            <li className="merch-done__cta">
              <a className="btn donate__btn" href={monobankUrl} target="_blank" rel="noopener" data-umami-event="merch-jar">{m.openJar}</a>
              <span className="small">{jarName} · {monobankUrl.replace('https://', '')}</span>
            </li>
          </ol>
        </div>
        <p className="small muted center">{m.doneNote}</p>
      </div>
    </section>
  )
}

export function PrivacyDialog({ open, onClose }) {
  const { t } = useLang()
  const m = t.merch
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="privacy-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal__box">
        <h2 id="privacy-title">{m.privacyTitle}</h2>
        {m.privacyText.map((p) => <p key={p}>{p}</p>)}
        <button type="button" className="btn" onClick={onClose} autoFocus>{m.close}</button>
      </div>
    </div>
  )
}

function Privacy() {
  const { t } = useLang()
  const m = t.merch
  return (
    <section className="section merch-page">
      <div className="container merch-privacy">
        <h1 className="merch-page__h">{m.privacyTitle}</h1>
        {m.privacyText.map((p) => <p key={p}>{p}</p>)}
        <a href="#/merch" className="link-accent">{m.toCollections}</a>
      </div>
    </section>
  )
}

export function MerchPage({ route }) {
  const { available, loading } = useMerch()
  const [privacy, setPrivacy] = useState(false)
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route])
  if (route === '/privacy') return <Privacy />
  if (loading) return <section className="section merch-page"><div className="container" aria-busy="true" /></section>
  if (!available) {
    // no merch API on this host
    return <section className="section merch-page"><div className="container cart-empty"><a className="btn" href="#top">DragonLab</a></div></section>
  }
  let page
  if (route === '/cart') page = <Cart />
  else if (route === '/checkout') page = <Checkout onPrivacy={() => setPrivacy(true)} />
  else if (route === '/order') page = <Done />
  else page = <Catalog />
  return (
    <>
      {page}
      <PrivacyDialog open={privacy} onClose={() => setPrivacy(false)} />
    </>
  )
}
