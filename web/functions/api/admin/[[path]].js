// /api/admin/* — merch admin API. Protected by Cloudflare Access + ADMIN_EMAILS allowlist (see server/lib.js).
import { LANGS, STATUSES, adminEmail, clean, error, getSetting, i18nField, json, parseJson, setSetting } from '../../../server/lib.js'

const MAX_IMAGE = 900 * 1024
const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/

const int = (v, def = 0) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? n : def
}

function itemFields(b) {
  const title = i18nField(b.title, 200)
  if (!title.uk) return null
  const variants = (Array.isArray(b.variants) ? b.variants : String(b.variants || '').split(','))
    .map((v) => clean(v, 40))
    .filter(Boolean)
    .slice(0, 30)
  return {
    collection_id: b.collection ? int(b.collection) : null,
    title: JSON.stringify(title),
    description: JSON.stringify(i18nField(b.description, 600)),
    price: Math.max(1, int(b.price, 0)),
    cost: Math.max(0, int(b.cost, 0)),
    lang: LANGS.includes(b.lang) ? b.lang : 'any',
    variants: JSON.stringify([...new Set(variants)]),
    image_id: b.image ? int(b.image) : null,
    active: b.active === false ? 0 : 1,
    sort: int(b.sort, 0),
  }
}

const outItem = (i) => ({
  id: i.id,
  collection: i.collection_id,
  title: parseJson(i.title, {}),
  description: parseJson(i.description, {}),
  price: i.price,
  cost: i.cost,
  lang: i.lang,
  variants: parseJson(i.variants, []),
  image: i.image_id,
  active: !!i.active,
  sort: i.sort,
})

const outOrder = (o) => ({
  ...o,
  delivery: parseJson(o.delivery, {}),
  items: parseJson(o.items, []),
  send_copy: !!o.send_copy,
})

