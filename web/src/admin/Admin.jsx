import { useCallback, useEffect, useMemo, useState } from 'react'

// Merch admin (Ukrainian only). All data goes through /api/admin/* (Cloudflare Access + ADMIN_EMAILS).

const LANGS = ['uk', 'en', 'pl', 'de', 'ga']
const STATUS = { new: 'Нове', paid: 'Оплачене', sent: 'Відправлене', cancelled: 'Скасоване' }
const money = (n) => `${String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₴`
const tr = (o) => (o && (o.uk || Object.values(o)[0])) || ''
const logo = `${import.meta.env.BASE_URL}img/site/logo-white.png`

async function api(path, { method = 'GET', body, raw, type } = {}) {
  const res = await fetch(`/api/admin/${path}`, {
    method,
    headers: raw ? { 'content-type': type } : body ? { 'content-type': 'application/json' } : {},
    body: raw || (body ? JSON.stringify(body) : undefined),
    credentials: 'same-origin',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, data })
  return data
}

// Resize in the browser to <= 1200px and encode as WebP (stored in D1, served by /api/img/:id).
async function toWebp(file, max = 1200) {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
  for (const q of [0.82, 0.7, 0.55]) {
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', q))
    if (blob && blob.type === 'image/webp' && blob.size < 850 * 1024) return blob
  }
  const jpg = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.7))
  return jpg
}

function I18nInput({ value, onChange, textarea, label }) {
  const [l, setL] = useState('uk')
  const Tag = textarea ? 'textarea' : 'input'
  return (
    <div className="field">
      <label>{label} {l === 'uk' && '*'}</label>
      <div className="langtabs">
        {LANGS.map((x) => (
          <button key={x} type="button" className={`chip${x === l ? ' is-on' : ''}`} onClick={() => setL(x)}>
            {x.toUpperCase()}{value[x] ? '' : ' ·'}
          </button>
        ))}
      </div>
      <Tag className="input" rows={textarea ? 3 : undefined} value={value[l] || ''} placeholder={l !== 'uk' ? `${value.uk || ''} (порожньо — показуємо українською)` : ''}
        onChange={(e) => onChange({ ...value, [l]: e.target.value })} />
    </div>
  )
}

const emptyItem = { title: {}, description: {}, price: '', cost: '', lang: 'any', variants: '', collection: '', image: null, active: true }

