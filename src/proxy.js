/**
 * Cloudflare Workers — Hybrid Edge Backend Proxy & 2027 WRS Optimizer for https://fadhil.dev
 * SPDX-License-Identifier: LicenseRef-Proprietary
 * Copyright (c) 2027 Fadhil Akbar Cariearsa. All Rights Reserved.
 * Unauthorized use, copying, or modification strictly prohibited.
 *
 * Serves static assets from Workers Static Assets CDN while cleanly proxying dynamic routes,
 * root /autonomous encyclopedia articles, WebSocket upgrades (/ecoworld/ws), SSE streams, and
 * Range media to env.VPS_ORIGIN, with streaming HTMLRewriter enhancements for search & AI indexers.
 */

const DEFAULT_PUBLIC_DOMAIN = "fadhil.dev";
const DEFAULT_VPS_ORIGIN = "https://cariearsa.my.id";
const HOP_HEADER = "X-Izumi-Edge-Hop";
const INDEXABLE_DIRECTIVE = "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1";

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

const KNOWN_ORIGIN_HOSTS = new Set([
  "cariearsa.my.id",
  "www.cariearsa.my.id",
  "server.cariearsa.my.id",
  "origin.fadhil.dev",
]);

const BLOCKED_INTERNAL_EXACT = new Set([
  "/_headers",
  "/_redirects",
  "/_routes.json",
  "/.assetsignore",
  "/.env",
  "/.env.local",
  "/.env.production",
  "/.env.example",
  "/wrangler.toml",
  "/package.json",
  "/package-lock.json",
  "/bun.lock",
  "/LICENSE",
  "/COPYRIGHT.md",
  "/NOTICE",
  "/README.md",
  "/metadata.json",
]);

const BLOCKED_INTERNAL_PREFIXES = ["/.git", "/.github/", "/scripts/", "/tests/", "/src/", "/functions/"];

const HEALTH_PATHS = new Set([
  "/health",
  "/console/health",
  "/server/3070/health",
  "/3070/health",
  "/server/health",
]);

const SERP_META_OVERRIDES = {
  "/chat": {
    title: "IZUMIND-6 Chat — Bilingual Pure-Rust AI | fadhil.dev",
    description:
      "Percakapan AI agentik bilingual ID/EN berbasis 100% Pure-Rust oleh Fadhil Akbar Cariearsa di fadhil.dev/chat.",
  },
  "/lite": {
    title: "IZUMI Lite v2.4.0 — VPS & IP Pacing | fadhil.dev",
    description:
      "Diagnostik basis VPS utama, routing IP, dan pacing engine IZUMI Lite v2.4.0 di fadhil.dev/lite.",
  },
};

