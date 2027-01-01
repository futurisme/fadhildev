// Real-time Pure-Rust SEO Inspector Controller (/seo)

const state = {
  audit: null,
  routes: null,
  statusFilter: 'ALL',
  domainFilter: null,
  searchQuery: '',
  routeGroup: 'all',
  expandedCheckId: null,
};

const $ = (sel) => document.querySelector(sel);

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function fmtBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function statusClass(st) {
  if (st === 'PASS') return 'txt-ok';
  if (st === 'WARN') return 'txt-warn';
  return 'txt-err';
}

function httpClass(code) {
  if (code >= 200 && code < 300) return 'txt-ok';
  if (code >= 300 && code < 400) return 'txt-warn';
  return 'txt-err';
}

function renderSummary() {
  const a = state.audit;
  if (!a) return;
  const r = state.routes;

  $('#kpi-score').textContent = Number(a.score).toFixed(1);
  $('#kpi-score').className = `kpi-val ${a.score >= 90 ? 'kpi-yellow' : a.score >= 75 ? 'txt-warn' : 'txt-err'}`;
  $('#kpi-score-sub').textContent = `${a.assetCount} assets · ${fmtBytes(a.siteBytes)}`;

  const gradeEl = $('#kpi-grade');
  gradeEl.textContent = a.grade;
  gradeEl.className = `kpi-val ${a.eligible ? 'txt-ok' : 'txt-err'}`;
  $('#kpi-eligible').textContent = a.eligible ? 'ELIGIBLE' : 'BLOCKED';
  $('#kpi-eligible').className = `kpi-sub ${a.eligible ? 'txt-ok' : 'txt-err'}`;

  $('#kpi-checks').textContent = `${a.passed}/${a.total}`;
  $('#kpi-breakdown').textContent = `${a.warned} warn · ${a.failed} fail`;

  const totalMs = (Number(a.scanMs) || 0) + (r ? Number(r.scanMs) || 0 : 0);
  $('#kpi-latency').textContent = totalMs.toFixed(1);
  $('#kpi-routes-sub').textContent = r ? `audit ${a.scanMs}ms · routes ${r.scanMs}ms` : `audit ${a.scanMs}ms`;

  const d = new Date(a.ts || Date.now());
  $('#meta-line').textContent = `${a.origin} · ${a.filesCount} files · ${d.toISOString().slice(11, 19)} UTC`;
}

function renderDomains() {
  const a = state.audit;
  const grid = $('#domains-grid');
  if (!a || !Array.isArray(a.domains)) return;

  $('#btn-clear-domain').hidden = !state.domainFilter;

  grid.innerHTML = a.domains.map((d) => {
    const cls = d.pct >= 95 ? '' : d.pct >= 75 ? 'is-warn' : 'is-err';
    const sel = state.domainFilter === d.id ? 'is-selected' : '';
    return `
      <button type="button" class="domain-btn ${sel}" data-domain="${esc(d.id)}" aria-pressed="${state.domainFilter === d.id}">
        <div class="domain-top">
          <span class="domain-name">${esc(d.label)}</span>
          <span class="domain-pts">${d.earned}/${d.max}</span>
        </div>
        <div class="meter">
          <div class="meter-fill ${cls}" style="transform: scaleX(${Math.max(0, Math.min(1, d.pct / 100))})"></div>
        </div>
      </button>
    `;
  }).join('');

  grid.querySelectorAll('.domain-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.domain;
      state.domainFilter = state.domainFilter === id ? null : id;
      renderDomains();
      renderChecks();
    });
  });
}

