import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const publicDir = path.join(rootDir, "public");
const distDir = path.join(rootDir, "dist");

if (!fs.existsSync(publicDir)) {
  console.error("ERROR: public/ directory not found.");
  process.exit(1);
}

// Clean & copy pristine static assets into dist/ for Cloudflare Pages
fs.rmSync(distDir, { recursive: true, force: true });
fs.cpSync(publicDir, distDir, { recursive: true, force: true });

// Compute output stats & enforce Cloudflare Pages limits
const MAX_FILES = 20_000;
const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MiB per file limit
let fileCount = 0;
let totalBytes = 0;
let largestBytes = 0;
let largestPath = "";

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile()) {
      const size = fs.statSync(full).size;
      fileCount += 1;
      totalBytes += size;
      if (size > largestBytes) {
        largestBytes = size;
        largestPath = path.relative(distDir, full);
      }
      if (size > MAX_FILE_BYTES) {
        throw new Error(`Cloudflare Pages 25 MiB limit exceeded: ${full} (${size} bytes)`);
      }
    }
  }
}

walk(distDir);

if (fileCount > MAX_FILES) {
  throw new Error(`Cloudflare Pages 20,000 file limit exceeded: ${fileCount} files`);
}

for (const required of [
  "index.html",
  "404.html",
  "seo/index.html",
  "_headers",
  "_redirects",
  "_routes.json",
  ".assetsignore",
  "robots.txt",
  "sitemap-index.xml",
  "sitemap.xml",
  "sitemap-images.xml",
  "llms.txt",
  "llms-full.txt",
  "site.webmanifest",
  "sw.js",
  ".well-known/security.txt",
  ".well-known/tdmrep.json",
  "legal/index.html",
  "privacy/index.html",
  "terms/index.html",
  "disclaimer/index.html",
  "credits/index.html",
  "dmca/index.html",
  "security/index.html",
  "accessibility/index.html",
  "legal-contact/index.html",
  "open-source/index.html",
  "subprocessors/index.html",
  "ai-policy/index.html",
  "acceptable-use/index.html",
  "trademarks/index.html",
  "cookies/index.html",
]) {
  const full = path.join(distDir, required);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing required dist file: ${required}`);
  }
}

console.log(
  `BUILD_OK dist=${fileCount} files total=${(totalBytes / 1048576).toFixed(2)} MiB largest=${largestPath} (${(largestBytes / 1024).toFixed(1)} KiB)`
);