const THIN_PAGE_CONTEXT = {
  "/2026/verse": {
    mode: "overlay",
    heading: "CARIEARSA 2026 Verse — 97-Card Kinetic 2027 Formation",
    text:
      "An interactive WebGL and Canvas2D choreographed visual sequence uniting 97 anime, game, and original character banners into a dynamic 2027 constellation that morphs into HAPPY NEW YEAR. Engineered by Fadhil Akbar Cariearsa on Pure-Rust 2024 assets with adaptive camera surf controls and 60fps desktop/mobile scaling.",
    links: [
      { href: "/", label: "Portfolio Home" },
      { href: "/2026", label: "2026 Flashback" },
      { href: "/2026/v2", label: "Showroom v2" },
      { href: "/2026/apk", label: "Android APK" },
    ],
  },
  "/conglomerate": {
    mode: "card",
    heading: "About IZUMI Global Conglomerate Simulation",
    text:
      "IZUMI Global Conglomerate is a quarterly corporate holding and market expansion simulation running on Pure-Rust state calculations. Players manage capital reserves, enterprise valuation, subsidiary acquisitions, and multi-quarter balance-sheet audits directly from the browser.",
    links: [
      { href: "/", label: "fadhil.dev Home" },
      { href: "/techgame", label: "TechGame Studio" },
      { href: "/ecoworld/", label: "EcoWorld MMO" },
      { href: "/hub", label: "Directory Hub" },
    ],
  },
  "/techgame": {
    mode: "card",
    heading: "About IZUMI TechGame Studio Simulation",
    text:
      "IZUMI TechGame Studio is a turn-based technology and game development studio management simulation powered by Pure-Rust backend logic. Track quarterly cash flow, fan growth, studio reputation, project ratings, and flagship game releases in real time.",
    links: [
      { href: "/", label: "fadhil.dev Home" },
      { href: "/conglomerate", label: "Conglomerate Sim" },
      { href: "/cards", label: "AETHERFALL Cards" },
      { href: "/hub", label: "Directory Hub" },
    ],
  },
  "/server/3070": {
    mode: "footer",
    heading: "RTX 3070 & 17-Core Live Telemetry Node",
    text:
      "Public Cyberpunk Edgerunners live hardware monitor and multi-channel audio stream switcher for the 17-core VPS infrastructure behind fadhil.dev. Displays real-time per-core CPU load, memory pressure, mute/deafen audio deck controls, and synchronized media channels with sub-second server-sent telemetry.",
    links: [
      { href: "/", label: "fadhil.dev Home" },
      { href: "/hub", label: "Directory Hub" },
      { href: "/wiki", label: "fadhil.dev Wiki" },
      { href: "/seo", label: "SEO Inspector" },
    ],
  },
  "/ecoworld/": {
    mode: "footer",
    heading: "EcoWorld MMO — Live Economic Exchange & Corporate Engine",
    text:
      "EcoWorld is a persistent multiplayer economic simulation featuring real-time commodity markets, corporate asset building, autonomous AI competitors, and WebSocket-synchronized order books. Build industrial chains, trade resources, and scale holdings against live market dynamics.",
    links: [
      { href: "/", label: "fadhil.dev Home" },
      { href: "/conglomerate", label: "Conglomerate Sim" },
      { href: "/techgame", label: "TechGame Studio" },
      { href: "/hub", label: "Directory Hub" },
    ],
  },
  "/2026/v2": {
    mode: "footer",
    heading: "CARIEARSA 2026 Anime Showroom v2 (36 Curated Titles)",
    text:
      "Interactive multi-directional visual gallery showcasing 36 curated anime titles from the 2026 season with preloaded adaptive WebP/JPEG framing, timeline sequencing, and offline Android APK parity.",
    links: [
      { href: "/2026", label: "2026 Timeline" },
      { href: "/2026/game", label: "Game Showroom" },
      { href: "/2026/character", label: "Character Gallery" },
      { href: "/2026/verse", label: "2027 Verse" },
    ],
  },
  "/2026/game": {
    mode: "footer",
    heading: "CARIEARSA 2026 Interactive Game Showroom (31 Titles)",
    text:
      "High-frame-rate interactive showroom highlighting 31 selected games from 2026 with synchronized banner choreography, asset buffer preloading, and cross-navigation into the anime and character collections.",
    links: [
      { href: "/2026/v2", label: "Anime Showroom" },
      { href: "/2026/character", label: "Character Gallery" },
      { href: "/2026/verse", label: "2027 Verse" },
      { href: "/2026/apk", label: "Android APK" },
    ],
  },
  "/2026/character": {
    mode: "footer",
    heading: "CARIEARSA 2026 Featured Character Gallery (30 Portraits)",
    text:
      "Curated visual index of 30 featured anime and game characters paired with adaptive dark-frame presentation, smooth buffer preloading, and direct links into the complete 2027 Verse finale.",
    links: [
      { href: "/2026/v2", label: "Anime Showroom" },
      { href: "/2026/game", label: "Game Showroom" },
      { href: "/2026/verse", label: "2027 Verse" },
      { href: "/", label: "fadhil.dev Home" },
    ],
  },
};

export function normalizeOrigin(rawOrigin) {
  const candidate = String(rawOrigin || DEFAULT_VPS_ORIGIN).trim().replace(/\/+$/, "");
  const parsed = new URL(candidate);
  const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(isLocal && parsed.protocol === "http:")) {
    throw new Error("VPS_ORIGIN must use https://");
  }
  return parsed;
}

export function isBlockedInternalPath(pathname) {
  if (BLOCKED_INTERNAL_EXACT.has(pathname)) return true;
  return BLOCKED_INTERNAL_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));
}