function renderChecks() {
  const a = state.audit;
  const tbody = $('#checks-tbody');
  if (!a || !Array.isArray(a.checks)) return;

  const q = state.searchQuery.trim().toLowerCase();
  const list = a.checks.filter((c) => {
    if (state.statusFilter !== 'ALL' && c.status !== state.statusFilter) return false;
    if (state.domainFilter && c.domain !== state.domainFilter) return false;
    if (q && !`${c.id} ${c.label} ${c.value} ${c.domain}`.toLowerCase().includes(q)) return false;
    return true;
  });

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-line">No matching checks</td></tr>';
    return;
  }

  tbody.innerHTML = list.map((c) => {
    const main = `
      <tr class="row-click" data-cid="${esc(c.id)}">
        <td><span class="st-text ${statusClass(c.status)}">${esc(c.status)}</span></td>
        <td><span class="id-text">${esc(c.id)}</span></td>
        <td>${esc(c.label)}</td>
        <td><span class="val-text">${esc(c.value)}</span></td>
        <td class="num">${Number(c.earned)}/${Number(c.weight)}</td>
      </tr>
    `;
    const detail = state.expandedCheckId === c.id
      ? `<tr class="detail-row"><td colspan="5">Target: ${esc(c.target)} &middot; Severity: ${esc(c.severity)} &middot; Domain: ${esc(c.domain)}</td></tr>`
      : '';
    return main + detail;
  }).join('');

  tbody.querySelectorAll('tr.row-click').forEach((tr) => {
    tr.addEventListener('click', () => {
      const id = tr.dataset.cid;
      state.expandedCheckId = state.expandedCheckId === id ? null : id;
      renderChecks();
    });
  });
}