function ItemEditor({ item, collections, onSaved, onCancel, toast }) {
  const [f, setF] = useState(() => ({ ...emptyItem, ...item, variants: (item.variants || []).join(', '), collection: item.collection || '' }))
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const upload = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    setBusy(true)
    try {
      const blob = await toWebp(file)
      const r = await api('images', { method: 'POST', raw: blob, type: blob.type })
      set('image', r.id)
    } catch (err) {
      toast(`Фото не завантажено: ${err.message}`, true)
    } finally {
      setBusy(false)
    }
  }
  const save = async () => {
    if (!f.title.uk || !Number(f.price)) return toast('Потрібні назва (UK) і донат', true)
    setBusy(true)
    try {
      const body = { ...f, price: Number(f.price), cost: Number(f.cost) || 0, collection: f.collection ? Number(f.collection) : null }
      if (f.id) await api(`items/${f.id}`, { method: 'PUT', body })
      else await api('items', { method: 'POST', body })
      onSaved()
    } catch (err) {
      toast(`Помилка: ${err.message}`, true)
    } finally {
      setBusy(false)
    }
  }
  const drones = Math.max(0, (Number(f.price) || 0) - (Number(f.cost) || 0))
  return (
    <div className="acard">
      <h3>{f.id ? `Редагування: ${tr(f.title)}` : 'Нова річ'}</h3>
      <div className="edit-grid">
        <label className="photo-drop">
          {f.image ? <img src={`/api/img/${f.image}`} alt="" /> : <span className="muted">Додати фото<br />(до 1200 px, WebP)</span>}
          <input type="file" accept="image/*" onChange={upload} aria-label="Фото речі" />
        </label>
        <div>
          <I18nInput label="Назва" value={f.title} onChange={(v) => set('title', v)} />
          <I18nInput label="Короткий опис" textarea value={f.description} onChange={(v) => set('description', v)} />
        </div>
        <div>
          <div className="fgrid">
            <div className="field"><label>Донат за річ, ₴ *</label><input className="input" type="number" min="1" value={f.price} onChange={(e) => set('price', e.target.value)} /></div>
            <div className="field"><label>Вартість, ₴</label><input className="input" type="number" min="0" value={f.cost} onChange={(e) => set('cost', e.target.value)} />
              <div className="hint">На сайті: «з них ≈{money(Math.round(drones / 10) * 10)} — на дрони»</div></div>
          </div>
          <div className="field"><label>Колекція</label>
            <select className="input" value={f.collection} onChange={(e) => set('collection', e.target.value)}>
              <option value="">— без колекції —</option>
              {collections.map((c) => <option key={c.id} value={c.id}>{tr(c.name)}</option>)}
            </select></div>
          <div className="field"><label>Мова напису</label>
            <div className="chips">
              {[...LANGS, 'any'].map((l) => (
                <button key={l} type="button" className={`chip${f.lang === l ? ' is-on' : ''}`} onClick={() => set('lang', l)}>{l === 'any' ? 'Будь-яка' : l.toUpperCase()}</button>
              ))}
            </div></div>
          <div className="field"><label>Варіанти (через кому, напр. S, M, L, XL)</label><input className="input" value={f.variants} onChange={(e) => set('variants', e.target.value)} /></div>
          <div className="check"><label><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} /><span>Показувати на сайті</span></label></div>
        </div>
      </div>
      <div className="row-actions">
        <button type="button" className="btn btn--outline" style={{ color: 'var(--color-muted)' }} onClick={onCancel}>Скасувати</button>
        <button type="button" className="btn" disabled={busy} onClick={save}>{busy ? 'Зачекайте…' : 'Зберегти'}</button>
      </div>
    </div>
  )
}