export function isPrivatePath(pathname) {
  return (
    pathname === "/console" ||
    pathname.startsWith("/console/") ||
    pathname === "/carimusic" ||
    pathname.startsWith("/carimusic/") ||
    pathname === "/carivideo" ||
    pathname.startsWith("/carivideo/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/seo/api/") ||
    pathname.startsWith("/server/3070/api/") ||
    pathname.startsWith("/discordmobile/api/") ||
    pathname.startsWith("/lite/api/")
  );
}

export function getCanonicalRedirect(url) {
  const p = url.pathname;
  const qs = url.search;

  // Legacy /fadhil/* & static root consolidations
  if (p === "/fadhil.svg" || p === "/fadhil/fadhil.svg") {
    return { status: 301, location: `/favicon.svg${qs}` };
  }
  if (p.startsWith("/fadhil/assets/")) {
    return { status: 301, location: `/assets/${p.slice(15)}${qs}` };
  }
  if (p.startsWith("/fadhil/app/")) {
    return { status: 301, location: `/app/${p.slice(12)}${qs}` };
  }
  if (
    p === "/fadhil/favicon.svg" ||
    p === "/fadhil/favicon.ico" ||
    p === "/fadhil/apple-touch-icon.png" ||
    p === "/fadhil/site.webmanifest" ||
    p === "/fadhil/fadhil-512x512.png"
  ) {
    return { status: 301, location: `${p.slice(7)}${qs}` };
  }
  if (
    p === "/index.html" ||
    p === "/fadhil" ||
    p === "/fadhil/" ||
    p === "/fadhil/index.html" ||
    p === "/fadhil/mobile" ||
    p === "/fadhil/mobile/" ||
    p === "/en" || p.startsWith("/en/") ||
    p === "/id" || p.startsWith("/id/") ||
    p === "/jp" || p.startsWith("/jp/") ||
    p === "/mobile" || p.startsWith("/mobile/")
  ) {
    return { status: 301, location: `/${qs}` };
  }
  if (p === "/tools/seo-inspector" || p === "/tools/seo-inspector.html" || p === "/seo-inspector" || p === "/seo/" || p === "/seo/index.html") {
    return { status: 301, location: `/seo${qs}` };
  }
  if (
    p === "/shareideas" || p.startsWith("/shareideas/") ||
    p === "/mindmapmaker" || p.startsWith("/mindmapmaker/") ||
    p === "/Flag-Maker" || p.startsWith("/Flag-Maker/") ||
    p === "/wikipediaindonesia" || p.startsWith("/wikipediaindonesia/") ||
    p === "/cloud" || p.startsWith("/cloud/")
  ) {
    return { status: 302, location: `/${qs}` };
  }

  // Canonical service & sitemap routes
  if (p === "/sitemap-autonomous.xml" || p === "/sitemap-autonomous.xml/") return { status: 301, location: `/sitemap-wiki.xml${qs}` };
  if (p === "/autonomous" || p === "/autonomous/") return { status: 301, location: `/wiki${qs}` };
  if (p.startsWith("/autonomous/")) return { status: 301, location: `/wiki/${p.slice(12).replace(/\/+$/, "")}${qs}` };
  if (p === "/wiki/") return { status: 301, location: `/wiki${qs}` };
  if (p === "/ecoworld") return { status: 301, location: `/ecoworld/${qs}` };
  if (
    p === "/3070" || p === "/3070/" ||
    p === "/server" || p === "/server/" ||
    p === "/remote" || p === "/remote/"
  ) {
    return { status: 301, location: `/server/3070${qs}` };
  }
  if (p.startsWith("/3070/")) {
    return { status: 301, location: `/server/3070/${p.slice(6)}${qs}` };
  }
  if (p.startsWith("/remote/")) {
    return { status: 301, location: `/server/3070/${p.slice(8)}${qs}` };
  }
  if (p === "/portal" || p === "/portal/") {
    return { status: 302, location: `/console${qs}` };
  }

  // Canonical subpath /index.html consolidation (keeps /ecoworld/ canonical)
  if (p.length > 11 && p.endsWith("/index.html") && !p.includes("/api/")) {
    const base = p.slice(0, -11) || "/";
    if (base === "/ecoworld") {
      return { status: 301, location: `/ecoworld/${qs}` };
    }
    if (!p.startsWith("/ecoworld/")) {
      return { status: 301, location: `${base}${qs}` };
    }
  }

  // Universal trailing-slash cleanup for non-root, non-API routes (keeps /ecoworld/ canonical)
  if (
    p.length > 1 &&
    p.endsWith("/") &&
    p !== "/ecoworld/" &&
    !p.startsWith("/ecoworld/assets/") &&
    !p.includes("/api/")
  ) {
    return { status: 301, location: `${p.replace(/\/+$/, "") || "/"}${qs}` };
  }

  return null;
}

