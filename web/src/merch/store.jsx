import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

// Merch catalog (from /api/catalog) + cart (localStorage) + hash route.
// On hosts without the API (GitHub Pages) `available` stays false and the whole merch UI is hidden.

const CART_KEY = 'merch-cart'
const ORDER_KEY = 'merch-last-order'

export const tr = (obj, lang) => (obj && (obj[lang] || obj.uk)) || ''
export const trLang = (obj, lang) => (obj && obj[lang] ? lang : 'uk')
export const money = (n) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₴`
export const imgUrl = (id) => `/api/img/${id}`

// "{n} pcs" style templates; values may be React nodes.
export function fmt(str, vars) {
  return String(str)
    .split(/(\{\w+\})/)
    .map((part, i) => {
      const m = part.match(/^\{(\w+)\}$/)
      return m && m[1] in vars ? <span key={i}>{vars[m[1]]}</span> : part
    })
}

export const visibleFor = (item, lang) => item.lang === 'any' || item.lang === lang

function readCart() {
  try {
    const v = JSON.parse(window.localStorage.getItem(CART_KEY))
    return Array.isArray(v) ? v.filter((l) => l && Number.isInteger(l.id) && l.qty > 0) : []
  } catch {
    return []
  }
}

export function saveOrder(order) {
  try {
    window.sessionStorage.setItem(ORDER_KEY, JSON.stringify(order))
  } catch {
    /* ignore */
  }
}
export function readOrder() {
  try {
    return JSON.parse(window.sessionStorage.getItem(ORDER_KEY))
  } catch {
    return null
  }
}

export function useHashRoute() {
  const get = () => (window.location.hash.startsWith('#/') ? window.location.hash.slice(1) : '')
  const [route, setRoute] = useState(get)
  useEffect(() => {
    const on = () => setRoute(get())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export const MerchContext = createContext(null)
export const useMerch = () => useContext(MerchContext)

export function useMerchStore() {
  const [catalog, setCatalog] = useState(null)
  const [cart, setCart] = useState(readCart)

  useEffect(() => {
    let alive = true
    fetch('/api/catalog', { headers: { accept: 'application/json' } })
      .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null))
      .then((d) => alive && setCatalog(d && d.enabled !== false && Array.isArray(d.items) ? d : false))
      .catch(() => alive && setCatalog(false))
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_KEY, JSON.stringify(cart))
    } catch {
      /* storage unavailable */
    }
  }, [cart])

  const byId = useMemo(() => new Map((catalog ? catalog.items : []).map((i) => [i.id, i])), [catalog])
  const collById = useMemo(() => new Map((catalog ? catalog.collections : []).map((c) => [c.id, c])), [catalog])

  // cart lines joined with current catalog data; items that disappeared are dropped
  const lines = useMemo(
    () => cart.map((l) => ({ ...l, item: byId.get(l.id) })).filter((l) => l.item),
    [cart, byId],
  )

  const same = (a, id, variant) => a.id === id && (a.variant || '') === (variant || '')
  const add = useCallback((id, variant = '') => {
    setCart((c) =>
      c.some((l) => same(l, id, variant))
        ? c.map((l) => (same(l, id, variant) ? { ...l, qty: Math.min(20, l.qty + 1) } : l))
        : [...c, { id, variant, qty: 1 }],
    )
  }, [])
  const setQty = useCallback((id, variant, qty) => {
    setCart((c) => (qty < 1 ? c.filter((l) => !same(l, id, variant)) : c.map((l) => (same(l, id, variant) ? { ...l, qty: Math.min(20, qty) } : l))))
  }, [])
  const remove = useCallback((id, variant) => setCart((c) => c.filter((l) => !same(l, id, variant))), [])
  const clear = useCallback(() => setCart([]), [])

  const count = lines.reduce((s, l) => s + l.qty, 0)
  const total = lines.reduce((s, l) => s + l.qty * l.item.price, 0)
  const drones = lines.reduce((s, l) => s + l.qty * l.item.drones, 0)

  return {
    available: !!catalog,
    loading: catalog === null,
    catalog,
    byId,
    collById,
    lines,
    count,
    total,
    drones,
    add,
    setQty,
    remove,
    clear,
    inCart: (id, variant = '') => cart.some((l) => same(l, id, variant)),
  }
}