function renderRoutes() {
  const r = state.routes;
  const tbody = $('#routes-tbody');
  if (!r || !Array.isArray(r.routes)) return;

  $('#routes-meta').textContent = `${r.passed}/${r.total} OK · ${r.scanMs} ms · ${r.threads} threads`;

  const list = r.routes.filter((item) => {
    if (state.routeGroup === 'all') return true;
    if (state.routeGroup === 'issues') return !item.passed;
    return item.group === state.routeGroup;
  });

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-line">Zero issues in this group</td></tr>';
    return;
  }

  tbody.innerHTML = list.map((item) => {
    const robots = (item.robotsHeader || '—').split(',')[0].trim();
    const robotsFull = item.robotsHeader || '—';
    const robotsShort = robotsFull.includes('nofollow')
      ? 'noindex,nofollow'
      : robotsFull.includes('noindex')
        ? 'noindex'
        : robotsFull.includes('index')
          ? 'index'
          : robots || '—';
    const canon = item.group === 'page'
      ? (item.canonOk ? '<span class="st-text txt-ok">OK</span>' : '<span class="st-text txt-err">MISS</span>')
      : '<span class="txt-muted">—</span>';
    const ld = item.group === 'page'
      ? (item.jldOk ? `<span class="st-text txt-ok">${Number(item.jsonLdValid)}</span>` : '<span class="st-text txt-err">ERR</span>')
      : '<span class="txt-muted">—</span>';
    const h1 = item.group === 'page' ? Number(item.h1Count) : '—';
    return `
      <tr class="row-click" data-rpath="${esc(item.path)}" title="Click to probe ${esc(item.path)}">
        <td><span class="route-text">${esc(item.path)}</span></td>
        <td class="num ${httpClass(item.status)}">${Number(item.status)}</td>
        <td class="num">${Number(item.ttfbMs).toFixed(2)}ms</td>
        <td class="num">${fmtBytes(item.bytes)}</td>
        <td class="num ${item.h1Ok ? '' : 'txt-err'}">${h1}</td>
        <td>${canon}</td>
        <td>${ld}</td>
        <td><span class="val-text ${item.robotsOk ? '' : 'txt-err'}">${esc(robotsShort)}</span></td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('tr.row-click').forEach((tr) => {
    tr.addEventListener('click', () => {
      const path = tr.dataset.rpath;
      $('#probe-input').value = path;
      runProbe(path);
      $('#probe').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

async function runProbe(rawPath) {
  const path = (rawPath || '/').trim() || '/';
  const out = $('#probe-result');
  out.innerHTML = `<div class="empty-line">Probing ${esc(path)}&hellip;</div>`;
  try {
    const res = await fetch(`/seo/api/probe?path=${encodeURIComponent(path)}`, { cache: 'no-store' });
    const d = await res.json();
    if (!d.ok) {
      out.innerHTML = `<div class="empty-line txt-err">${esc(d.error || 'Probe failed')}</div>`;
      return;
    }
    const hdrs = Object.entries(d.headers || {});
    const isHtml = (d.contentType || '').includes('text/html');
    const preview = isHtml
      ? `
        <div class="probe-preview">
          <div class="pp-url">${esc(d.canonical || d.path)}</div>
          <div class="pp-title">${esc(d.title || '—')}</div>
          <div class="pp-desc">${esc(d.description || '—')}</div>
        </div>
      `
      : '';
    out.innerHTML = `
      <div class="probe-stats">
        <div class="pstat"><span class="pstat-k">HTTP</span><span class="pstat-v ${httpClass(d.status)}">${Number(d.status)}</span></div>
        <div class="pstat"><span class="pstat-k">TTFB</span><span class="pstat-v txt-cyan">${Number(d.ttfbMs).toFixed(2)} ms</span></div>
        <div class="pstat"><span class="pstat-k">Total</span><span class="pstat-v">${Number(d.latencyMs).toFixed(2)} ms</span></div>
        <div class="pstat"><span class="pstat-k">Size</span><span class="pstat-v">${fmtBytes(d.bytes)}</span></div>
        <div class="pstat"><span class="pstat-k">H1</span><span class="pstat-v">${d.h1Count}</span></div>
        <div class="pstat"><span class="pstat-k">JSON-LD</span><span class="pstat-v">${d.jsonLdValid}/${d.jsonLdCount}</span></div>
        <div class="pstat"><span class="pstat-k">Leaks</span><span class="pstat-v ${d.stagingLeaks === 0 ? 'txt-ok' : 'txt-err'}">${d.stagingLeaks}</span></div>
      </div>
      ${preview}
      <div class="hdr-list">
        ${hdrs.map(([k, v]) => `<div class="hdr-k">${esc(k)}</div><div class="hdr-v">${esc(v)}</div>`).join('')}
      </div>
    `;
  } catch (err) {
    out.innerHTML = `<div class="empty-line txt-err">Error: ${esc(err.message)}</div>`;
  }
}

async function runFullScan() {
  const btn = $('#btn-rescan');
  btn.disabled = true;
  btn.textContent = 'Scanning';
  try {
    const [aRes, rRes] = await Promise.all([
      fetch('/seo/api/audit', { cache: 'no-store' }),
      fetch('/seo/api/routes', { cache: 'no-store' }),
    ]);
    state.audit = await aRes.json();
    state.routes = await rRes.json();
    renderSummary();
    renderDomains();
    renderChecks();
    renderRoutes();
  } catch (err) {
    $('#meta-line').textContent = `Scan error: ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Rescan';
  }
}

function wireEvents() {
  $('#btn-rescan').addEventListener('click', runFullScan);
  $('#btn-clear-domain').addEventListener('click', () => {
    state.domainFilter = null;
    renderDomains();
    renderChecks();
  });
  $('#btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ audit: state.audit, routes: state.routes }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fadhil-seo-audit-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });

  document.querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.statusFilter = btn.dataset.status;
      document.querySelectorAll('[data-status]').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderChecks();
    });
  });

  document.querySelectorAll('[data-rgroup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.routeGroup = btn.dataset.rgroup;
      document.querySelectorAll('[data-rgroup]').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderRoutes();
    });
  });

  $('#check-search').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderChecks();
  });

  $('#probe-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runProbe($('#probe-input').value);
  });

  document.querySelectorAll('.qbtn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.path;
      $('#probe-input').value = p;
      runProbe(p);
    });
  });
}

wireEvents();
runFullScan();
runProbe('/');