export function rewriteLocation(locationValue, originHost, publicDomain) {
  try {
    const locUrl = new URL(locationValue, `https://${publicDomain}`);
    const host = locUrl.hostname.toLowerCase();
    if (host === originHost.toLowerCase() || KNOWN_ORIGIN_HOSTS.has(host)) {
      locUrl.protocol = "https:";
      locUrl.hostname = publicDomain;
      locUrl.port = "";
      return locUrl.toString();
    }
    return locationValue;
  } catch {
    return locationValue;
  }
}

export function rewriteSetCookie(cookieValue, originHost, publicDomain) {
  const escapedOrigin = originHost.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const domainPattern = new RegExp(`;\\s*Domain=\\.?${escapedOrigin}(?=;|$)`, "ig");
  let updated = cookieValue.replace(domainPattern, `; Domain=${publicDomain}`);
  updated = updated.replace(/;\s*Domain=\.?cariearsa\.my\.id(?=;|$)/ig, `; Domain=${publicDomain}`);
  return updated;
}

export function upgradeCspHeader(rawCsp) {
  if (!rawCsp) {
    return "object-src 'none'; base-uri 'self'; frame-ancestors 'self'";
  }
  let csp = String(rawCsp);
  const insightsScript = "https://static.cloudflareinsights.com";
  const insightsConnect = "https://cloudflareinsights.com";

  if (/script-src\s+[^;]+/i.test(csp) && !csp.includes(insightsScript)) {
    csp = csp.replace(/(script-src\s+[^;]+)/i, `$1 ${insightsScript}`);
  }
  if (/connect-src\s+[^;]+/i.test(csp) && !csp.includes(insightsConnect)) {
    csp = csp.replace(/(connect-src\s+[^;]+)/i, `$1 ${insightsConnect}`);
  }
  return csp;
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeCloseWs(ws, code, reason) {
  try {
    if (code === 1000 || (typeof code === "number" && code >= 3000 && code <= 4999)) {
      ws.close(code, typeof reason === "string" ? reason.slice(0, 120) : "");
    } else {
      ws.close();
    }
  } catch {
    // Ignore close races
  }
}

async function handleWebSocketProxy(request, targetUrl, originUrl, publicDomain) {
  // Cloudflare Workers fetch() requires https:// (or http://) with Upgrade: websocket header
  const wsTarget = new URL(targetUrl);
  wsTarget.protocol = originUrl.protocol === "http:" ? "http:" : "https:";

  const wsHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    const lower = key.toLowerCase();
    if (lower === "host" || (lower.startsWith("cf-") && lower !== "cf-connecting-ip")) continue;
    wsHeaders.append(key, value);
  }
  const clientIp = request.headers.get("CF-Connecting-IP") || "";
  wsHeaders.set(HOP_HEADER, "1");
  wsHeaders.set("X-Forwarded-Host", publicDomain);
  wsHeaders.set("X-Forwarded-Proto", "https");
  if (clientIp) wsHeaders.set("X-Real-IP", clientIp);
  wsHeaders.set("Upgrade", "websocket");

  const upstreamWsRes = await fetch(wsTarget.toString(), {
    headers: wsHeaders,
    redirect: "manual",
  });

  if (upstreamWsRes.webSocket && typeof WebSocketPair !== "undefined") {
    const originWs = upstreamWsRes.webSocket;
    originWs.accept();

    const pair = new WebSocketPair();
    const clientWs = pair[0];
    const serverWs = pair[1];
    serverWs.accept();

    serverWs.addEventListener("message", (ev) => {
      try {
        originWs.send(ev.data);
      } catch {
        safeCloseWs(originWs, 1011, "Upstream send error");
      }
    });
    originWs.addEventListener("message", (ev) => {
      try {
        serverWs.send(ev.data);
      } catch {
        safeCloseWs(serverWs, 1011, "Client send error");
      }
    });
    serverWs.addEventListener("close", (ev) => safeCloseWs(originWs, ev.code, ev.reason));
    originWs.addEventListener("close", (ev) => safeCloseWs(serverWs, ev.code, ev.reason));
    serverWs.addEventListener("error", () => safeCloseWs(originWs, 1011, "Edge socket error"));
    originWs.addEventListener("error", () => safeCloseWs(serverWs, 1011, "Origin socket error"));

    return new Response(null, {
      status: 101,
      webSocket: clientWs,
    });
  }

  return upstreamWsRes;
}

