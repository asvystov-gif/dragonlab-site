// Shared helpers for Cloudflare Pages Functions (merch-for-donation backend).
// Bindings: env.DB (D1). Secrets/vars: ADMIN_EMAILS, RESEND_API_KEY, MAIL_FROM,
// optional ACCESS_TEAM_DOMAIN + ACCESS_AUD (full Cloudflare Access JWT verification).

export const LANGS = ['uk', 'en', 'pl', 'de', 'ga']
export const STATUSES = ['new', 'paid', 'sent', 'cancelled']

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  })

export const error = (status, message) => json({ error: message }, status)

export const parseJson = (s, fallback) => {
  try {
    const v = JSON.parse(s)
    return v ?? fallback
  } catch {
    return fallback
  }
}

export const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// Trim, drop control characters, limit length.
export const clean = (v, max = 200) =>
  String(v ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max)

export const tr = (obj, lang) => (obj && (obj[lang] || obj.uk)) || ''

// Per-language text object: keep only known languages, non-empty strings.
export function i18nField(v, max = 300) {
  const out = {}
  if (typeof v === 'string') v = { uk: v }
  if (!v || typeof v !== 'object') return out
  for (const l of LANGS) {
    const s = clean(v[l], max)
    if (s) out[l] = s
  }
  return out
}

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---------- admin auth (Cloudflare Access) ----------

const b64urlToBytes = (s) => {
  s = s.replace(/-/g, '+').replace(/_/g, '/')
  while (s.length % 4) s += '='
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
}
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)))

async function verifyAccessJwt(token, env) {
  const [h, p, sig] = token.split('.')
  if (!h || !p || !sig) return null
  const header = b64urlJson(h)
  const payload = b64urlJson(p)
  const team = String(env.ACCESS_TEAM_DOMAIN).replace(/^https?:\/\//, '').replace(/\/$/, '')
  const certs = await fetch(`https://${team}/cdn-cgi/access/certs`, { cf: { cacheTtl: 3600 } }).then((r) => r.json())
  const jwk = (certs.keys || []).find((k) => k.kid === header.kid)
  if (!jwk) return null
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(sig), new TextEncoder().encode(`${h}.${p}`))
  if (!ok) return null
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
  if (!aud.includes(env.ACCESS_AUD)) return null
  if (payload.exp && payload.exp * 1000 < Date.now()) return null
  return payload.email || null
}

// Returns the admin e-mail or null. Requires Cloudflare Access in front of /admin and /api/admin/*.
// ADMIN_EMAILS (comma-separated) must be set; if it is unset, everyone is denied.
export async function adminEmail(request, env) {
  const allow = String(env.ADMIN_EMAILS || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  if (!allow.length) return null
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion')
  let email = null
  if (env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
    if (!jwt) return null
    try {
      email = await verifyAccessJwt(jwt, env)
    } catch {
      return null
    }
  } else {
    // Without team domain/AUD we trust the headers Cloudflare Access adds (both must be present).
    if (!jwt) return null
    email = request.headers.get('Cf-Access-Authenticated-User-Email')
    if (!email) {
      try {
        email = b64urlJson(jwt.split('.')[1]).email
      } catch {
        email = null
      }
    }
  }
  email = String(email || '').toLowerCase()
  return allow.includes(email) ? email : null
}

// ---------- settings ----------

export async function getSetting(env, key, fallback) {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first()
  return row ? parseJson(row.value, fallback) : fallback
}

export async function setSetting(env, key, value) {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, JSON.stringify(value))
    .run()
}

// ---------- e-mail (Resend) ----------

export async function sendMail(env, { to, subject, html, replyTo }) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) {
    console.log(`mail skipped (RESEND_API_KEY/MAIL_FROM not set): "${subject}" -> ${to.length} recipient(s)`)
    return 'skipped'
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to, subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
  })
  if (!res.ok) {
    console.log(`mail failed: ${res.status} ${await res.text()}`)
    return `failed ${res.status}`
  }
  return 'sent'
}

export const money = (n) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₴`

export function orderHtml(order, { forCustomer = false, jarUrl = '' } = {}) {
  const e = escapeHtml
  const d = order.delivery
  const delivery =
    d.type === 'ua'
      ? `Нова пошта (Україна), оплата доставки при отриманні<br>Місто: ${e(d.city)}<br>Відділення/поштомат: ${e(d.branch)}`
      : `За кордон (вартість доставки повідомимо листом)<br>Країна: ${e(d.country)}<br>Місто: ${e(d.city)}<br>Індекс: ${e(d.postcode)}<br>Адреса: ${e(d.address)}`
  const rows = order.items
    .map(
      (i) =>
        `<tr><td style="padding:4px 8px;border-bottom:1px solid #ddd">${e(i.title)}${i.variant ? ` (${e(i.variant)})` : ''}${i.collection ? `<br><small>${e(i.collection)}</small>` : ''}</td>` +
        `<td style="padding:4px 8px;border-bottom:1px solid #ddd;text-align:center">${i.qty}</td>` +
        `<td style="padding:4px 8px;border-bottom:1px solid #ddd;text-align:right">${money(i.price * i.qty)}</td></tr>`,
    )
    .join('')
  const intro = forCustomer
    ? `<p>Дякуємо за замовлення! Щоб завершити його, задонатьте <b>${money(order.total)}</b> або більше на банку DragonLab у monobank` +
      (jarUrl ? ` (<a href="${e(jarUrl)}">${e(jarUrl)}</a>)` : '') +
      ` і вкажіть у коментарі до платежу код <b>${e(order.code)}</b>. Після надходження коштів ми надішлемо речі й повідомимо номер ТТН.</p>`
    : `<p>Нове замовлення мерчу за донат.</p>`
  return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0e1a1b">
${intro}
<p>Код замовлення: <b style="font-size:20px;letter-spacing:2px">${e(order.code)}</b><br>Дата: ${e(order.created_at)} UTC · мова сайту: ${e(order.lang.toUpperCase())}</p>
<table style="border-collapse:collapse;min-width:320px"><tr><th style="text-align:left;padding:4px 8px">Річ</th><th style="padding:4px 8px">К-сть</th><th style="text-align:right;padding:4px 8px">Сума</th></tr>${rows}
<tr><td style="padding:6px 8px"><b>Сума донату</b></td><td></td><td style="padding:6px 8px;text-align:right"><b>${money(order.total)}</b></td></tr>
<tr><td style="padding:2px 8px">з них на дрони ≈</td><td></td><td style="padding:2px 8px;text-align:right">${money(order.drones)}</td></tr></table>
<p><b>Отримувач</b><br>${e(order.name)}<br>${e(order.phone)}<br>${e(order.email)}</p>
<p><b>Доставка</b><br>${delivery}</p>
${order.comment ? `<p><b>Коментар</b><br>${e(order.comment).replace(/\n/g, '<br>')}</p>` : ''}
${forCustomer ? '<p>Питання — відповідайте на цей лист або пишіть на dragonlabteam@gmail.com.<br>DragonLab TEAM</p>' : ''}
</div>`
}