function Items({ data, reload, toast }) {
  const { items, collections, top } = data
  const [q, setQ] = useState('')
  const [fc, setFc] = useState('')
  const [fl, setFl] = useState('')
  const [edit, setEdit] = useState(null)
  const topRank = (id) => LANGS.filter((l) => top[l]?.includes(id)).map((l) => `${l.toUpperCase()} ${top[l].indexOf(id) + 1}`)
  const shown = items.filter(
    (i) => (!q || tr(i.title).toLowerCase().includes(q.toLowerCase())) && (!fc || String(i.collection) === fc) && (!fl || i.lang === fl),
  )
  const move = async (idx, dir) => {
    const ids = items.map((i) => i.id)
    const j = idx + dir
    if (j < 0 || j >= ids.length) return
    ;[ids[idx], ids[j]] = [ids[j], ids[idx]]
    await api('items/order', { method: 'POST', body: { ids } })
    reload()
  }
  const setColl = async (item, collection) => {
    await api(`items/${item.id}`, { method: 'PUT', body: { ...item, collection: collection ? Number(collection) : null } })
    reload()
  }
  const del = async (item) => {
    if (!window.confirm(`Видалити «${tr(item.title)}»?`)) return
    await api(`items/${item.id}`, { method: 'DELETE' })
    reload()
  }
  return (
    <>
      <div className="topbar">
        <div><h1>Речі</h1><span className="muted">{items.length} речей · {collections.length} колекцій</span></div>
        <button type="button" className="btn" onClick={() => setEdit({})}>+ Додати річ</button>
      </div>
      {edit && <ItemEditor key={edit.id || 'new'} item={edit} collections={collections} toast={toast} onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); toast('Збережено') }} />}
      <div className="filters">
        <input className="input" placeholder="Пошук за назвою…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={fc} onChange={(e) => setFc(e.target.value)}>
          <option value="">Усі колекції</option>
          {collections.map((c) => <option key={c.id} value={c.id}>{tr(c.name)}</option>)}
        </select>
        <select className="input" value={fl} onChange={(e) => setFl(e.target.value)}>
          <option value="">Усі мови</option>
          {[...LANGS, 'any'].map((l) => <option key={l} value={l}>{l === 'any' ? 'Будь-яка' : l.toUpperCase()}</option>)}
        </select>
      </div>
      <div className="tablewrap">
        <table className="atable">
          <thead><tr><th>Порядок</th><th>Фото</th><th>Назва</th><th>Колекція</th><th>Мова</th><th>Донат</th><th>Топ-5</th><th>Статус</th><th /></tr></thead>
          <tbody>
            {shown.map((i) => {
              const idx = items.indexOf(i)
              return (
                <tr key={i.id} className={edit && edit.id === i.id ? 'sel' : ''}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className="iconbtn" disabled={idx === 0} onClick={() => move(idx, -1)} aria-label="Вище">▲</button>
                    <button type="button" className="iconbtn" disabled={idx === items.length - 1} onClick={() => move(idx, 1)} aria-label="Нижче">▼</button>
                  </td>
                  <td><div className="thumb">{i.image ? <img src={`/api/img/${i.image}`} alt="" /> : 'DL'}</div></td>
                  <td><b>{tr(i.title)}</b>{i.variants.length > 0 && <div className="muted">{i.variants.join(', ')}</div>}</td>
                  <td>
                    <select className="input input--sm" value={i.collection || ''} onChange={(e) => setColl(i, e.target.value)} style={{ width: 180 }}>
                      <option value="">—</option>
                      {collections.map((c) => <option key={c.id} value={c.id}>{tr(c.name)}</option>)}
                    </select>
                  </td>
                  <td>{i.lang === 'any' ? 'Будь-яка' : i.lang.toUpperCase()}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{money(i.price)}<div className="muted" style={{ fontSize: '.72rem' }}>вартість {money(i.cost)}</div></td>
                  <td>{topRank(i.id).map((r) => <span key={r} className="badge b-paid" style={{ marginRight: 2 }}>★ {r}</span>)}{!topRank(i.id).length && <span className="muted">—</span>}</td>
                  <td>{i.active ? <span className="badge b-paid">активна</span> : <span className="badge b-sent">прихована</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className="iconbtn" title="Змінити" onClick={() => setEdit(i)}>✎</button>
                    <button type="button" className="iconbtn iconbtn--bad" title="Видалити" onClick={() => del(i)}>✕</button>
                  </td>
                </tr>
              )
            })}
            {!shown.length && <tr><td colSpan="9" className="muted">Речей поки немає — додайте першу.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Collections({ data, reload, toast }) {
  const [edit, setEdit] = useState(null)
  const save = async () => {
    if (!edit.name.uk) return toast('Потрібна назва українською', true)
    try {
      if (edit.id) await api(`collections/${edit.id}`, { method: 'PUT', body: edit })
      else await api('collections', { method: 'POST', body: { ...edit, sort: data.collections.length + 1 } })
      setEdit(null)
      reload()
    } catch (e) {
      toast(e.message, true)
    }
  }
  const move = async (idx, dir) => {
    const list = [...data.collections]
    const j = idx + dir
    if (j < 0 || j >= list.length) return
    ;[list[idx], list[j]] = [list[j], list[idx]]
    await Promise.all(list.map((c, n) => api(`collections/${c.id}`, { method: 'PUT', body: { name: c.name, sort: n + 1 } })))
    reload()
  }
  const del = async (c) => {
    if (!window.confirm(`Видалити колекцію «${tr(c.name)}»? Речі залишаться без колекції.`)) return
    await api(`collections/${c.id}`, { method: 'DELETE' })
    reload()
  }
  return (
    <>
      <div className="topbar"><h1>Колекції</h1><button type="button" className="btn" onClick={() => setEdit({ name: {} })}>+ Нова</button></div>
      {edit && (
        <div className="acard">
          <I18nInput label="Назва колекції" value={edit.name} onChange={(v) => setEdit({ ...edit, name: v })} />
          <div className="row-actions">
            <button type="button" className="btn btn--outline" style={{ color: 'var(--color-muted)' }} onClick={() => setEdit(null)}>Скасувати</button>
            <button type="button" className="btn" onClick={save}>Зберегти</button>
          </div>
        </div>
      )}
      <div className="acard">
        {data.collections.map((c, n) => (
          <div className="listrow" key={c.id}>
            <button type="button" className="iconbtn" disabled={n === 0} onClick={() => move(n, -1)} aria-label="Вище">▲</button>
            <button type="button" className="iconbtn" disabled={n === data.collections.length - 1} onClick={() => move(n, 1)} aria-label="Нижче">▼</button>
            <span className="grow">{tr(c.name)} <span className="muted">· {LANGS.filter((l) => c.name[l]).map((l) => l.toUpperCase()).join(' ')}</span></span>
            <span className="muted">{c.count} речей</span>
            <button type="button" className="iconbtn" onClick={() => setEdit(c)} title="Змінити">✎</button>
            <button type="button" className="iconbtn iconbtn--bad" onClick={() => del(c)} title="Видалити">✕</button>
          </div>
        ))}
      </div>
    </>
  )
}

function Top({ data, reload, toast }) {
  const [lang, setLang] = useState('uk')
  const [ids, setIds] = useState(data.top[lang] || [])
  useEffect(() => setIds(data.top[lang] || []), [lang, data.top])
  const byId = new Map(data.items.map((i) => [i.id, i]))
  const candidates = data.items.filter((i) => i.active && (i.lang === 'any' || i.lang === lang) && !ids.includes(i.id))
  const move = (n, dir) => {
    const list = [...ids]
    ;[list[n], list[n + dir]] = [list[n + dir], list[n]]
    setIds(list)
  }
  const save = async () => {
    await api('top', { method: 'PUT', body: { lang, ids } })
    reload()
    toast('Топ-5 збережено')
  }
  return (
    <>
      <div className="topbar"><h1>Топ-5 на головній</h1></div>
      <div className="acard" style={{ maxWidth: 640 }}>
        <p className="muted">Для кожної мови сайту — свій набір. Показуються речі з мовою цієї версії або «будь-яка». Якщо порожньо — на головній перші 5 речей каталогу.</p>
        <div className="chips" style={{ marginBottom: '.8rem' }}>
          {LANGS.map((l) => <button key={l} type="button" className={`chip${l === lang ? ' is-on' : ''}`} onClick={() => setLang(l)}>{l.toUpperCase()}</button>)}
        </div>
        {ids.map((id, n) => {
          const i = byId.get(id)
          return (
            <div className="listrow" key={id}>
              <button type="button" className="iconbtn" disabled={n === 0} onClick={() => move(n, -1)} aria-label="Вище">▲</button>
              <button type="button" className="iconbtn" disabled={n === ids.length - 1} onClick={() => move(n, 1)} aria-label="Нижче">▼</button>
              <b style={{ color: 'var(--color-accent)' }}>{n + 1}</b>
              <div className="thumb" style={{ width: 32, height: 32 }}>{i?.image ? <img src={`/api/img/${i.image}`} alt="" /> : 'DL'}</div>
              <span className="grow">{i ? tr(i.title) : `#${id}`}</span>
              <button type="button" className="iconbtn iconbtn--bad" onClick={() => setIds(ids.filter((x) => x !== id))} aria-label="Прибрати">✕</button>
            </div>
          )
        })}
        {ids.length < 5 && (
          <select className="input" value="" onChange={(e) => e.target.value && setIds([...ids, Number(e.target.value)])}>
            <option value="">+ Додати річ ({5 - ids.length} місць)</option>
            {candidates.map((i) => <option key={i.id} value={i.id}>{tr(i.title)}</option>)}
          </select>
        )}
        <div className="row-actions" style={{ marginTop: '1rem' }}><button type="button" className="btn" onClick={save}>Зберегти</button></div>
      </div>
    </>
  )
}

const deliveryText = (d) =>
  d.type === 'ua' ? `НП · ${d.city} · ${d.branch}` : `${d.country} · ${d.city} · ${d.postcode} · ${d.address}`

function csvCell(v) {
  const s = String(v ?? '')
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function OrderDetail({ order, onSaved, toast }) {
  const [f, setF] = useState({ status: order.status, ttn: order.ttn, note: order.note })
  useEffect(() => setF({ status: order.status, ttn: order.ttn, note: order.note }), [order])
  const save = async () => {
    try {
      await api(`orders/${order.id}`, { method: 'PUT', body: f })
      onSaved()
      toast('Збережено')
    } catch (e) {
      toast(e.message, true)
    }
  }
  const del = async () => {
    if (!window.confirm(`Видалити замовлення ${order.code} разом з персональними даними?`)) return
    await api(`orders/${order.id}`, { method: 'DELETE' })
    onSaved(true)
  }
  const d = order.delivery
  return (
    <aside className="acard detail">
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <div><div className="muted">Замовлення</div><div className="code" style={{ fontSize: '1.6rem' }}>{order.code}</div></div>
        <span className={`badge b-${order.status}`}>{STATUS[order.status]}</span>
      </div>
      <p className="muted">{order.created_at} UTC · мова сайту {order.lang.toUpperCase()}{order.mail_status && ` · пошта: ${order.mail_status}`}</p>
      <h4>Покупець</h4>
      <p>{order.name}<br />{order.phone}<br />{order.email}{order.send_copy && <span className="muted"> (копія листа)</span>}</p>
      <h4>Доставка</h4>
      <p>{d.type === 'ua' ? <>Нова пошта · {d.city}<br />{d.branch}</> : <>За кордон · {d.country}<br />{d.city}, {d.postcode}<br />{d.address}</>}</p>
      {order.comment && <p className="note-comment">💬 {order.comment}</p>}
      <h4>Речі</h4>
      {order.items.map((i, n) => (
        <div className="sumrow" key={n}><span>{i.title}{i.variant && `, ${i.variant}`} × {i.qty}</span><span>{money(i.price * i.qty)}</span></div>
      ))}
      <div className="sumrow sumrow--drones"><span>з них на дрони ≈</span><span>{money(order.drones)}</span></div>
      <div className="sumrow sumrow--total"><span>Очікуваний донат</span><span>{money(order.total)}</span></div>
      <div className="field" style={{ marginTop: '1rem' }}><label>Статус</label>
        <div className="chips">{Object.entries(STATUS).map(([k, v]) => <button key={k} type="button" className={`chip${f.status === k ? ' is-on' : ''}`} onClick={() => setF({ ...f, status: k })}>{v}</button>)}</div></div>
      <div className="field"><label>ТТН / трек-номер</label><input className="input" value={f.ttn} onChange={(e) => setF({ ...f, ttn: e.target.value })} /></div>
      <div className="field"><label>Нотатка команди</label><textarea className="input" rows="2" placeholder="Видно лише в адмінці" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      <button type="button" className="btn btn--block" onClick={save}>Зберегти</button>
      <button type="button" className="link-btn link-accent" style={{ marginTop: '.8rem', color: 'var(--color-bad)' }} onClick={del}>Видалити замовлення (на запит покупця)</button>
    </aside>
  )
}

function Orders({ orders, collections, reload, toast }) {
  const [q, setQ] = useState('')
  const [st, setSt] = useState('')
  const [coll, setColl] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [asc, setAsc] = useState(false)
  const [sel, setSel] = useState(null)
  const [checked, setChecked] = useState([])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    const r = orders.filter((o) => {
      const day = o.created_at.slice(0, 10)
      return (!st || o.status === st) && (!coll || o.items.some((i) => String(i.collection_id) === coll)) && (!from || day >= from) && (!to || day <= to) &&
        (!s || [o.code, o.name, o.phone, o.email].some((x) => String(x).toLowerCase().includes(s)))
    })
    return asc ? [...r].reverse() : r
  }, [orders, q, st, coll, from, to, asc])
  const count = (k) => orders.filter((o) => o.status === k).length
  const month = new Date().toISOString().slice(0, 7)
  const monthSum = orders.filter((o) => o.created_at.startsWith(month) && (o.status === 'paid' || o.status === 'sent')).reduce((s, o) => s + o.total, 0)
  const current = orders.find((o) => o.id === sel)
  const bulk = async (status) => {
    if (!status || !checked.length) return
    await api('orders/bulk', { method: 'POST', body: { ids: checked, status } })
    setChecked([])
    reload()
  }
  const exportCsv = () => {
    const head = ['Код', 'Дата (UTC)', 'Статус', "Ім'я", 'Телефон', 'E-mail', 'Доставка', 'Речі', 'Шт.', 'Сума', 'На дрони', 'Коментар', 'ТТН', 'Нотатка']
    const rows = list.map((o) => [o.code, o.created_at, STATUS[o.status], o.name, o.phone, o.email, deliveryText(o.delivery),
      o.items.map((i) => `${i.title}${i.variant ? ` (${i.variant})` : ''} × ${i.qty}`).join('; '), o.items.reduce((s, i) => s + i.qty, 0), o.total, o.drones, o.comment, o.ttn, o.note])
    const csv = '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    a.download = `merch-orders-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
  }
  return (
    <>
      <div className="topbar">
        <div><h1>Замовлення</h1><span className="muted">{orders.length} замовлень</span></div>
        <button type="button" className="btn btn--outline btn--accent-text" onClick={exportCsv}>Експорт CSV</button>
      </div>
      <div className="stats">
        <div className="acard"><span className="muted">Нові</span><b>{count('new')}</b></div>
        <div className="acard"><span className="muted">Оплачені</span><b>{count('paid')}</b></div>
        <div className="acard"><span className="muted">Відправлені</span><b>{count('sent')}</b></div>
        <div className="acard"><span className="muted">Донатів за місяць (оплачені)</span><b>{money(monthSum)}</b></div>
      </div>
      <div className="acols acols--orders">
        <div>
          <div className="acard filters" style={{ padding: 'var(--space-2)' }}>
            <input className="input" placeholder="Код, ім'я, телефон…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="chips">
              <button type="button" className={`chip${!st ? ' is-on' : ''}`} onClick={() => setSt('')}>Усі</button>
              {Object.entries(STATUS).map(([k, v]) => <button key={k} type="button" className={`chip${st === k ? ' is-on' : ''}`} onClick={() => setSt(k)}>{v}</button>)}
            </div>
            <select className="input" value={coll} onChange={(e) => setColl(e.target.value)}>
              <option value="">Усі колекції</option>
              {collections.map((c) => <option key={c.id} value={c.id}>{tr(c.name)}</option>)}
            </select>
            <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Від дати" />
            <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="До дати" />
          </div>
          <div className="tablewrap">
            <table className="atable">
              <thead><tr>
                <th><input type="checkbox" aria-label="Позначити всі" checked={list.length > 0 && checked.length === list.length} onChange={(e) => setChecked(e.target.checked ? list.map((o) => o.id) : [])} /></th>
                <th>Код</th><th><button type="button" onClick={() => setAsc(!asc)}>Дата {asc ? '↑' : '↓'}</button></th><th>Покупець</th><th>Доставка</th><th>Шт.</th><th>Сума</th><th>Статус</th>
              </tr></thead>
              <tbody>
                {list.map((o) => (
                  <tr key={o.id} className={`click${o.id === sel ? ' sel' : ''}`} onClick={() => setSel(o.id)}>
                    <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={checked.includes(o.id)} onChange={(e) => setChecked(e.target.checked ? [...checked, o.id] : checked.filter((x) => x !== o.id))} /></td>
                    <td className="code">{o.code}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{o.created_at.slice(0, 16)}</td>
                    <td>{o.name}</td>
                    <td>{o.delivery.type === 'ua' ? `${o.delivery.city} · НП` : `${o.delivery.city} · ${o.delivery.country}`}</td>
                    <td>{o.items.reduce((s, i) => s + i.qty, 0)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}><b>{money(o.total)}</b></td>
                    <td><span className={`badge b-${o.status}`}>{STATUS[o.status]}</span></td>
                  </tr>
                ))}
                {!list.length && <tr><td colSpan="8" className="muted">Замовлень не знайдено.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="filters" style={{ marginTop: '.6rem' }}>
            <span className="muted">Позначено: {checked.length}</span>
            <select className="input input--sm" value="" disabled={!checked.length} onChange={(e) => bulk(e.target.value)}>
              <option value="">Змінити статус для позначених…</option>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>
        {current ? <OrderDetail order={current} toast={toast} onSaved={(deleted) => { if (deleted) setSel(null); reload() }} /> : <aside className="acard muted">Оберіть замовлення, щоб побачити деталі.</aside>}
      </div>
    </>
  )
}

function Settings({ toast }) {
  const [emails, setEmails] = useState('')
  const [contact, setContact] = useState('')
  const [enabled, setEnabled] = useState(null)
  const [game, setGame] = useState(null)
  useEffect(() => {
    api('settings')
      .then((s) => { setEmails(s.notify_emails.join('\n')); setContact((s.contact_emails || []).join('\n')); setEnabled(s.merch_enabled); setGame(s.game_enabled) })
      .catch((e) => toast(e.message, true))
  }, [toast])
  const toggle = async (v) => {
    try {
      await api('settings', { method: 'PUT', body: { merch_enabled: v } })
      setEnabled(v)
      toast(v ? 'Мерч увімкнено на сайті' : 'Мерч вимкнено на сайті')
    } catch (e) {
      toast(e.message, true)
    }
  }
  const toggleGame = async (v) => {
    try {
      await api('settings', { method: 'PUT', body: { game_enabled: v } })
      setGame(v)
      toast(v ? 'Гру увімкнено на сайті' : 'Гру вимкнено на сайті')
    } catch (e) {
      toast(e.message, true)
    }
  }
  const save = async () => {
    try {
      await api('settings', { method: 'PUT', body: { notify_emails: emails, contact_emails: contact } })
      toast('Збережено')
    } catch (e) {
      toast(e.data?.emails ? `Неправильні адреси: ${e.data.emails.join(', ')}` : e.message, true)
    }
  }
  return (
    <>
      <div className="topbar"><h1>Налаштування</h1></div>
      <div className="acard" style={{ maxWidth: 560, marginBottom: 16 }}>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 600, cursor: 'pointer' }}>
          <input type="checkbox" checked={!!enabled} disabled={enabled === null} onChange={(e) => toggle(e.target.checked)} style={{ width: 20, height: 20 }} />
          Мерч на сайті {enabled === null ? '' : enabled ? '— увімкнено' : '— вимкнено'}
        </label>
        <div className="hint" style={{ marginTop: 8 }}>
          Коли вимкнено, відвідувачі не бачать пункту «Мерч», кошика й блоку на головній, а нові замовлення не приймаються. Адмінка й наявні замовлення працюють як завжди. Зміна видна на сайті протягом ~1 хвилини.
        </div>
      </div>
      <div className="acard" style={{ maxWidth: 560, marginBottom: 16 }}>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 600, cursor: 'pointer' }}>
          <input type="checkbox" checked={!!game} disabled={game === null} onChange={(e) => toggleGame(e.target.checked)} style={{ width: 20, height: 20 }} />
          Гра «DragonLab FPV simulator» на сайті {game === null ? '' : game ? '— увімкнено' : '— вимкнено'}
        </label>
        <div className="hint" style={{ marginTop: 8 }}>
          Коли вимкнено, на головній немає кнопки «Грати», а сторінка гри показує, що гра тимчасово недоступна. Зміна видна на сайті протягом ~1 хвилини.
        </div>
      </div>
      <div className="acard" style={{ maxWidth: 560 }}>
        <div className="field">
          <label>E-mail для сповіщень про нові замовлення (по одному в рядку)</label>
          <textarea className="input" rows="4" value={emails} onChange={(e) => setEmails(e.target.value)} />
        </div>
        <div className="field">
          <label>E-mail для повідомлень з форми «Зв'язатися» (по одному в рядку)</label>
          <textarea className="input" rows="3" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Порожньо — ті самі адреси, що й для замовлень" />
          <div className="hint">Лист надсилається через Resend. Якщо ключ RESEND_API_KEY не налаштований, замовлення зберігаються, але листи не йдуть.</div>
        </div>
        <button type="button" className="btn" onClick={save}>Зберегти</button>
      </div>
    </>
  )
}