function buildContextHtml(ctx) {
  const navLinks = ctx.links
    .map(
      (l) =>
        `<a href="${escapeHtml(l.href)}" style="color:#00f0ff;text-decoration:none;border:1px solid rgba(0,240,255,0.28);padding:5px 10px;font-size:12px;font-weight:600">${escapeHtml(l.label)}</a>`
    )
    .join(" ");

  if (ctx.mode === "overlay") {
    return `
<aside data-izumi-summary="1" aria-label="${escapeHtml(ctx.heading)}" style="position:fixed;left:12px;bottom:12px;z-index:20;max-width:440px;font-family:system-ui,-apple-system,sans-serif">
  <details style="background:rgba(8,10,18,0.88);border:1px solid rgba(0,240,255,0.3);color:#e2e8f0;padding:8px 12px;backdrop-filter:blur(6px)">
    <summary style="cursor:pointer;font-size:12px;font-weight:700;letter-spacing:0.04em;color:#fcee0a">${escapeHtml(ctx.heading)}</summary>
    <p style="margin:8px 0 10px;font-size:12px;line-height:1.5;color:#cbd5e1">${escapeHtml(ctx.text)}</p>
    <nav aria-label="Related showrooms" style="display:flex;flex-wrap:wrap;gap:6px">${navLinks}</nav>
  </details>
</aside>
<noscript><section style="padding:16px;background:#08090c;color:#e2e8f0;font-family:system-ui,sans-serif"><h2>${escapeHtml(ctx.heading)}</h2><p>${escapeHtml(ctx.text)}</p></section></noscript>`;
  }

  return `
<section data-izumi-summary="1" aria-label="${escapeHtml(ctx.heading)}" style="margin:18px auto 0;max-width:960px;padding:16px 18px;border:1px solid rgba(255,255,255,0.12);background:rgba(15,17,24,0.92);color:#cbd5e1;font-family:system-ui,-apple-system,sans-serif">
  <h2 style="margin:0 0 8px;font-size:14px;letter-spacing:0.04em;color:#fcee0a">${escapeHtml(ctx.heading)}</h2>
  <p style="margin:0 0 12px;font-size:13px;line-height:1.55;color:#cbd5e1">${escapeHtml(ctx.text)}</p>
  <nav aria-label="Platform links" style="display:flex;flex-wrap:wrap;gap:8px">${navLinks}</nav>
</section>
<noscript><p style="padding:12px;color:#cbd5e1;background:#08090c">${escapeHtml(ctx.heading)}: ${escapeHtml(ctx.text)}</p></noscript>`;
}

