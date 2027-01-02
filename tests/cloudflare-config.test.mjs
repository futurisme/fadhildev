import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  onRequest,
  normalizeOrigin,
  isPrivatePath,
  getCanonicalRedirect,
  rewriteLocation,
  rewriteSetCookie,
} from "../src/proxy.js";
import worker from "../src/worker.js";

test("normalizeOrigin accepts https and rejects insecure public http", () => {
  assert.equal(normalizeOrigin("https://cariearsa.my.id/").origin, "https://cariearsa.my.id");
  assert.equal(normalizeOrigin("https://origin.fadhil.dev").origin, "https://origin.fadhil.dev");
  assert.equal(normalizeOrigin("http://127.0.0.1:3000").origin, "http://127.0.0.1:3000");
  assert.throws(() => normalizeOrigin("http://cariearsa.my.id"));
});

test("loop guard returns 508 when X-Izumi-Edge-Hop is already 1", async () => {
  const req = new Request("https://fadhil.dev/api/health", {
    headers: { "X-Izumi-Edge-Hop": "1" },
  });
  const res = await onRequest({ request: req, env: { VPS_ORIGIN: "https://cariearsa.my.id" } });
  assert.equal(res.status, 508);
});

test("canonical edge redirects rewrite legacy server routes cleanly", () => {
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/3070")), { status: 301, location: "/server/3070" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/3070/api/state?x=1")), { status: 301, location: "/server/3070/api/state?x=1" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/remote")), { status: 301, location: "/server/3070" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/ecoworld")), { status: 301, location: "/ecoworld/" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/portal")), { status: 302, location: "/console" });
  assert.equal(getCanonicalRedirect(new URL("https://fadhil.dev/server/3070")), null);
});

test("rewriteLocation maps VPS origins back to fadhil.dev without touching external URLs", () => {
  assert.equal(
    rewriteLocation("https://cariearsa.my.id/server/3070?ok=1", "cariearsa.my.id", "fadhil.dev"),
    "https://fadhil.dev/server/3070?ok=1"
  );
  assert.equal(
    rewriteLocation("https://origin.fadhil.dev/console", "origin.fadhil.dev", "fadhil.dev"),
    "https://fadhil.dev/console"
  );
  assert.equal(
    rewriteLocation("https://github.com/futurisme/fadhildev", "cariearsa.my.id", "fadhil.dev"),
    "https://github.com/futurisme/fadhildev"
  );
});

test("rewriteSetCookie rebinds origin cookie domain to fadhil.dev", () => {
  assert.equal(
    rewriteSetCookie("sid=abc; Path=/; Domain=.cariearsa.my.id; HttpOnly; Secure", "cariearsa.my.id", "fadhil.dev"),
    "sid=abc; Path=/; Domain=fadhil.dev; HttpOnly; Secure"
  );
});

test("isPrivatePath identifies protected consoles and APIs", () => {
  assert.equal(isPrivatePath("/console"), true);
  assert.equal(isPrivatePath("/console/api/events"), true);
  assert.equal(isPrivatePath("/admin/miyamura"), true);
  assert.equal(isPrivatePath("/seo/api/audit"), true);
  assert.equal(isPrivatePath("/api/translate"), true);
  assert.equal(isPrivatePath("/carimusic"), true);
  assert.equal(isPrivatePath("/carivideo"), true);
});