const TABS = [['items', 'Речі'], ['collections', 'Колекції'], ['top', 'Топ-5 на головній'], ['orders', 'Замовлення'], ['settings', 'Налаштування']]

export default function Admin() {
  const [tab, setTab] = useState(() => (window.location.hash.slice(1) || 'items'))
  useEffect(() => {
    const onHash = () => setTab(window.location.hash.slice(1) || 'items')
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const [me, setMe] = useState(null)
  const [data, setData] = useState(null)
  const [orders, setOrders] = useState([])
  const [msg, setMsg] = useState(null)
  const toast = useCallback((text, bad = false) => {
    setMsg({ text, bad })
    setTimeout(() => setMsg(null), 3500)
  }, [])
  const reload = useCallback(async () => {
    try {
      const [items, collections, top, ord] = await Promise.all([api('items'), api('collections'), api('top'), api('orders')])
      setData({ items, collections, top })
      setOrders(ord)
    } catch (e) {
      toast(e.message, true)
    }
  }, [toast])
  useEffect(() => {
    api('me').then((m) => { setMe(m); reload() }).catch((e) => setMe({ error: e.status || 'network' }))
  }, [reload])
  useEffect(() => { window.location.hash = tab }, [tab])

  if (!me) return <p className="denied">Завантаження…</p>
  if (me.error) {
    return (
      <div className="denied">
        <h1>Немає доступу</h1>
        <p className="muted">{me.error === 403 ? 'Ваш e-mail не в списку адміністраторів (ADMIN_EMAILS).' : 'Адмінка працює лише на Cloudflare Pages (з API і Cloudflare Access).'}</p>
        <a href="/">← На сайт</a>
      </div>
    )
  }
  const newCount = orders.filter((o) => o.status === 'new').length
  return (
    <div className="admin">
      <nav className="side" aria-label="Розділи адмінки">
        <div className="side__logo"><img src={logo} alt="" /><span>Адмінка</span></div>
        <h4>Мерч</h4>
        {TABS.map(([k, label]) => (
          <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {label}{k === 'orders' && newCount > 0 && <span className="cnt">{newCount}</span>}
          </button>
        ))}
        <h4>Сайт</h4>
        <a href="/#/merch" target="_blank" rel="noopener">Переглянути сайт ↗</a>
        <p className="muted" style={{ padding: '0 .8rem', fontSize: '.72rem', opacity: .7 }}>{me.email}</p>
      </nav>
      <main className="amain">
        {!data ? <p>Завантаження…</p> : (
          <>
            {tab === 'items' && <Items data={data} reload={reload} toast={toast} />}
            {tab === 'collections' && <Collections data={data} reload={reload} toast={toast} />}
            {tab === 'top' && <Top data={data} reload={reload} toast={toast} />}
            {tab === 'orders' && <Orders orders={orders} collections={data.collections} reload={reload} toast={toast} />}
            {tab === 'settings' && <Settings toast={toast} />}
          </>
        )}
      </main>
      {msg && <div className={`toast${msg.bad ? ' toast--bad' : ''}`} role="status">{msg.text}</div>}
    </div>
  )
}