function enhanceDynamicHtml(response, pathname, publicDomain) {
  if (typeof HTMLRewriter === "undefined") {
    return response;
  }

  const serpOverride = SERP_META_OVERRIDES[pathname] || null;
  const thinContext = THIN_PAGE_CONTEXT[pathname] || null;
  const needApkOgFix = pathname === "/2026/apk";

  let metaDesc = "";
  let pageTitle = "";
  let hasOgDesc = false;
  let hasTwDesc = false;
  let hasJsonLd = false;
  let isArticlePage = false;

  const rewriter = new HTMLRewriter()
    .on("a[href]", {
      element(el) {
        const href = el.getAttribute("href");
        if (href === "/ecoworld") {
          el.setAttribute("href", "/ecoworld/");
        } else if (href === "/3070") {
          el.setAttribute("href", "/server/3070");
        }
      },
    })
    .on("title", {
      text(chunk) {
        pageTitle += chunk.text;
      },
      element(el) {
        if (serpOverride?.title) {
          el.setInnerContent(serpOverride.title);
        }
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        metaDesc = el.getAttribute("content") || "";
        if (serpOverride?.description) {
          el.setAttribute("content", serpOverride.description);
        }
      },
    })
    .on('meta[property="og:type"]', {
      element(el) {
        if ((el.getAttribute("content") || "").toLowerCase() === "article") {
          isArticlePage = true;
        }
      },
    })
    .on('meta[property="og:description"]', {
      element() {
        hasOgDesc = true;
      },
    })
    .on('meta[name="twitter:description"]', {
      element() {
        hasTwDesc = true;
      },
    })
    .on('script[type="application/ld+json"]', {
      element() {
        hasJsonLd = true;
      },
    })
    .on("head", {
      element(el) {
        el.onEndTag((endTag) => {
          const snippets = [];
          const resolvedDesc =
            metaDesc ||
            "CARIEARSA 2026 Native Android APK with Vulkan & OpenGL ES 3.0 showroom at fadhil.dev/2026/apk.";
          if (needApkOgFix || (isArticlePage && !hasOgDesc && metaDesc)) {
            if (!hasOgDesc) {
              snippets.push(`<meta property="og:description" content="${escapeHtml(resolvedDesc)}">`);
            }
            if (!hasTwDesc) {
              snippets.push(`<meta name="twitter:description" content="${escapeHtml(resolvedDesc)}">`);
            }
          }
          if (isArticlePage && !hasJsonLd) {
            const cleanTitle = (pageTitle || pathname.replace(/^\/wiki\//, "").slice(1)).replace(/\s+—\s+(?:IZUMIND-3|fadhil\.dev\s+Wiki).*$/i, "").trim();
            const canonicalUrl = `https://${publicDomain}${pathname}`;
            const jsonLd = {
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Article",
                  "@id": `${canonicalUrl}#article`,
                  headline: cleanTitle || "Knowledge Article",
                  name: cleanTitle || "Knowledge Article",
                  description: resolvedDesc.slice(0, 220),
                  url: canonicalUrl,
                  mainEntityOfPage: canonicalUrl,
                  dateModified: "2027-01-02T00:00:00+07:00",
                  author: { "@id": `https://${publicDomain}/#person` },
                  publisher: { "@id": `https://${publicDomain}/#person` },
                  isPartOf: { "@id": `https://${publicDomain}/wiki#collection` },
                },
                {
                  "@type": "BreadcrumbList",
                  itemListElement: [
                    { "@type": "ListItem", position: 1, name: "Fadhil Akbar Cariearsa", item: `https://${publicDomain}/` },
                    { "@type": "ListItem", position: 2, name: "Wiki", item: `https://${publicDomain}/wiki` },
                    { "@type": "ListItem", position: 3, name: cleanTitle || pathname.slice(1), item: canonicalUrl },
                  ],
                },
              ],
            };
            const serialized = JSON.stringify(jsonLd).replace(/</g, "\\u003c");
            snippets.push(`<script type="application/ld+json">${serialized}</script>`);
          }
          if (snippets.length > 0) {
            endTag.before(snippets.join("\n"), { html: true });
          }
        });
      },
    });

  if (thinContext) {
    if (thinContext.mode === "card") {
      rewriter.on("div.wrap", {
        element(el) {
          el.onEndTag((endTag) => {
            endTag.before(buildContextHtml(thinContext), { html: true });
          });
        },
      });
    } else {
      rewriter.on("body", {
        element(el) {
          el.onEndTag((endTag) => {
            endTag.before(buildContextHtml(thinContext), { html: true });
          });
        },
      });
    }
  }

  return rewriter.transform(response);
}

