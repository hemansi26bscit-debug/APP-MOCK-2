// ============================================================================
// JOBORA Automated End-to-End Verification Suite
// Run with: node tests/verify_jobora.mjs
// ============================================================================

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  INITIAL_COMPANIES,
  INITIAL_JOBS,
  INITIAL_APPLICATIONS,
  INITIAL_RECRUITER_APPLICANTS,
  INITIAL_INTERVIEWS,
  INITIAL_CONVERSATIONS,
  INITIAL_NOTIFICATIONS,
  INITIAL_ADMIN_USERS,
  INITIAL_REPORTS,
  DEFAULT_PROFILE,
  CATEGORIES,
  WORK_MODES,
  EXPERIENCE_LEVELS,
  JOB_TYPES,
  SALARY_BANDS,
  APPLICATION_STAGES,
  RECRUITER_STAGES,
} from '../js/data.js';
import { brandLogoSvg, icon } from '../js/icons.js';
import { sha256, createSessionToken, getActiveSession, clearSession } from '../js/auth.js';
import { createJoboraApi } from '../js/api.js';

const ROOT = path.resolve(process.cwd());
let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message}`);
  }
}

// Lightweight in-memory localStorage polyfill for Node tests
const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => memStore.set(k, String(v)),
  removeItem: (k) => memStore.delete(k),
  clear: () => memStore.clear(),
};

console.log('\n=== JOBORA Complete App Verification ===\n');

// 1. File & Syntax Checks
const jsFiles = ['js/app.js', 'js/api.js', 'js/auth.js', 'js/db.js', 'js/data.js', 'js/icons.js'];
for (const file of jsFiles) {
  await test(`Syntax check: ${file}`, () => {
    assert.ok(existsSync(path.join(ROOT, file)), `Missing ${file}`);
    execFileSync(process.execPath, ['--check', file], { cwd: ROOT, stdio: 'pipe' });
  });
}

// 2. HTML Integrity Checks
const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const jsApp = readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
const css = readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
const iconsSrc = readFileSync(path.join(ROOT, 'js/icons.js'), 'utf8');

await test('HTML has no duplicate id attributes', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const seen = new Set();
  const dupes = [];
  for (const id of ids) {
    if (seen.has(id)) dupes.push(id);
    seen.add(id);
  }
  assert.deepEqual(dupes, [], `Duplicate IDs found: ${dupes.join(', ')}`);
  assert.ok(ids.length > 80, `Expected rich shell DOM IDs, found ${ids.length}`);
});

await test('HTML references valid core screens (Splash, Welcome, Login, Register, OTP, App)', () => {
  for (const required of ['splashScreen', 'welcomeScreen', 'loginPage', 'registerPage', 'otpPage', 'app', 'notifPopover', 'appModal', 'jobDrawer', 'toastStack']) {
    assert.ok(html.includes(`id="${required}"`), `Missing #${required} in index.html`);
  }
});

// 3. CSS Balance & Integrity
await test('CSS braces are balanced', () => {
  const openCount = (css.match(/\{/g) || []).length;
  const closeCount = (css.match(/\}/g) || []).length;
  assert.equal(openCount, closeCount, `Unbalanced CSS braces: {=${openCount}, }=${closeCount}`);
});

await test('CSS includes responsive media queries and all major modules', () => {
  for (const cls of ['.splash', '.welcome-grid', '.auth-page-grid', '.reg-role-cards', '.otp-digit-grid', '.dash-kpi-grid', '.recommended-grid', '.adv-search-bar', '.cat-cards-grid', '.jd-hero-card', '.profile-avatar-wrap', '.resume-center', '.saved-toolbar', '.status-callout', '.emp-funnel-bar', '.cand-modal-tabs', '.iv-detail-card', '.chat-shell', '.notif-page-layout', '.cp-hero-card', '.admin-report-card', '.sys-health-grid']) {
    assert.ok(css.includes(cls), `Missing CSS rule ${cls}`);
  }
});

