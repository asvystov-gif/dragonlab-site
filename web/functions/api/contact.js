// POST /api/contact — message from the site's «Зв'язатися» form, e-mailed to the addresses set in admin → settings.
import { clean, error, escapeHtml, getSetting, json, sendMail, sha256 } from '../../server/lib.js'

const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/
const PER_HOUR = 5

async function limited(env, request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
  const key = (await sha256(`contact:${ip}`)).slice(0, 32)
  const hour = new Date().toISOString().slice(0, 13)
  const row = await env.DB.prepare(
    'INSERT INTO rate_limits (key, hour, count) VALUES (?, ?, 1) ON CONFLICT(key, hour) DO UPDATE SET count = count + 1 RETURNING count',
  ).bind(key, hour).first()
  return row && row.count > PER_HOUR
}

export async function onRequestPost({ request, env }) {
  let body
  try { body = await request.json() } catch { return error(400, 'bad_json') }
  if (body.website) return json({ ok: true }) // honeypot: bots fill hidden fields
  const name = clean(body.name, 120)
  const email = clean(body.email, 160)
  const message = String(body.message || '').trim().slice(0, 4000)
  const errors = {}
  if (!name) errors.name = 'required'
  if (!EMAIL_RE.test(email)) errors.email = 'invalid'
  if (message.length < 5) errors.message = 'required'
  if (Object.keys(errors).length) return json({ error: 'validation', fields: errors }, 400)
  if (await limited(env, request)) return error(429, 'rate_limited')

  const to = await getSetting(env, 'contact_emails', null) || await getSetting(env, 'notify_emails', ['dragonlabteam@gmail.com'])
  const lang = clean(body.lang, 5) || 'uk'
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0e1a1b">
<p><b>Нове повідомлення з сайту DragonLab</b> (мова сайту: ${escapeHtml(lang.toUpperCase())})</p>
<p><b>Ім'я:</b> ${escapeHtml(name)}<br><b>E-mail:</b> ${escapeHtml(email)}</p>
<p style="white-space:pre-wrap;border-left:3px solid #1f5650;padding-left:10px">${escapeHtml(message)}</p>
<p style="color:#666">Відповідайте прямо на цей лист — відповідь піде відправникові.</p></div>`
  const status = await sendMail(env, { to, subject: `DragonLab: повідомлення від ${name}`, html, replyTo: email })
  if (status !== 'sent' && status !== 'skipped') return error(502, 'mail_failed')
  return json({ ok: true })
}
