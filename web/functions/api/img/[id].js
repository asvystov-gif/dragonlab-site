// GET /api/img/:id — item photo stored in D1 (small WebP). Images are immutable (a new upload gets a new id).
export async function onRequestGet({ env, params }) {
  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) return new Response('Not found', { status: 404 })
  const row = await env.DB.prepare('SELECT mime, data FROM images WHERE id = ?').bind(id).first()
  if (!row) return new Response('Not found', { status: 404 })
  return new Response(new Uint8Array(row.data), {
    headers: { 'content-type': row.mime, 'cache-control': 'public, max-age=31536000, immutable' },
  })
}
