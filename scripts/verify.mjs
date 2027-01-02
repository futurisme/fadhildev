import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const publicDir = path.join(rootDir, "public");
const distDir = path.join(rootDir, "dist");
const errors = [];

function check(cond, msg) {
  if (!cond) errors.push(msg);
}

// 1. Verify JSON files parse cleanly
for (const rel of [
  "package.json",
  "metadata.json",
  "public/_routes.json",
  "public/site.webmanifest",
]) {
  try {
    JSON.parse(fs.readFileSync(path.join(rootDir, rel), "utf8"));
  } catch (err) {
    errors.push(`Invalid JSON in ${rel}: ${err.message}`);
  }
}

// 2. Verify Cloudflare Pages _routes.json limits & coverage
const routes = JSON.parse(fs.readFileSync(path.join(publicDir, "_routes.json"), "utf8"));
check(routes.version === 1, "_routes.json version must be 1");
check(Array.isArray(routes.include) && routes.include.length > 0, "_routes.json include must be non-empty");
check(Array.isArray(routes.exclude), "_routes.json exclude must be an array");
const totalRules = (routes.include?.length || 0) + (routes.exclude?.length || 0);
check(totalRules <= 100, `_routes.json rule count ${totalRules} exceeds Cloudflare limit of 100`);
for (const requiredPrefix of ["/api/*", "/seo/api/*", "/console/*", "/server/*", "/carimusic/*", "/carivideo/*", "/2026/*"]) {
  check(routes.include.includes(requiredPrefix), `_routes.json missing include rule: ${requiredPrefix}`);
}

// 3. Verify _headers does NOT set wildcard CORS under global /*
const headersText = fs.readFileSync(path.join(publicDir, "_headers"), "utf8");
const globalBlockMatch = headersText.match(/^\/\*\r?\n((?:[ \t].*(?:\r?\n|$))+)/m);
check(Boolean(globalBlockMatch), "_headers missing global /* block");
if (globalBlockMatch) {
  check(
    !/Access-Control-Allow-Origin\s*:\s*\*/i.test(globalBlockMatch[1]),
    "_headers must NOT expose Access-Control-Allow-Origin: * globally under /*"
  );
  check(/Strict-Transport-Security/i.test(globalBlockMatch[1]), "_headers missing HSTS under /*");
  check(/X-Content-Type-Options:\s*nosniff/i.test(globalBlockMatch[1]), "_headers missing nosniff under /*");
}

// 3.5. Verify _redirects has ZERO duplicate source paths (prevents Cloudflare API 100324)
const redirectsText = fs.readFileSync(path.join(publicDir, "_redirects"), "utf8");
const seenRedirectPaths = new Set();
for (const [idx, rawLine] of redirectsText.split(/\r?\n/).entries()) {
  const line = rawLine.trim();
  if (!line || line.startsWith("#")) continue;
  const parts = line.split(/\s+/);
  check(parts.length >= 2, `_redirects line ${idx + 1} is malformed`);
  const srcPath = parts[0];
  check(!seenRedirectPaths.has(srcPath), `_redirects line ${idx + 1} duplicates path ${srcPath}`);
  seenRedirectPaths.add(srcPath);
}

// 4. Verify zero staging domain or secret leaks in public/
const TEXT_EXTS = new Set([".html", ".css", ".js", ".mjs", ".json", ".xml", ".txt", ".md", ".svg", ".webmanifest"]);
const FORBIDDEN_PATTERNS = [
  { name: "staging domain cariearsa.my.id", re: /cariearsa\.my\.id/i },
  { name: "raw VPS IP", re: /217\.216\.146\.9/ },
  { name: "GitHub PAT token", re: /github_pat_[A-Za-z0-9_]+/ },
  { name: "Private key header", re: /BEGIN [A-Z ]*PRIVATE KEY/ },
];

function scanDir(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDir(full);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!TEXT_EXTS.has(ext) && entry.name !== "_headers" && entry.name !== "_redirects") continue;
      const content = fs.readFileSync(full, "utf8");
      const rel = path.relative(rootDir, full);
      for (const pat of FORBIDDEN_PATTERNS) {
        if (pat.re.test(content)) {
          errors.push(`Forbidden ${pat.name} found in ${rel}`);
        }
      }
    }
  }
}
scanDir(publicDir);

