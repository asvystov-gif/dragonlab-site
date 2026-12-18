// GET /api/features — public on/off switches set in admin -> settings (the site's Play button and the game page read it).
import { getSetting, json } from '../../server/lib.js'

export async function onRequestGet({ env }) {
  const game = (await getSetting(env, 'game_enabled', true)) !== false
  return json({ game }, 200, { 'cache-control': 'public, max-age=60' })
}