export async function onRequest(context) {
  const { request, env = {} } = context;
  const incomingUrl = new URL(request.url);
  const publicDomain = String(env.PUBLIC_DOMAIN || DEFAULT_PUBLIC_DOMAIN).trim().toLowerCase();

  // Prevent infinite proxy loops if origin misroutes back to edge
  if (request.headers.get(HOP_HEADER) === "1") {
    return new Response(
      JSON.stringify({ ok: false, error: "Proxy loop detected" }),
      {
        status: 508,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      }
    );
  }

  // Strictly block internal deployment config / source files from hitting origin
  if (isBlockedInternalPath(incomingUrl.pathname)) {
    return new Response("Not Found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, follow",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  // Handle canonical edge redirects without consuming a VPS round-trip
  if (request.method === "GET" || request.method === "HEAD") {
    const redirectHit = getCanonicalRedirect(incomingUrl);
    if (redirectHit) {
      return new Response(null, {
        status: redirectHit.status,
        headers: {
          Location: redirectHit.location,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
  }

  let originUrl;
  try {
    originUrl = normalizeOrigin(env.VPS_ORIGIN);
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: "Invalid VPS_ORIGIN configuration" }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const targetUrl = `${originUrl.origin}${incomingUrl.pathname}${incomingUrl.search}`;

  // Handle WebSocket upgrade requests cleanly (e.g., wss://fadhil.dev/ecoworld/ws -> 101)
  if ((request.headers.get("Upgrade") || "").toLowerCase() === "websocket") {
    try {
      return await handleWebSocketProxy(request, targetUrl, originUrl, publicDomain);
    } catch {
      return new Response("WebSocket origin handshake failed", { status: 502 });
    }
  }

  // Build upstream HTTP headers cleanly
  const upstreamHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower)) continue;
    if (lower.startsWith("cf-") && lower !== "cf-connecting-ip") continue;
    upstreamHeaders.append(key, value);
  }

  const clientIp = request.headers.get("CF-Connecting-IP") || "";
  upstreamHeaders.set(HOP_HEADER, "1");
  upstreamHeaders.set("X-Forwarded-Host", publicDomain);
  upstreamHeaders.set("X-Forwarded-Proto", "https");
  if (clientIp) {
    upstreamHeaders.set("X-Real-IP", clientIp);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const upstreamRequest = new Request(targetUrl, {
    method: request.method,
    headers: upstreamHeaders,
    body: hasBody ? request.body : undefined,
    redirect: "manual",
  });

  let upstreamResponse;
  try {
    upstreamResponse = await fetch(upstreamRequest);
  } catch {
    const wantsJson =
      (request.headers.get("Accept") || "").includes("application/json") ||
      incomingUrl.pathname.startsWith("/api/") ||
      incomingUrl.pathname.startsWith("/seo/api/");
    if (wantsJson) {
      return new Response(
        JSON.stringify({ ok: false, error: "Backend origin temporarily unavailable" }),
        {
          status: 502,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        }
      );
    }
    return new Response(
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Service Reconnecting — fadhil.dev</title><meta name="robots" content="noindex,follow"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#06060a;color:#f5f5f7;font-family:system-ui,-apple-system,sans-serif}main{max-width:460px;padding:32px;border:1px solid #262633;background:#0d0e15}h1{margin:0 0 12px;font-size:1.35rem;color:#fcee0a}p{margin:0 0 20px;line-height:1.5;color:#b8bac8}a{display:inline-block;padding:10px 16px;background:#fcee0a;color:#06060a;text-decoration:none;font-weight:700}</style></head><body><main><h1>Backend Origin Reconnecting</h1><p>This live service on fadhil.dev is temporarily unreachable. Please retry in a moment.</p><a href="/">Back to fadhil.dev</a></main></body></html>',
      {
        status: 502,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, follow",
        },
      }
    );
  }

  // Copy response headers while keeping multi-value Set-Cookie intact
  const responseHeaders = new Headers();
  for (const [key, value] of upstreamResponse.headers.entries()) {
    const lower = key.toLowerCase();
    if (lower === "set-cookie" || HOP_BY_HOP_HEADERS.has(lower)) continue;
    responseHeaders.append(key, value);
  }

  const rawLocation = upstreamResponse.headers.get("Location");
  if (rawLocation) {
    responseHeaders.set("Location", rewriteLocation(rawLocation, originUrl.hostname, publicDomain));
  }

  if (typeof upstreamResponse.headers.getSetCookie === "function") {
    for (const cookie of upstreamResponse.headers.getSetCookie()) {
      responseHeaders.append("Set-Cookie", rewriteSetCookie(cookie, originUrl.hostname, publicDomain));
    }
  } else {
    const singleCookie = upstreamResponse.headers.get("Set-Cookie");
    if (singleCookie) {
      responseHeaders.append("Set-Cookie", rewriteSetCookie(singleCookie, originUrl.hostname, publicDomain));
    }
  }

  // Enforce edge security baseline & Cloudflare Insights CSP compatibility
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  responseHeaders.set("Referrer-Policy", "strict-origin-when-cross-origin");
  responseHeaders.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  const existingCsp = responseHeaders.get("Content-Security-Policy");
  if (existingCsp) {
    responseHeaders.set("Content-Security-Policy", upgradeCspHeader(existingCsp));
  }

  const contentType = (upstreamResponse.headers.get("Content-Type") || "").toLowerCase();

  // Serve unified branded 404.html for upstream 404 HTML routes while strictly preserving HTTP 404 + noindex
  if (upstreamResponse.status === 404) {
    const isApiReq = incomingUrl.pathname.includes("/api/") || contentType.includes("application/json");
    if (!isApiReq && env.ASSETS && typeof env.ASSETS.fetch === "function") {
      try {
        const notFoundAsset = await env.ASSETS.fetch(new Request(new URL("/404.html", incomingUrl.origin)));
        if (notFoundAsset.ok) {
          const nfHeaders = new Headers(notFoundAsset.headers);
          nfHeaders.set("Content-Type", "text/html; charset=utf-8");
          nfHeaders.set("X-Robots-Tag", "noindex, follow");
          nfHeaders.set("Cache-Control", "public, max-age=0, must-revalidate");
          nfHeaders.set("X-Content-Type-Options", "nosniff");
          nfHeaders.set("Referrer-Policy", "strict-origin-when-cross-origin");
          nfHeaders.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
          return new Response(request.method === "HEAD" ? null : notFoundAsset.body, {
            status: 404,
            headers: nfHeaders,
          });
        }
      } catch {
        // Fallback cleanly to upstream 404 below
      }
    }
    responseHeaders.set("X-Robots-Tag", "noindex, follow");
  } else if (upstreamResponse.status === 410 || upstreamResponse.status >= 500) {
    responseHeaders.set("X-Robots-Tag", "noindex, follow");
  }

  if (isPrivatePath(incomingUrl.pathname)) {
    responseHeaders.set("X-Robots-Tag", "noindex, nofollow");
    responseHeaders.set("TDM-Reservation", "1");
    responseHeaders.set("Content-Signal", "search=no, ai-input=no, ai-train=no");
    if (!contentType.includes("text/event-stream")) {
      responseHeaders.set("Cache-Control", "no-store");
    }
    if (incomingUrl.pathname !== "/api/translate" && incomingUrl.pathname !== "/console/api/translate") {
      responseHeaders.delete("Access-Control-Allow-Origin");
    }
  } else if (!HEALTH_PATHS.has(incomingUrl.pathname) && upstreamResponse.status < 400) {
    responseHeaders.set("Content-Signal", "search=yes, ai-input=yes, ai-train=yes");
    responseHeaders.set("TDM-Reservation", "0");
    responseHeaders.set("TDM-Policy", `https://${publicDomain}/ai-policy`);
    if (!responseHeaders.has("Access-Control-Allow-Origin")) {
      responseHeaders.set("Access-Control-Allow-Origin", "*");
    }
    if (upstreamResponse.status === 200 && contentType.includes("text/html")) {
      responseHeaders.set("X-Robots-Tag", INDEXABLE_DIRECTIVE);
    }
  }

  // Redact internal VPS telemetry on unauthenticated public /health probes
  if (HEALTH_PATHS.has(incomingUrl.pathname) && upstreamResponse.ok) {
    return new Response(
      JSON.stringify({ ok: true, service: publicDomain, status: "up", ts: Date.now() }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "strict-origin-when-cross-origin",
          "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
        },
      }
    );
  }

  const baseResponse = new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });

  if (
    request.method === "GET" &&
    upstreamResponse.status === 200 &&
    contentType.includes("text/html") &&
    !isPrivatePath(incomingUrl.pathname)
  ) {
    return enhanceDynamicHtml(baseResponse, incomingUrl.pathname, publicDomain);
  }

  return baseResponse;
}
