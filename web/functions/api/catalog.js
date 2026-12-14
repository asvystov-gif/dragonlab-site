// GET /api/catalog — public merch catalog: collections, active items, top-5 per site language.
import { json, parseJson, getSetting } from '../../server/lib.js'

export async function onRequestGet({ env }) {
  // the whole merch feature can be switched off in admin → settings
  if ((await getSetting(env, 'merch_enabled', true)) === false)
    return json({ enabled: false, collections: [], items: [], top: {} }, 200, { 'cache-control': 'public, max-age=60' })
  const [colls, items, top] = await env.DB.batch([
    env.DB.prepare('SELECT id, name, sort FROM collections ORDER BY sort, id'),
    env.DB.prepare(
      'SELECT id, collection_id, title, description, price, cost, lang, variants, image_id FROM items WHERE active = 1 ORDER BY sort, id',
    ),
    env.DB.prepare('SELECT t.lang, t.item_id FROM top_items t JOIN items i ON i.id = t.item_id AND i.active = 1 ORDER BY t.lang, t.position'),
  ])
  const topByLang = {}
  for (const r of top.results) (topByLang[r.lang] ||= []).push(r.item_id)
  return json(
    {
      collections: colls.results.map((c) => ({ id: c.id, name: parseJson(c.name, {}) })),
      items: items.results.map((i) => ({
        id: i.id,
        collection: i.collection_id,
        title: parseJson(i.title, {}),
        description: parseJson(i.description, {}),
        price: i.price,
        // only the rounded "to drones" part is public, not the exact cost
        drones: Math.max(0, Math.round((i.price - i.cost) / 10) * 10),
        lang: i.lang,
        variants: parseJson(i.variants, []),
        image: i.image_id || null,
      })),
      top: topByLang,
      enabled: true,
    },
    200,
    { 'cache-control': 'public, max-age=60' },
  )
}