// 5. Verify authoritative branding & canonicals
const indexHtml = fs.readFileSync(path.join(publicDir, "index.html"), "utf8");
check(indexHtml.includes("<title>Fadhil Akbar Cariearsa</title>"), "index.html <title> must be Fadhil Akbar Cariearsa");
check(indexHtml.includes('property="og:site_name" content="Fadhil Akbar Cariearsa"'), "index.html og:site_name must be Fadhil Akbar Cariearsa");
check(!/CC BY-NC-ND/i.test(indexHtml), "index.html must not contain CC BY-NC-ND");
check(indexHtml.includes('href="https://fadhil.dev/"'), "index.html missing canonical https://fadhil.dev/");
const sitemapXml = fs.readFileSync(path.join(publicDir, "sitemap.xml"), "utf8");
check(sitemapXml.includes("<loc>https://fadhil.dev/</loc>"), "sitemap.xml missing root loc");
check(!sitemapXml.includes("cariearsa.my.id"), "sitemap.xml contains staging domain");
check(!/<(?:priority|changefreq)>/i.test(sitemapXml), "sitemap.xml contains deprecated <priority> or <changefreq> tags");
const sitemapImagesXml = fs.readFileSync(path.join(publicDir, "sitemap-images.xml"), "utf8");
check(!sitemapImagesXml.includes("<loc>https://fadhil.dev/autonomous</loc>"), "sitemap-images.xml must use canonical /wiki instead of /autonomous");
const sitemapIndexXml = fs.readFileSync(path.join(publicDir, "sitemap-index.xml"), "utf8");
check(sitemapIndexXml.includes("https://fadhil.dev/sitemap.xml") && sitemapIndexXml.includes("https://fadhil.dev/sitemap-wiki.xml"), "sitemap-index.xml missing child sitemaps");

// 6. Verify XML declaration & basic well-formedness markers
for (const xmlFile of ["sitemap-index.xml", "sitemap.xml", "sitemap-images.xml", "feed.xml", "rss.xml", "opensearch.xml", "browserconfig.xml"]) {
  const xml = fs.readFileSync(path.join(publicDir, xmlFile), "utf8").trim();
  check(xml.startsWith("<?xml") || xml.startsWith("<"), `Malformed XML start in ${xmlFile}`);
}

// 7. Verify 2026 static assets copied properly
check(fs.existsSync(path.join(publicDir, "2026/assets/hero.jpg")), "Missing 2026/assets/hero.jpg");
check(fs.existsSync(path.join(publicDir, "2026/assets/newyear.jpg")), "Missing 2026/assets/newyear.jpg");
check(fs.existsSync(path.join(publicDir, "2026/game/assets/bgs")), "Missing 2026/game/assets/bgs");
check(fs.existsSync(path.join(publicDir, "2026/character/assets/bgs")), "Missing 2026/character/assets/bgs");

// 7.5. Verify Cloudflare Workers Static Assets wrangler.toml & entrypoints
const wranglerToml = fs.readFileSync(path.join(rootDir, "wrangler.toml"), "utf8");
check(/main\s*=\s*"src\/worker\.js"/.test(wranglerToml), "wrangler.toml missing main = src/worker.js");
check(/\[assets\]/.test(wranglerToml), "wrangler.toml missing [assets] block");
check(/directory\s*=\s*"\.\/dist"/.test(wranglerToml), "wrangler.toml missing assets directory ./dist");
check(!/pages_build_output_dir/.test(wranglerToml), "wrangler.toml must not mix pages_build_output_dir with Workers Static Assets");
const rwfMatch = wranglerToml.match(/run_worker_first\s*=\s*\[([\s\S]*?)\]/);
check(Boolean(rwfMatch), "wrangler.toml missing run_worker_first array");
if (rwfMatch) {
  const entries = rwfMatch[1].match(/"[^"]+"/g) || [];
  check(!/,\s*,/.test(rwfMatch[1]), "run_worker_first contains stray/empty consecutive commas (fatal TOML parse error)");
  check(!/^\s*,/m.test(rwfMatch[1]), "run_worker_first contains leading stray comma (fatal TOML parse error)");
  check(entries.length <= 100, `run_worker_first has ${entries.length} rules (max 100)`);
  check(entries.includes("\"/*\""), "run_worker_first missing catch-all /*");
  check(entries.includes("\"!/\""), "run_worker_first missing static exclusion !/");
  check(entries.includes("\"!/2026/assets/*\""), "run_worker_first missing !/2026/assets/*");
  check(entries.includes("\"!/.well-known/search\""), "run_worker_first missing !/.well-known/search");
}
check(fs.existsSync(path.join(rootDir, "src/worker.js")), "Missing src/worker.js");
check(fs.existsSync(path.join(rootDir, "src/proxy.js")), "Missing src/proxy.js");
check(fs.existsSync(path.join(publicDir, ".assetsignore")), "Missing public/.assetsignore");

