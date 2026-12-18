import { Game } from './game/game';

const app = document.getElementById('app') as HTMLElement;

/** The game can be switched off in the site's admin (/api/features); without that API (local, GitHub Pages) it runs. */
async function gameEnabled() {
  try {
    const r = await fetch('/api/features', { headers: { accept: 'application/json' } });
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return true;
    return (await r.json()).game !== false;
  } catch { return true; }
}

gameEnabled().then((on) => {
  if (on) { new Game(app); return; }
  app.innerHTML = `<div style="position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
    background:#111;color:#fff;font:600 18px system-ui,sans-serif;text-align:center;padding:20px">
    <h1 style="margin:0 0 10px">DragonLab FPV simulator</h1><p>Гра тимчасово недоступна.</p>
    <p><a href="/" style="color:#ffd400">На сайт DragonLab</a></p></div>`;
});
