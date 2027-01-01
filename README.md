# fadhil.dev — Fadhil Akbar Cariearsa

Official Cloudflare Pages frontend and edge backend proxy for **Fadhil Akbar Cariearsa** (`https://fadhil.dev`), synced cleanly as of **January 1, 2027**.

## Architecture (Hybrid Static Edge + VPS Backend)

- **Cloudflare Pages Static CDN (`public/` → `dist/`)**
  - Portfolio root (`/`), SEO Inspector UI (`/seo`), error page (`404.html`), PWA assets, service worker (`sw.js`), OpenGraph previews, and all 2026 showroom visual assets (`/2026/assets/*`, `/2026/game/assets/*`, `/2026/character/assets/*`).
  - Zero-dependency static build (`npm run build` copies `public/` directly into `dist/` with integrity checks).
  - Hardened edge headers (`_headers`), canonical redirects (`_redirects`), and minimal function routing (`_routes.json`, 58 rules — well under Cloudflare Pages' 100-rule limit).
- **VPS Backend Only (`functions/[[path]].js`)**
  - Streams dynamic routes, APIs, SSE streams (`/console`, `/server/3070`, `/seo/api/*`, `/api/*`, `/carimusic`, `/carivideo`, `/ecoworld`, `/roblox`, `/animax`, `/cards`, `/techgame`, `/conglomerate`, `/2026` pages, `/admin/miyamura`, `/chat`, `/scrapper`, `/autonomous`, `/lite`, `/discordmobile`) to `env.VPS_ORIGIN`.
  - Enforces loop protection (`X-Izumi-Edge-Hop`), `Location` & `Set-Cookie` domain rewriting to `fadhil.dev`, Range/SSE streaming passthrough, and private-route cache/robots hardening.

## Cloudflare Pages Build Settings

| Setting | Value |
| --- | --- |
| Framework preset | `None` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node version | `22` (`.nvmrc`) |
| Production branch | `main` |

## Environment Variables (Cloudflare Pages Dashboard)

- `PUBLIC_DOMAIN` = `fadhil.dev`
- `SITE_OWNER` = `Fadhil Akbar Cariearsa`
- `VPS_ORIGIN` = `https://cariearsa.my.id` *(temporary origin before DNS cutover)*

### Final Cutover to `fadhil.dev`

1. Create a **DNS-only (grey cloud)** `A` record `origin.fadhil.dev` pointing to your VPS IP with valid TLS.
2. In Cloudflare Pages → **Settings → Environment Variables**, update `VPS_ORIGIN` to `https://origin.fadhil.dev`.
3. Attach `fadhil.dev` (and redirect `www.fadhil.dev` → `fadhil.dev`) in Cloudflare Pages → **Custom domains**.

## Verification Commands

```bash
npm run build   # Build clean dist/ output + run integrity checks
npm run verify  # Validate configs, JSON/XML, branding, sizes, and proxy syntax
npm test        # Run automated Node unit tests
```