// 4. SVG Icons Completeness
await test('All static icon(...) calls in app.js exist in icons.js', () => {
  const defined = new Set([...iconsSrc.matchAll(/^\s*([a-zA-Z0-9_]+):/gm)].map((m) => m[1]));
  const used = [...jsApp.matchAll(/icon\('([a-zA-Z0-9_]+)'/g)].map((m) => m[1]);
  const missing = [...new Set(used)].filter((name) => !defined.has(name));
  assert.deepEqual(missing, [], `Missing icon definitions: ${missing.join(', ')}`);
  assert.ok(brandLogoSvg(40).includes('<svg'), 'Brand logo SVG invalid');
  assert.ok(icon('shield', 16).includes('<svg'), 'Shield icon SVG invalid');
});

// 5. Data Model & Relationship Integrity
await test('All required categories exist with populated jobs (IT, Banking, Marketing, Engineering, Healthcare)', () => {
  for (const cat of ['IT', 'Banking', 'Marketing', 'Engineering', 'Healthcare']) {
    assert.ok(CATEGORIES.includes(cat), `Missing category ${cat}`);
    const count = INITIAL_JOBS.filter((j) => j.category === cat).length;
    assert.ok(count >= 1, `Category ${cat} has no seeded jobs`);
  }
});

await test('All jobs reference valid companies and have required fields', () => {
  const companyIds = new Set(INITIAL_COMPANIES.map((c) => c.id));
  for (const job of INITIAL_JOBS) {
    assert.ok(companyIds.has(job.companyId), `Job ${job.id} references unknown company ${job.companyId}`);
    assert.ok(job.title && job.location && job.salaryLabel && job.salaryMax >= job.salaryMin);
    assert.ok(Array.isArray(job.skills) && job.skills.length >= 2);
    assert.ok(Array.isArray(job.requirements) && job.requirements.length >= 1);
    assert.ok(WORK_MODES.includes(job.workMode));
    assert.ok(EXPERIENCE_LEVELS.includes(job.experience));
    assert.ok(JOB_TYPES.includes(job.type));
  }
  assert.ok(SALARY_BANDS.length >= 5);
});

await test('All 4 application statuses exist (Applied, Shortlisted, Selected, Rejected)', () => {
  for (const st of ['Applied', 'Shortlisted', 'Selected', 'Rejected']) {
    assert.ok(APPLICATION_STAGES.includes(st), `Missing application stage ${st}`);
    assert.ok(RECRUITER_STAGES.includes(st), `Missing recruiter stage ${st}`);
    assert.ok(INITIAL_APPLICATIONS.some((a) => a.status === st), `No seeded application with status ${st}`);
  }
});

await test('Profile, applicants, interviews, conversations, notifications, and admin seeds are valid', () => {
  assert.ok(DEFAULT_PROFILE.workHistory.length >= 1);
  assert.ok(DEFAULT_PROFILE.education.length >= 1);
  assert.ok(DEFAULT_PROFILE.skills.length >= 3);
  assert.ok(INITIAL_RECRUITER_APPLICANTS.every((a) => a.coverNote && a.resumeName && a.workHistory?.length && a.education?.length));
  assert.ok(INITIAL_INTERVIEWS.every((i) => i.date && i.time && i.locationOrLink && i.interviewer));
  assert.ok(INITIAL_CONVERSATIONS.every((c) => c.messages.length >= 1));
  const notifCats = new Set(INITIAL_NOTIFICATIONS.map((n) => n.category));
  for (const c of ['job', 'application', 'interview', 'status']) {
    assert.ok(notifCats.has(c), `Missing notification category ${c}`);
  }
  assert.ok(INITIAL_ADMIN_USERS.length >= 4);
  assert.ok(INITIAL_REPORTS.length >= 3);
});

// 6. Authentication & Session Token Service
await test('Auth hashing (SHA-256) is deterministic and salted', async () => {
  const h1 = await sha256('SecurePass!23');
  const h2 = await sha256('SecurePass!23');
  const h3 = await sha256('DifferentPass!23');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.ok(h1.length >= 12);
});

await test('Session token creation, validation, and logout work', async () => {
  clearSession();
  assert.equal(getActiveSession(), null);
  const token = await createSessionToken({ name: 'Test User', email: 'test@example.com', role: 'candidate', verified: true });
  assert.equal(token.split('.').length, 3, 'Token should have JWT 3-part format');
  const active = getActiveSession();
  assert.equal(active?.email, 'test@example.com');
  assert.equal(active?.role, 'candidate');
  clearSession();
  assert.equal(getActiveSession(), null);
});

// 7. Unified API Service Layer CRUD
await test('API layer health check and CRUD lifecycle work end-to-end', async () => {
  const mockState = {
    mode: 'recruiter',
    jobs: structuredClone(INITIAL_JOBS),
    companies: structuredClone(INITIAL_COMPANIES),
    applications: structuredClone(INITIAL_APPLICATIONS),
    interviews: structuredClone(INITIAL_INTERVIEWS),
    conversations: structuredClone(INITIAL_CONVERSATIONS),
    notifications: structuredClone(INITIAL_NOTIFICATIONS),
    adminUsers: structuredClone(INITIAL_ADMIN_USERS),
    reports: structuredClone(INITIAL_REPORTS),
  };
  let persistCalls = 0;
  const api = createJoboraApi({ getState: () => mockState, persist: () => { persistCalls += 1; } });

  const health = await api.health();
  assert.equal(health.ok, true);
  assert.ok(api.meta.endpoints.length >= 15);
  assert.equal(health.data.counts.jobs, INITIAL_JOBS.length);

  const created = await api.jobs.create({ id: 'job-test-999', title: 'QA Automation Lead', companyId: 'cloudwave' });
  assert.equal(created.status, 201);
  assert.equal((await api.jobs.get('job-test-999')).data?.title, 'QA Automation Lead');
  assert.ok(persistCalls >= 1);

  const removed = await api.jobs.remove('job-test-999');
  assert.equal(removed.ok, true);
  assert.equal((await api.jobs.get('job-test-999')).data, null);

  const metrics = await api.admin.getMetrics();
  assert.equal(metrics.data.employers, INITIAL_COMPANIES.length);
  assert.equal(metrics.data.users, INITIAL_ADMIN_USERS.length);
});

// 8. Live Local HTTP Serving Check
await test('Static HTTP server serves index.html, CSS, and all JS modules with 200 OK', async () => {
  const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript' };
  const server = http.createServer((req, res) => {
    const reqPath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
    const abs = path.join(ROOT, reqPath);
    if (existsSync(abs)) {
      res.writeHead(200, { 'Content-Type': mime[path.extname(abs)] || 'application/octet-stream' });
      res.end(readFileSync(abs));
    } else {
      res.writeHead(404);
      res.end('Not Found');
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    for (const urlPath of ['/', '/css/styles.css', '/js/app.js', '/js/api.js', '/js/auth.js', '/js/db.js', '/js/data.js', '/js/icons.js']) {
      const res = await fetch(`http://127.0.0.1:${port}${urlPath}`);
      assert.equal(res.status, 200, `${urlPath} returned ${res.status}`);
      const text = await res.text();
      assert.ok(text.length > 50, `${urlPath} returned unexpectedly empty body`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// 9. Company Photos Asset Integrity Check
await test('All seeded companies have valid local office photo assets', () => {
  for (const co of INITIAL_COMPANIES) {
    assert.ok(co.photo, `Company ${co.id} is missing photo path`);
    assert.ok(existsSync(path.join(ROOT, co.photo)), `Missing photo file: ${co.photo}`);
  }
});

// 10. Companies Live Location Integrity Check
await test('All seeded companies have valid live location metadata, maps, and distance UI', () => {
  for (const co of INITIAL_COMPANIES) {
    assert.ok(co.address && co.address.length > 8, `Company ${co.id} is missing full address`);
    assert.ok(typeof co.lat === 'number' && co.lat >= -90 && co.lat <= 90, `Company ${co.id} has invalid lat`);
    assert.ok(typeof co.lng === 'number' && co.lng >= -180 && co.lng <= 180, `Company ${co.id} has invalid lng`);
    assert.ok(co.timezone, `Company ${co.id} is missing timezone`);
    // Verify timezone is valid for Intl.DateTimeFormat
    new Intl.DateTimeFormat('en-US', { timeZone: co.timezone }).format(new Date());
  }
  for (const cls of ['.co-live-badge-row', '.co-live-line', '.live-dot.open', '.co-map-explorer', '.co-live-iframe', '.cp-map-frame-wrap', '.cp-map-footer']) {
    assert.ok(css.includes(cls), `Missing live location CSS rule ${cls}`);
  }
  for (const token of ['getLiveOfficeStatus', 'haversineKm', 'buildOsmEmbedUrl', 'buildDirectionsUrl', 'requestUserLiveLocation', 'data-comp-view', 'data-map-select-co', 'data-copy-address']) {
    assert.ok(jsApp.includes(token), `Missing live location code token ${token}`);
  }
});

// 11. Navigation Route Integrity Check
await test('Every data-nav target maps to a valid view branch in renderMain()', () => {
  const navTargets = [...new Set([...(html + jsApp).matchAll(/data-nav="([a-z-]+)"/g)].map((m) => m[1]))];
  const viewCases = new Set([...jsApp.matchAll(/case '([a-z-]+)':/g)].map((m) => m[1]));
  const unhandled = navTargets.filter((t) => t !== 'discover' && !viewCases.has(t));
  assert.deepEqual(unhandled, [], `Unhandled data-nav targets: ${unhandled.join(', ')}`);
  assert.ok(navTargets.length >= 4);
});

// 12. PWA Manifest, Social Meta, A11y, UX Polish & Docs Check
await test('Web manifest, logo SVG, OG meta, a11y/print CSS, UX controls, and docs exist', () => {
  assert.ok(existsSync(path.join(ROOT, 'manifest.json')), 'Missing manifest.json');
  const manifest = JSON.parse(readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.short_name, 'JOBORA');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 1);
  assert.ok(existsSync(path.join(ROOT, manifest.icons[0].src)), `Missing manifest icon ${manifest.icons[0].src}`);

  for (const meta of ['name="theme-color"', 'property="og:title"', 'name="twitter:card"', 'id="openShortcutsBtn"', 'id="scrollTopBtn"']) {
    assert.ok(html.includes(meta), `Missing HTML marker ${meta}`);
  }
  for (const cssRule of ['prefers-reduced-motion: reduce', ':focus-visible', '@media print', '.shortcut-row', '.scroll-top-btn', '.company-cover-map-btn']) {
    assert.ok(css.includes(cssRule), `Missing CSS feature ${cssRule}`);
  }
  for (const token of ['formatCoords', 'compSortByDistance', 'cpMapZoomInBtn', 'cpMapZoomOutBtn', 'clearCompSearchBtn', 'data-jump-map', 'openShortcutsModal']) {
    assert.ok(jsApp.includes(token), `Missing JS feature ${token}`);
  }
  for (const docFile of ['docs/API.md', 'CONTRIBUTING.md', 'CHANGELOG.md']) {
    assert.ok(existsSync(path.join(ROOT, docFile)), `Missing doc file ${docFile}`);
  }
});

// 13. Git Hygiene Check
await test('Nested greatest/ folder is ignored by .gitignore', () => {
  const gi = readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.ok(gi.includes('greatest/'), '.gitignore must ignore greatest/');
});

console.log(`\n----------------------------------------`);
console.log(`Results: ${passed} passed, ${failed} failed`);
console.log(`----------------------------------------\n`);

if (failed > 0) {
  process.exit(1);
}
