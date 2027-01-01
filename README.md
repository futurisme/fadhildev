# fadhil.dev — Fadhil Akbar Cariearsa

Official Cloudflare Workers Static Assets frontend and edge backend proxy for **Fadhil Akbar Cariearsa** (`https://fadhil.dev`), synced cleanly as of **January 1, 2027**.

## Architecture (Static Edge CDN + VPS Backend)

- **Cloudflare Static Assets (`public/` → `dist/`)**
  - Portfolio root (`/`), SEO Inspector UI (`/seo`), error page (`404.html`), PWA assets, service worker (`sw.js`), OpenGraph previews, and all 2026 showroom visual assets (`/2026/assets/*`, `/2026/game/assets/*`, `/2026/character/assets/*`).
  - Zero-dependency static build (`npm run build` copies `public/` directly into `dist/`).
  - Hardened `_headers`, canonical `_redirects`, and `.assetsignore` (excludes Pages-only `_routes.json` on Workers deploy).
- **VPS Backend Proxy (`src/worker.js` → `src/proxy.js`)**
  - Uses `[assets].run_worker_first` (58 rules — well under Cloudflare's 100-rule limit) so static files stay free and fast at the edge while dynamic routes (`/api/*`, `/seo/api/*`, `/console*`, `/server/3070*`, `/carimusic*`, `/carivideo*`, `/2026*` pages, `/ecoworld*`, `/roblox*`, `/animax*`, `/cards*`, `/techgame*`, `/conglomerate*`, `/admin*`, `/chat*`, `/scrapper*`, `/autonomous*`, `/lite*`, `/discordmobile*`) proxy cleanly to `env.VPS_ORIGIN`.
  - Also re-exported from `functions/[[path]].js` for optional Cloudflare Pages compatibility.

## Cloudflare Workers Build Settings

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Node version | `22` (`.nvmrc`) |
| Production branch | `main` |

## Variables & Secrets (Cloudflare Dashboard)

- `PUBLIC_DOMAIN` = `fadhil.dev`
- `SITE_OWNER` = `Fadhil Akbar Cariearsa`
- `VPS_ORIGIN` = `https://cariearsa.my.id` *(temporary origin before DNS cutover; switch to DNS-only `https://origin.fadhil.dev` after moving DNS to Cloudflare)*

## Verification Commands

```bash
npm run build   # Build clean dist/ output + enforce Cloudflare limits
npm run verify  # Validate wrangler.toml, _headers, _routes.json, XML, and zero leaks
npm test        # Run automated Node unit tests
```

## Copyright & License

**Copyright © 2027 Fadhil Akbar Cariearsa. All Rights Reserved.** (`UNLICENSED` / `LicenseRef-Proprietary`)

No license is granted. Unauthorized use, copying, modification, redistribution, or derivative works of any file, code, icon, banner, or asset in this repository are strictly prohibited without prior written consent. See [LICENSE](./LICENSE), [COPYRIGHT.md](./COPYRIGHT.md), and [NOTICE](./NOTICE).
