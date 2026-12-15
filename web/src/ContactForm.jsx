import { useEffect, useRef, useState } from 'react'
import { useLang } from './i18n.js'

// «Зв'язатися» dialog: name, e-mail, message → POST /api/contact (sent to addresses set in admin).
export default function ContactForm({ onClose }) {
  const { lang, t, site } = useLang()
  const c = t.contactForm
  const [f, setF] = useState({ name: '', email: '', message: '', website: '' })
  const [state, setState] = useState('idle') // idle | busy | done | error
  const [errs, setErrs] = useState({})
  const first = useRef(null)
  useEffect(() => {
    first.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    const v = {}
    if (!f.name.trim()) v.name = true
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) v.email = true
    if (f.message.trim().length < 5) v.message = true
    setErrs(v)
    if (Object.keys(v).length) return
    setState('busy')
    try {
      const r = await fetch('/api/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...f, lang }) })
      if (!r.ok) throw new Error(String(r.status))
      setState('done')
      window.umami?.track('contact-form-sent')
    } catch {
      setState('error')
    }
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="cf-title" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal__box contact-form">
        <button type="button" className="contact-form__x" aria-label={c.close} onClick={onClose}>×</button>
        <h2 id="cf-title">{c.title}</h2>
        {state === 'done' ? (
          <>
            <p>{c.done}</p>
            <button type="button" className="btn" onClick={onClose}>{c.close}</button>
          </>
        ) : (
          <form onSubmit={submit} noValidate>
            <p className="contact-form__lead">{c.lead}</p>
            <label className="cf-field">{c.name}
              <input ref={first} className={errs.name ? 'is-bad' : ''} value={f.name} onChange={set('name')} maxLength={120} autoComplete="name" />
            </label>
            <label className="cf-field">E-mail
              <input type="email" className={errs.email ? 'is-bad' : ''} value={f.email} onChange={set('email')} maxLength={160} autoComplete="email" />
            </label>
            <label className="cf-field">{c.message}
              <textarea rows="5" className={errs.message ? 'is-bad' : ''} value={f.message} onChange={set('message')} maxLength={4000} />
            </label>
            <input className="cf-hp" tabIndex="-1" autoComplete="off" value={f.website} onChange={set('website')} aria-hidden="true" />
            {Object.keys(errs).length > 0 && <p className="cf-err">{c.fix}</p>}
            {state === 'error' && (
              <p className="cf-err">{c.fail}{site.social.email && <> <a href={`mailto:${site.social.email}`}>{site.social.email}</a></>}</p>
            )}
            <p className="contact-form__note">{c.note}</p>
            <button type="submit" className="btn" disabled={state === 'busy'}>{state === 'busy' ? c.sending : c.send}</button>
          </form>
        )}
      </div>
    </div>
  )
}
