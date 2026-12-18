// POST /api/order — create a merch order. Prices are recomputed from D1 (the client's are ignored).
import { LANGS, clean, error, getSetting, json, orderHtml, parseJson, sendMail, sha256, tr } from '../../server/lib.js'

const ORDERS_PER_HOUR = 10
const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/
const PHONE_RE = /^\+?[\d\s()-]{7,20}$/
const JAR_URL = 'https://send.monobank.ua/jar/3DWgdJyh46'

const randomCode = () => String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000))

async function rateLimited(env, request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
  const key = (await sha256(`merch:${ip}`)).slice(0, 32)
  const hour = new Date().toISOString().slice(0, 13)
  const row = await env.DB.prepare(
    'INSERT INTO rate_limits (key, hour, count) VALUES (?, ?, 1) ON CONFLICT(key, hour) DO UPDATE SET count = count + 1 RETURNING count',
  )
    .bind(key, hour)
    .first()
  // housekeeping: forget old buckets
  if (Math.random() < 0.05) await env.DB.prepare("DELETE FROM rate_limits WHERE hour < ?").bind(new Date(Date.now() - 864e5).toISOString().slice(0, 13)).run()
  return row && row.count > ORDERS_PER_HOUR
}

export async function onRequestPost({ request, env }) {
  if ((await getSetting(env, 'merch_enabled', false)) !== true) return error(403, 'merch_disabled')
  let body
  try {
    body = await request.json()
  } catch {
    return error(400, 'bad_json')
  }
  if (!body || typeof body !== 'object') return error(400, 'bad_json')

  const lang = LANGS.includes(body.lang) ? body.lang : 'uk'
  const name = clean(body.name, 120)
  const phone = clean(body.phone, 30)
  const email = clean(body.email, 160)
  const comment = clean(body.comment, 1000)
  const d = body.delivery || {}
  const errors = []
  if (name.length < 2) errors.push('name')
  if (!PHONE_RE.test(phone)) errors.push('phone')
  if (!EMAIL_RE.test(email)) errors.push('email')
  if (body.consent !== true) errors.push('consent')
  let delivery
  if (d.type === 'abroad') {
    delivery = { type: 'abroad', country: clean(d.country, 80), city: clean(d.city, 80), postcode: clean(d.postcode, 20), address: clean(d.address, 200) }
    for (const f of ['country', 'city', 'postcode', 'address']) if (!delivery[f]) errors.push(f)
  } else {
    delivery = { type: 'ua', city: clean(d.city, 80), branch: clean(d.branch, 160) }
    for (const f of ['city', 'branch']) if (!delivery[f]) errors.push(f)
  }

  const wanted = Array.isArray(body.items) ? body.items.slice(0, 50) : []
  if (!wanted.length) errors.push('items')
  if (errors.length) return json({ error: 'invalid', fields: errors }, 400)

  if (await rateLimited(env, request)) return error(429, 'too_many')

  // Load items from D1 and build a snapshot.
  const ids = [...new Set(wanted.map((w) => Number(w.id)).filter((n) => Number.isInteger(n) && n > 0))]
  if (!ids.length) return json({ error: 'invalid', fields: ['items'] }, 400)
  const rows = await env.DB.prepare(
    `SELECT i.id, i.title, i.price, i.cost, i.variants, i.collection_id, c.name AS cname
     FROM items i LEFT JOIN collections c ON c.id = i.collection_id
     WHERE i.active = 1 AND i.id IN (${ids.map(() => '?').join(',')})`,
  )
    .bind(...ids)
    .all()
  const byId = new Map(rows.results.map((r) => [r.id, r]))
  const items = []
  for (const w of wanted) {
    const r = byId.get(Number(w.id))
    if (!r) return json({ error: 'item_unavailable', id: w.id }, 409)
    const qty = Number(w.qty)
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) return json({ error: 'invalid', fields: ['qty'] }, 400)
    const variants = parseJson(r.variants, [])
    let variant = clean(w.variant, 40)
    if (variants.length) {
      if (!variants.includes(variant)) return json({ error: 'invalid', fields: ['variant'] }, 400)
    } else variant = ''
    items.push({
      id: r.id,
      title: tr(parseJson(r.title, {}), 'uk'),
      variant,
      qty,
      price: r.price,
      cost: r.cost,
      collection_id: r.collection_id,
      collection: tr(parseJson(r.cname, {}), 'uk'),
    })
  }
  const total = items.reduce((s, i) => s + i.price * i.qty, 0)
  const drones = items.reduce((s, i) => s + Math.max(0, i.price - i.cost) * i.qty, 0)
  const sendCopy = body.sendCopy === true

  // Unique 6-digit code: retry on collision.
  let order = null
  for (let attempt = 0; attempt < 12 && !order; attempt++) {
    const code = randomCode()
    try {
      order = await env.DB.prepare(
        `INSERT INTO orders (code, lang, name, phone, email, delivery, comment, items, total, drones, send_copy)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, code, created_at`,
      )
        .bind(code, lang, name, phone, email, JSON.stringify(delivery), comment, JSON.stringify(items), total, drones, sendCopy ? 1 : 0)
        .first()
    } catch (e) {
      if (!/UNIQUE/i.test(String(e && e.message))) throw e
    }
  }
  if (!order) return error(503, 'code_exhausted')

  const full = { ...order, lang, name, phone, email, delivery, comment, items, total, drones }
  const statuses = []
  try {
    const team = await getSetting(env, 'notify_emails', ['dragonlabteam@gmail.com'])
    if (team.length) {
      statuses.push(
        'team:' + (await sendMail(env, { to: team, subject: `Мерч: замовлення ${order.code} — ${total} ₴`, html: orderHtml(full), replyTo: email })),
      )
    }
    if (sendCopy) {
      statuses.push(
        'customer:' +
          (await sendMail(env, {
            to: [email],
            subject: `DragonLab: ваше замовлення ${order.code}`,
            html: orderHtml(full, { forCustomer: true, jarUrl: JAR_URL }),
            replyTo: team[0],
          })),
      )
    }
  } catch (e) {
    console.log('mail error', e && e.message)
    statuses.push('error')
  }
  await env.DB.prepare('UPDATE orders SET mail_status = ? WHERE id = ?').bind(statuses.join(' '), order.id).run()

  return json({ code: order.code, total, drones, emailCopy: sendCopy && statuses.some((s) => s === 'customer:sent') })
}