test("onRequest proxies cleanly and strips hop-by-hop + rewrites redirects & cookies", async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = "";
  let capturedHop = "";
  let capturedFwdHost = "";
  globalThis.fetch = async (req) => {
    capturedUrl = req.url;
    capturedHop = req.headers.get("X-Izumi-Edge-Hop");
    capturedFwdHost = req.headers.get("X-Forwarded-Host");
    const h = new Headers({
      "Content-Type": "application/json",
      Location: "https://cariearsa.my.id/console",
      "Access-Control-Allow-Origin": "*",
    });
    h.append("Set-Cookie", "sid=xyz; Path=/; Domain=cariearsa.my.id; HttpOnly; Secure");
    return new Response(JSON.stringify({ ok: true }), { status: 302, headers: h });
  };

  try {
    const req = new Request("https://fadhil.dev/console/api/ping?a=1", {
      headers: { "CF-Connecting-IP": "203.0.113.5" },
    });
    const res = await onRequest({
      request: req,
      env: { VPS_ORIGIN: "https://cariearsa.my.id", PUBLIC_DOMAIN: "fadhil.dev" },
    });
    assert.equal(capturedUrl, "https://cariearsa.my.id/console/api/ping?a=1");
    assert.equal(capturedHop, "1");
    assert.equal(capturedFwdHost, "fadhil.dev");
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("Location"), "https://fadhil.dev/console");
    assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
    assert.equal(
      res.headers.get("Set-Cookie"),
      "sid=xyz; Path=/; Domain=fadhil.dev; HttpOnly; Secure"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("public/_routes.json stays within Cloudflare 100-rule limit", () => {
  const routes = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/_routes.json"), "utf8"));
  assert.ok(routes.include.length + routes.exclude.length <= 100);
});

test("src/worker.js default fetch delegates cleanly to shared proxy", async () => {
  const req = new Request("https://fadhil.dev/3070");
  const res = await worker.fetch(req, { VPS_ORIGIN: "https://cariearsa.my.id" }, { waitUntil() {} });
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("Location"), "/server/3070");
});

test("wrangler.toml configures Workers Static Assets without Pages conflict", () => {
  const toml = fs.readFileSync(path.join(process.cwd(), "wrangler.toml"), "utf8");
  assert.match(toml, /main\s*=\s*"src\/worker\.js"/);
  assert.match(toml, /directory\s*=\s*"\.\/dist"/);
  assert.match(toml, /html_handling\s*=\s*"drop-trailing-slash"/);
  assert.doesNotMatch(toml, /pages_build_output_dir/);
});

test("public/.assetsignore excludes Pages-only _routes.json", () => {
  const ignoreText = fs.readFileSync(path.join(process.cwd(), "public/.assetsignore"), "utf8");
  assert.match(ignoreText, /^_routes\.json$/m);
});

test("public /health probe redacts internal VPS telemetry when unauthenticated", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ ok: true, engine: "SECRET", vps: { topProcesses: [{ pid: 123 }] } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  try {
    const req = new Request("https://fadhil.dev/health");
    const res = await onRequest({ request: req, env: { VPS_ORIGIN: "https://cariearsa.my.id", PUBLIC_DOMAIN: "fadhil.dev" } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.vps, undefined);
    assert.equal(body.engine, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("repository enforces strict proprietary copyright files and title", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
  assert.equal(pkg.license, "UNLICENSED");
  assert.ok(fs.existsSync(path.join(process.cwd(), "LICENSE")));
  assert.ok(fs.existsSync(path.join(process.cwd(), "COPYRIGHT.md")));
  assert.ok(fs.existsSync(path.join(process.cwd(), "NOTICE")));
  assert.ok(fs.existsSync(path.join(process.cwd(), "public/copyright.txt")));
  const idx = fs.readFileSync(path.join(process.cwd(), "public/index.html"), "utf8");
  assert.match(idx, /<title>Fadhil Akbar Cariearsa<\/title>/);
  assert.doesNotMatch(idx, /CC BY-NC-ND/i);
});

test("public/_redirects contains zero duplicate source paths", () => {
  const raw = fs.readFileSync(path.join(process.cwd(), "public/_redirects"), "utf8");
  const seen = new Set();
  for (const [idx, lineRaw] of raw.split(/\r?\n/).entries()) {
    const line = lineRaw.trim();
    if (!line || line.startsWith("#")) continue;
    const src = line.split(/\s+/)[0];
    assert.equal(seen.has(src), false, `Duplicate redirect path ${src} on line ${idx + 1}`);
    seen.add(src);
  }
});

test("all health aliases redact telemetry and upstream 404 sets noindex", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (req) => {
    const u = new URL(req.url);
    if (u.pathname.endsWith("/health")) {
      return new Response(JSON.stringify({ ok: true, vps: { secret: 1 } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("<h1>Missing</h1>", { status: 404, headers: { "Content-Type": "text/html" } });
  };
  try {
    const r1 = await onRequest({
      request: new Request("https://fadhil.dev/server/3070/health"),
      env: { VPS_ORIGIN: "https://cariearsa.my.id", PUBLIC_DOMAIN: "fadhil.dev" },
    });
    const b1 = await r1.json();
    assert.equal(b1.vps, undefined);
    assert.equal(b1.status, "up");
    const r2 = await onRequest({
      request: new Request("https://fadhil.dev/hub/missing-route"),
      env: { VPS_ORIGIN: "https://cariearsa.my.id", PUBLIC_DOMAIN: "fadhil.dev" },
    });
    assert.equal(r2.status, 404);
    assert.equal(r2.headers.get("X-Robots-Tag"), "noindex, follow");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

import { isBlockedInternalPath, upgradeCspHeader } from "../src/proxy.js";

test("isBlockedInternalPath stops edge config/secret leaks cleanly", () => {
  assert.equal(isBlockedInternalPath("/_headers"), true);
  assert.equal(isBlockedInternalPath("/_redirects"), true);
  assert.equal(isBlockedInternalPath("/_routes.json"), true);
  assert.equal(isBlockedInternalPath("/.assetsignore"), true);
  assert.equal(isBlockedInternalPath("/.env"), true);
  assert.equal(isBlockedInternalPath("/.git/config"), true);
  assert.equal(isBlockedInternalPath("/eropa-di-tiongkok-bab-4"), false);
  assert.equal(isBlockedInternalPath("/wiki"), false);
  assert.equal(isBlockedInternalPath("/wiki/ada-lovelace-cf8e"), false);
  assert.equal(isBlockedInternalPath("/autonomous"), false);
});

test("getCanonicalRedirect consolidates trailing slashes & legacy aliases across all routes", () => {
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/hub/")), { status: 301, location: "/hub" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/server/3070/")), { status: 301, location: "/server/3070" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/2026/verse/?ref=1")), { status: 301, location: "/2026/verse?ref=1" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/fadhil.svg")), { status: 301, location: "/favicon.svg" });
  assert.equal(getCanonicalRedirect(new URL("https://fadhil.dev/ecoworld/")), null);
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/autonomous")), { status: 301, location: "/wiki" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/autonomous/")), { status: 301, location: "/wiki" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/wiki/")), { status: 301, location: "/wiki" });
  assert.equal(getCanonicalRedirect(new URL("https://fadhil.dev/eropa-di-tiongkok-bab-4")), null);
});

test("blocked internal files return 404 noindex without querying VPS origin", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    return new Response("SHOULD NOT BE CALLED", { status: 200 });
  };
  try {
    const res = await onRequest({
      request: new Request("https://fadhil.dev/_headers"),
      env: { VPS_ORIGIN: "https://cariearsa.my.id", PUBLIC_DOMAIN: "fadhil.dev" },
    });
    assert.equal(fetchCalled, false);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("X-Robots-Tag"), "noindex, follow");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("upgradeCspHeader allows Cloudflare Insights without weakening directives", () => {
  const orig = "default-src 'self' https:; script-src 'self' 'unsafe-inline'; connect-src 'self' wss:; frame-ancestors 'self'";
  const upgraded = upgradeCspHeader(orig);
  assert.match(upgraded, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com/);
  assert.match(upgraded, /connect-src[^;]*https:\/\/cloudflareinsights\.com/);
  assert.match(upgraded, /frame-ancestors 'self'/);
});

test("WebSocket upgrade uses https:// origin fetch and preserves Upgrade header", async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = "";
  let capturedUpgrade = "";
  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedUpgrade = new Headers(init?.headers || {}).get("Upgrade") || "";
    return new Response(null, { status: 200 });
  };
  try {
    await onRequest({
      request: new Request("https://fadhil.dev/ecoworld/ws", {
        headers: {
          Upgrade: "websocket",
          Connection: "Upgrade",
          "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
          "Sec-WebSocket-Version": "13",
        },
      }),
      env: { VPS_ORIGIN: "https://cariearsa.my.id", PUBLIC_DOMAIN: "fadhil.dev" },
    });
    assert.equal(capturedUrl, "https://cariearsa.my.id/ecoworld/ws");
    assert.equal(capturedUpgrade.toLowerCase(), "websocket");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("wrangler.toml enforces catch-all Worker routing with static negative exclusions under 100 rules", () => {
  const toml = fs.readFileSync(path.join(process.cwd(), "wrangler.toml"), "utf8");
  const m = toml.match(/run_worker_first\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(m);
  const entries = m[1].match(/"[^"]+"/g) || [];
  assert.ok(entries.length <= 100);
  assert.ok(entries.includes('"/*"'));
  assert.ok(entries.includes('"!/"'));
  assert.ok(entries.includes('"!/robots.txt"'));
  assert.ok(!entries.includes('"!/seo/*"'), "Must not exclude /seo/* so /seo/api/* still hits Worker");
  assert.ok(!entries.includes('"!/seo/"'), "Must route /seo/ through Worker for permanent 301 canonicalization");
  assert.ok(!entries.includes('"!/legal/*"'), "Must route /legal/ and /legal/index.html through Worker for 301 canonicalization");
  assert.ok(entries.includes('"!/legal/styles.css"'), "Must keep static exclusion for /legal/styles.css");
  assert.ok(entries.includes('"!/sitemap-index.xml"'), "Must keep static exclusion for /sitemap-index.xml");
});

test("edge Worker permanently consolidates trailing-slash, /index.html, and legacy sitemap routes via 301", () => {
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/legal/")), { status: 301, location: "/legal" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/legal/index.html")), { status: 301, location: "/legal" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/seo/index.html")), { status: 301, location: "/seo" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/ai-policy/")), { status: 301, location: "/ai-policy" });
  assert.deepEqual(getCanonicalRedirect(new URL("https://fadhil.dev/sitemap-autonomous.xml")), { status: 301, location: "/sitemap-wiki.xml" });
});
