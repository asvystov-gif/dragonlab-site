# Хостинг і домен

## Хостинг: GitHub Pages (безкоштовно)
- Репозиторій публічний, деплой — GitHub Actions (`.github/workflows/deploy.yml`) при кожному push у `main`.
- Тимчасова адреса: `https://asvystov-gif.github.io/dragonlab-site/`
- Безкоштовний HTTPS, CDN, без обмежень на трафік для сайту-візитки (м'який ліміт 100 ГБ/міс.).
- Альтернативи (теж безкоштовні): Cloudflare Pages, Netlify, Vercel.

## Домен dragonlab.org.ua
Станом на 09.12.2026 `dragonlab.org.ua`, `dragonlab.com.ua` і `dragonlab.ua` не мають DNS-записів — найімовірніше, вільні (перевірити у реєстратора).

Домен **не безкоштовний**: `.org.ua` реєструється через акредитованого реєстратора (наприклад, NIC.UA, Imena.ua, Hostmaster), оплата щорічна. Ціну перевірити у реєстратора.

### Підключення після купівлі
1. У DNS реєстратора:
   - `A` для `dragonlab.org.ua` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `CNAME` для `www` → `asvystov-gif.github.io`
2. У репозиторії: Settings → Pages → Custom domain: `www.dragonlab.org.ua`, увімкнути «Enforce HTTPS».
3. Додати файл `web/public/CNAME` з рядком `www.dragonlab.org.ua`.
4. У `.github/workflows/deploy.yml` змінити `BASE_PATH` на `/`.