// 7.8. Verify strict proprietary copyright files & zero contradictory open licenses
for (const licFile of ["LICENSE", "COPYRIGHT.md", "NOTICE", "public/copyright.txt"]) {
  check(fs.existsSync(path.join(rootDir, licFile)), `Missing required copyright file: ${licFile}`);
}
const pkgJson = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
check(pkgJson.license === "UNLICENSED", "package.json license must be UNLICENSED");
for (const codeRel of ["public/app/pwa.js", "public/sw.js", "public/tools/seo-engine-2026.js", "public/tools/seo-standards-2026.js", "src/proxy.js", "src/worker.js"]) {
  const txt = fs.readFileSync(path.join(rootDir, codeRel), "utf8");
  check(!/Apache-2\.0|MIT License/i.test(txt), `${codeRel} still contains contradictory open-source license`);
  check(txt.includes("LicenseRef-Proprietary"), `${codeRel} missing LicenseRef-Proprietary header`);
}
check(!/\/\*\.jpg|\/\*\.png|\/\*\.webp|\/\*\.avif/.test(headersText), "_headers must avoid overlapping root image wildcards that cause duplicate headers");
check(!/href="\/ecoworld"/.test(indexHtml), "index.html must link to canonical /ecoworld/ directly");
check(!fs.existsSync(path.join(publicDir, "fadhil.svg")), "Duplicate public/fadhil.svg should be removed (redirected to /favicon.svg)");

// 7.9. Verify 404-safe X-Robots-Tag, CSP, BreadcrumbList, noscript & SW /seo/api/ bypass
if (globalBlockMatch) {
  check(
    !/X-Robots-Tag\s*:\s*index/i.test(globalBlockMatch[1]),
    "_headers global /* must NOT set X-Robots-Tag: index (overrides 404 noindex)"
  );
  check(
    /frame-ancestors\s+'self'/i.test(globalBlockMatch[1]),
    "_headers global /* missing CSP frame-ancestors 'self'"
  );
}
check(indexHtml.includes("BreadcrumbList"), "index.html missing BreadcrumbList JSON-LD");
check(indexHtml.includes("<noscript>"), "index.html missing semantic <noscript> summary");
const swJs = fs.readFileSync(path.join(publicDir, "sw.js"), "utf8");
check(swJs.includes("'/seo/api/'"), "sw.js must bypass /seo/api/ dynamic probes");
const feedXml = fs.readFileSync(path.join(publicDir, "feed.xml"), "utf8");
const rssXml = fs.readFileSync(path.join(publicDir, "rss.xml"), "utf8");
check(feedXml.includes("<rights>"), "feed.xml missing <rights>");
check(rssXml.includes("<copyright>"), "rss.xml missing <copyright>");

// 7.95. Verify Open Public Access, Real-Time Chrome AI & Private Route Exclusion
const robotsCheck = fs.readFileSync(path.join(publicDir, "robots.txt"), "utf8");
check(robotsCheck.includes("Content-Signal: search=yes, ai-input=yes, ai-train=yes"), "robots.txt missing open Content-Signal");
check(!/^Disallow:\s*\/\s*$/m.test(robotsCheck), "robots.txt must NOT Disallow: / for any bot");
for (const priv of ["/carivideo", "/carimusic", "/console"]) {
  check(robotsCheck.includes(`Disallow: ${priv}`), `robots.txt missing Disallow: ${priv}`);
}
const tdmCheck = JSON.parse(fs.readFileSync(path.join(publicDir, ".well-known/tdmrep.json"), "utf8"));
check(Array.isArray(tdmCheck) && tdmCheck.some((e) => e.location === "/" && e["tdm-reservation"] === 0), "tdmrep.json must set tdm-reservation: 0 on /");
check(tdmCheck.some((e) => e.location === "/console" && e["tdm-reservation"] === 1), "tdmrep.json must set tdm-reservation: 1 on /console");
const llmsCheck = fs.readFileSync(path.join(publicDir, "llms.txt"), "utf8");
for (const legPath of ["/legal", "/terms", "/privacy", "/ai-policy", "/credits", "/legal-contact"]) {
  check(llmsCheck.includes(`https://fadhil.dev${legPath}`), `llms.txt missing legal link ${legPath}`);
}

// 8. Verify dist/ exists if built
check(fs.existsSync(path.join(distDir, "index.html")), "dist/index.html missing (run npm run build first)");
check(fs.existsSync(path.join(distDir, "_routes.json")), "dist/_routes.json missing");

if (errors.length > 0) {
  console.error("VERIFY_FAILED:\n" + errors.map((e) => "  - " + e).join("\n"));
  process.exit(1);
}

console.log(`VERIFY_OK routes=${totalRules}/100 public_leaks=0 branding=fadhil.dev owner="Fadhil Akbar Cariearsa"`);
