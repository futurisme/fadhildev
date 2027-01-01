/**
 * Cloudflare Pages Functions — Hybrid Edge Backend Proxy for https://fadhil.dev
 * SPDX-License-Identifier: LicenseRef-Proprietary
 * Copyright (c) 2027 Fadhil Akbar Cariearsa. All Rights Reserved.
 * Unauthorized use, copying, or modification strictly prohibited.
 *
 * Serves static pages & visual assets globally from Cloudflare Pages CDN while
 * securely reverse-proxying dynamic routes, APIs, SSE streams, and Range media
 * to the dedicated VPS backend configured via env.VPS_ORIGIN.
 *
 * Cutover tip: Set VPS_ORIGIN=https://origin.fadhil.dev (DNS-only grey cloud)
 * in Cloudflare Pages Environment Variables once DNS moves to fadhil.dev.
 */

const DEFAULT_PUBLIC_DOMAIN = "fadhil.dev";
const DEFAULT_VPS_ORIGIN = "https://cariearsa.my.id";
const HOP_HEADER = "X-Izumi-Edge-Hop";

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

export function normalizeOrigin(rawOrigin) {
  const candidate = String(rawOrigin || DEFAULT_VPS_ORIGIN).trim().replace(/\/+$/, "");
  const parsed = new URL(candidate);
  const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(isLocal && parsed.protocol === "http:")) {
    throw new Error("VPS_ORIGIN must use https://");
  }
  return parsed;
}

export function isPrivatePath(pathname) {
  return (
    pathname === "/console" ||
    pathname.startsWith("/console/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/seo/api/") ||
    pathname.startsWith("/server/3070/api/") ||
    pathname.startsWith("/discordmobile/api/")
  );
}

export function getCanonicalRedirect(url) {
  const p = url.pathname;
  const qs = url.search;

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

  // Build upstream headers cleanly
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

  // Enforce edge security baseline
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  responseHeaders.set("Referrer-Policy", "strict-origin-when-cross-origin");
  responseHeaders.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");

  const contentType = (upstreamResponse.headers.get("Content-Type") || "").toLowerCase();
  if (upstreamResponse.status === 404 || upstreamResponse.status === 410 || upstreamResponse.status >= 500) {
    responseHeaders.set("X-Robots-Tag", "noindex, follow");
  }
  if (isPrivatePath(incomingUrl.pathname)) {
    responseHeaders.set("X-Robots-Tag", "noindex, nofollow");
    if (!contentType.includes("text/event-stream")) {
      responseHeaders.set("Cache-Control", "no-store");
    }
    if (incomingUrl.pathname !== "/api/translate" && incomingUrl.pathname !== "/console/api/translate") {
      responseHeaders.delete("Access-Control-Allow-Origin");
    }
  }

  // Redact internal VPS telemetry on unauthenticated public /health probes
  const HEALTH_PATHS = new Set(["/health", "/console/health", "/server/3070/health", "/3070/health", "/server/health"]);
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

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}
