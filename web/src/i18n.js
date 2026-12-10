import { createContext, useContext } from 'react'
import siteUk from './content/site.uk.json'
import siteEn from './content/site.en.json'
import sitePl from './content/site.pl.json'
import siteDe from './content/site.de.json'
import siteGa from './content/site.ga.json'
import ui from './content/ui.json'
import newsI18n from './content/news.i18n.json'

// Ukrainian is the default and the source language for news (news.json).
export const LANGS = ['uk', 'en', 'pl', 'de', 'ga']
export const LANG_LABELS = { uk: 'UA', en: 'EN', pl: 'PL', de: 'DE', ga: 'GA' }
export const LANG_NAMES = { uk: 'Українська', en: 'English', pl: 'Polski', de: 'Deutsch', ga: 'Gaeilge' }
const LOCALES = { uk: 'uk-UA', en: 'en-GB', pl: 'pl-PL', de: 'de-DE', ga: 'ga-IE' }
const SITE = { uk: siteUk, en: siteEn, pl: sitePl, de: siteDe, ga: siteGa }
const STORAGE_KEY = 'lang'

const normalize = (value) => {
  const code = String(value || '').toLowerCase()
  if (code === 'ua') return 'uk'
  return LANGS.includes(code) ? code : null
}

// Browser language: uk/ru/be -> uk, pl -> pl, de -> de, ga -> ga (en-IE stays en), everything else -> en.
function fromBrowser() {
  const nav = typeof navigator !== 'undefined' ? navigator : {}
  const list = nav.languages && nav.languages.length ? nav.languages : [nav.language || '']
  for (const tag of list) {
    const base = String(tag).toLowerCase().split('-')[0]
    if (base === 'uk' || base === 'ru' || base === 'be') return 'uk'
    if (base === 'pl' || base === 'de' || base === 'ga') return base
    if (base === 'en') return 'en'
  }
  return 'en'
}

function readStored() {
  try {
    return normalize(window.localStorage.getItem(STORAGE_KEY))
  } catch {
    return null
  }
}

export function saveLang(lang) {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang)
  } catch {
    // storage may be unavailable (private mode); the choice just won't persist
  }
}

// Priority: ?lang= in the URL (saved) > saved manual choice > browser language.
export function detectLang() {
  const fromUrl = normalize(new URLSearchParams(window.location.search).get('lang'))
  if (fromUrl) {
    saveLang(fromUrl)
    return fromUrl
  }
  return readStored() || fromBrowser()
}

// Keep an existing ?lang= in sync so a reload doesn't revert a manual switch.
export function syncUrl(lang) {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('lang')) return
  url.searchParams.set('lang', lang)
  window.history.replaceState(window.history.state, '', url)
}

export function applyDocumentLang(lang) {
  const t = ui[lang]
  document.documentElement.lang = lang
  document.title = t.metaTitle
  const meta = document.querySelector('meta[name="description"]')
  if (meta) meta.setAttribute('content', t.metaDescription)
}

export function getStrings(lang) {
  return {
    t: ui[lang],
    site: SITE[lang],
    fmtDate: (d) =>
      // parse YYYY-MM-DD as local date so time zones west of UTC don't show the previous day
      new Date(`${d}T00:00:00`).toLocaleDateString(LOCALES[lang], { day: 'numeric', month: 'long', year: 'numeric' }),
  }
}

// News translations live in news.i18n.json; missing ones fall back to Ukrainian.
export function localizeNews(item, lang) {
  const tr = lang !== 'uk' && newsI18n[item.id] ? newsI18n[item.id][lang] : null
  if (tr && tr.title && tr.text) return { ...item, title: tr.title, text: tr.text, lang }
  return { ...item, lang: 'uk' }
}

export const LangContext = createContext(null)
export const useLang = () => useContext(LangContext)