export async function onRequest({ request, env, params }) {
  const who = await adminEmail(request, env)
  if (!who) return error(403, 'forbidden')

  const path = params.path || []
  const [res, idRaw] = path
  const id = idRaw !== undefined ? int(idRaw, -1) : null
  const method = request.method
  const body = method === 'POST' || method === 'PUT' ? await request.clone().json().catch(() => ({})) : {}
  const db = env.DB

  // GET /api/admin/me
  if (res === 'me' && method === 'GET') return json({ email: who })

  // ---------- collections ----------
  if (res === 'collections') {
    if (method === 'GET') {
      const r = await db.prepare(
        'SELECT c.id, c.name, c.sort, (SELECT COUNT(*) FROM items i WHERE i.collection_id = c.id) AS count FROM collections c ORDER BY c.sort, c.id',
      ).all()
      return json(r.results.map((c) => ({ ...c, name: parseJson(c.name, {}) })))
    }
    const name = i18nField(body.name, 120)
    if (method === 'POST') {
      if (!name.uk) return error(400, 'name_required')
      const r = await db.prepare('INSERT INTO collections (name, sort) VALUES (?, ?) RETURNING id').bind(JSON.stringify(name), int(body.sort, 0)).first()
      return json({ id: r.id })
    }
    if (method === 'PUT' && id > 0) {
      if (!name.uk) return error(400, 'name_required')
      await db.prepare('UPDATE collections SET name = ?, sort = ? WHERE id = ?').bind(JSON.stringify(name), int(body.sort, 0), id).run()
      return json({ ok: true })
    }
    if (method === 'DELETE' && id > 0) {
      await db.batch([
        db.prepare('UPDATE items SET collection_id = NULL WHERE collection_id = ?').bind(id),
        db.prepare('DELETE FROM collections WHERE id = ?').bind(id),
      ])
      return json({ ok: true })
    }
  }

  // ---------- items ----------
  if (res === 'items') {
    if (method === 'GET') {
      const r = await db.prepare('SELECT * FROM items ORDER BY sort, id').all()
      return json(r.results.map(outItem))
    }
    if (method === 'POST' && idRaw === 'order') {
      // reorder: body.ids = [id, id, ...]
      const ids = (Array.isArray(body.ids) ? body.ids : []).map((x) => int(x)).filter((x) => x > 0)
      if (ids.length) await db.batch(ids.map((x, n) => db.prepare('UPDATE items SET sort = ? WHERE id = ?').bind(n + 1, x)))
      return json({ ok: true })
    }
    if (method === 'POST' || (method === 'PUT' && id > 0)) {
      const f = itemFields(body)
      if (!f) return error(400, 'title_required')
      if (method === 'POST') {
        const r = await db.prepare(
          'INSERT INTO items (collection_id, title, description, price, cost, lang, variants, image_id, active, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
        )
          .bind(f.collection_id, f.title, f.description, f.price, f.cost, f.lang, f.variants, f.image_id, f.active, f.sort)
          .first()
        return json({ id: r.id })
      }
      await db.prepare(
        'UPDATE items SET collection_id = ?, title = ?, description = ?, price = ?, cost = ?, lang = ?, variants = ?, image_id = ?, active = ?, sort = ? WHERE id = ?',
      )
        .bind(f.collection_id, f.title, f.description, f.price, f.cost, f.lang, f.variants, f.image_id, f.active, f.sort, id)
        .run()
      // drop images no longer used by any item
      await db.prepare('DELETE FROM images WHERE id NOT IN (SELECT image_id FROM items WHERE image_id IS NOT NULL) AND created_at < datetime(\'now\', \'-1 day\')').run()
      return json({ ok: true })
    }
    if (method === 'DELETE' && id > 0) {
      await db.batch([db.prepare('DELETE FROM top_items WHERE item_id = ?').bind(id), db.prepare('DELETE FROM items WHERE id = ?').bind(id)])
      return json({ ok: true })
    }
  }

  // ---------- images: POST raw WebP/JPEG/PNG body ----------
  if (res === 'images' && method === 'POST') {
    const mime = (request.headers.get('content-type') || '').split(';')[0]
    if (!['image/webp', 'image/jpeg', 'image/png'].includes(mime)) return error(415, 'unsupported_type')
    const buf = await request.arrayBuffer()
    if (!buf.byteLength || buf.byteLength > MAX_IMAGE) return error(413, 'too_large')
    const r = await db.prepare('INSERT INTO images (mime, data) VALUES (?, ?) RETURNING id').bind(mime, buf).first()
    return json({ id: r.id })
  }

  // ---------- top-5 per language ----------
  if (res === 'top') {
    if (method === 'GET') {
      const r = await db.prepare('SELECT lang, item_id FROM top_items ORDER BY lang, position').all()
      const out = Object.fromEntries(LANGS.map((l) => [l, []]))
      for (const row of r.results) out[row.lang]?.push(row.item_id)
      return json(out)
    }
    if (method === 'PUT') {
      const lang = body.lang
      if (!LANGS.includes(lang)) return error(400, 'bad_lang')
      const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map((x) => int(x)).filter((x) => x > 0))].slice(0, 5)
      await db.batch([
        db.prepare('DELETE FROM top_items WHERE lang = ?').bind(lang),
        ...ids.map((x, n) => db.prepare('INSERT INTO top_items (lang, position, item_id) VALUES (?, ?, ?)').bind(lang, n + 1, x)),
      ])
      return json({ ok: true })
    }
  }

  // ---------- orders ----------
  if (res === 'orders') {
    if (method === 'GET') {
      const r = await db.prepare('SELECT * FROM orders ORDER BY created_at DESC, id DESC LIMIT 5000').all()
      return json(r.results.map(outOrder))
    }
    if (method === 'POST' && idRaw === 'bulk') {
      if (!STATUSES.includes(body.status)) return error(400, 'bad_status')
      const ids = (Array.isArray(body.ids) ? body.ids : []).map((x) => int(x)).filter((x) => x > 0).slice(0, 500)
      if (ids.length) await db.batch(ids.map((x) => db.prepare('UPDATE orders SET status = ? WHERE id = ?').bind(body.status, x)))
      return json({ ok: true })
    }
    if (method === 'PUT' && id > 0) {
      if (!STATUSES.includes(body.status)) return error(400, 'bad_status')
      await db.prepare('UPDATE orders SET status = ?, ttn = ?, note = ? WHERE id = ?')
        .bind(body.status, clean(body.ttn, 60), clean(body.note, 2000), id)
        .run()
      return json({ ok: true })
    }
    // personal data is deleted on the customer's request (see the privacy note)
    if (method === 'DELETE' && id > 0) {
      await db.prepare('DELETE FROM orders WHERE id = ?').bind(id).run()
      return json({ ok: true })
    }
  }

  // ---------- settings ----------
  if (res === 'settings') {
    if (method === 'GET')
      return json({ notify_emails: await getSetting(env, 'notify_emails', []), contact_emails: await getSetting(env, 'contact_emails', null), merch_enabled: (await getSetting(env, 'merch_enabled', false)) === true, game_enabled: (await getSetting(env, 'game_enabled', true)) !== false })
    if (method === 'PUT') {
      if (typeof body.merch_enabled === 'boolean') await setSetting(env, 'merch_enabled', body.merch_enabled)
      if (typeof body.game_enabled === 'boolean') await setSetting(env, 'game_enabled', body.game_enabled)
      if (body.contact_emails !== undefined) {
        const cl = String(Array.isArray(body.contact_emails) ? body.contact_emails.join(',') : body.contact_emails || '')
          .split(/[,;\s]+/).map((x) => clean(x, 160).toLowerCase()).filter(Boolean)
        const badc = cl.filter((x) => !EMAIL_RE.test(x))
        if (badc.length) return json({ error: 'bad_email', emails: badc }, 400)
        await setSetting(env, 'contact_emails', cl.length ? [...new Set(cl)].slice(0, 20) : null)
      }
      if (body.notify_emails === undefined) return json({ ok: true })
      const list = (Array.isArray(body.notify_emails) ? body.notify_emails : String(body.notify_emails || '').split(/[,;\s]+/))
        .map((s) => clean(s, 160).toLowerCase())
        .filter(Boolean)
      const bad = list.filter((s) => !EMAIL_RE.test(s))
      if (bad.length) return json({ error: 'bad_email', emails: bad }, 400)
      await setSetting(env, 'notify_emails', [...new Set(list)].slice(0, 20))
      return json({ ok: true })
    }
  }

  return error(404, 'not_found')
}
