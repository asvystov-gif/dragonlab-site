// The pilot's name and the record book, kept in this browser (localStorage): the best 10 results of every level
// and the best 10 totals of the whole game (all 8 levels passed one after another, starting at level 1).

const PILOT_KEY = 'dragonlab-fpv-pilot';
const BOOK_KEY = 'dragonlab-fpv-book-v1';
export const PILOT_MAX = 10;
const KEEP = 10;

export interface Entry { name: string; score: number; date: string }
interface Book { levels: Record<string, Entry[]>; games: Entry[] }

export const getPilot = () => (localStorage.getItem(PILOT_KEY) ?? '').slice(0, PILOT_MAX);

/** Store a pilot name: trimmed, inner spaces collapsed, at most 10 characters; returns it ('' if empty). */
export function setPilot(raw: string) {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, PILOT_MAX);
  if (name) localStorage.setItem(PILOT_KEY, name);
  return name;
}

function load(): Book {
  try {
    const b = JSON.parse(localStorage.getItem(BOOK_KEY) ?? '') as Book;
    if (b && typeof b === 'object' && b.levels && Array.isArray(b.games)) return b;
  } catch { /* a new book */ }
  return { levels: {}, games: [] };
}

function insert(list: Entry[], e: Entry) {
  list.push(e);
  list.sort((a, b) => b.score - a.score);
  const place = list.indexOf(e) + 1;
  list.length = Math.min(list.length, KEEP);
  return place <= KEEP ? place : 0;
}

/** Today's date on the player's clock (YYYY-MM-DD). */
const today = () => {
  const d = new Date(), p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Write a level result; returns its place in that level's table (1..10), or 0 if it did not make it. */
export function addLevelRecord(levelId: string, name: string, score: number) {
  const b = load();
  const place = insert(b.levels[levelId] ??= [], { name, score, date: today() });
  localStorage.setItem(BOOK_KEY, JSON.stringify(b));
  return place;
}

/** Write the total of a whole game; returns its place (1..10), or 0. */
export function addGameRecord(name: string, score: number) {
  const b = load();
  const place = insert(b.games, { name, score, date: today() });
  localStorage.setItem(BOOK_KEY, JSON.stringify(b));
  return place;
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The record book as HTML: the whole-game table first, then one table per level. */
export function bookHtml(levels: { id: string; round: number; name: string }[]) {
  const b = load();
  const table = (list: Entry[], empty: string) => list.length
    ? `<table class="book">${list.map((e, i) =>
      `<tr><td>${i + 1}.</td><td class="who">${esc(e.name)}</td><td><b>${e.score}</b></td><td class="when">${e.date}</td></tr>`).join('')}</table>`
    : `<p class="none">${empty}</p>`;
  return `<h1>КНИГА РЕКОРДІВ</h1>
    <h2>ВСЯ ГРА · 8 РІВНІВ ПОСПІЛЬ</h2>
    ${table(b.games, 'Ще ніхто не пройшов усі 8 рівнів поспіль.')}
    <div class="levelbook">${levels.map((l) =>
      `<div><h3>Рівень ${l.round}: ${esc(l.name)}</h3>${table((b.levels[l.id] ?? []).slice(0, 5), 'ще немає')}</div>`).join('')}</div>`;
}
