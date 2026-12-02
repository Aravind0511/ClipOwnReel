/**
 * ClipOwn Automated Frontend & Live Integration Verification Suite
 * Uses only built-in Node.js modules (node:test, node:assert/strict) — zero npm dependencies.
 * Run:
 *   node --test frontend/tests/test_frontend.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(FRONTEND_DIR, '..');
const BACKEND_DIR = path.join(REPO_ROOT, 'backend');
const DIST_DIR = path.join(FRONTEND_DIR, 'dist');
const SRC_DIR = path.join(FRONTEND_DIR, 'src');

const NPM_CMD = process.platform === 'win32' ? 'cmd.exe' : 'npm';

function runNpm(args, extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  if (!('VITE_API_BASE_URL' in extraEnv)) delete env.VITE_API_BASE_URL;
  if (!('API_BASE_URL' in extraEnv)) delete env.API_BASE_URL;

  const cmdArgs = process.platform === 'win32' ? ['/d', '/s', '/c', 'npm', ...args] : args;
  const res = spawnSync(NPM_CMD, cmdArgs, {
    cwd: FRONTEND_DIR,
    env,
    encoding: 'utf8',
  });
  return res;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttpReady(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(url);
      if (resp.status >= 200 && resp.status < 500) {
        return resp;
      }
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr ? lastErr.message : 'unknown error'}`);
}

function stopChildProcess(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.killed) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      if (process.platform === 'win32' && child.pid) {
        try {
          execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
        } catch (_) {}
      } else {
        try {
          child.kill('SIGKILL');
        } catch (_) {}
      }
      resolve();
    }, 3000);

    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    if (process.platform === 'win32' && child.pid) {
      try {
        execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch (_) {
        try { child.kill(); } catch (_) {}
      }
    } else {
      try {
        child.kill('SIGTERM');
      } catch (_) {
        resolve();
      }
    }
  });
}

test('1. Frontend production build (clean + VITE_API_BASE_URL trailing-slash strip + restore) and syntax check', () => {
  const buildWithUrl = runNpm(['run', 'build'], {
    VITE_API_BASE_URL: 'https://example-run.a.run.app/',
  });
  assert.equal(buildWithUrl.status, 0, `Build with VITE_API_BASE_URL failed: ${buildWithUrl.stderr || buildWithUrl.stdout}`);

  const injectedConfig = fs.readFileSync(path.join(DIST_DIR, 'config.js'), 'utf8');
  assert.match(injectedConfig, /"API_BASE_URL":\s*"https:\/\/example-run\.a\.run\.app"/);
  assert.doesNotMatch(injectedConfig, /https:\/\/example-run\.a\.run\.app\//);

  // Restore clean same-origin build (no Catalyst/Render/example URLs)
  const cleanBuild = runNpm(['run', 'build']);
  assert.equal(cleanBuild.status, 0, `Clean build failed: ${cleanBuild.stderr || cleanBuild.stdout}`);
  assert.match(cleanBuild.stdout, /10 core assets verified/);

  const cleanConfig = fs.readFileSync(path.join(DIST_DIR, 'config.js'), 'utf8');
  assert.match(cleanConfig, /"API_BASE_URL":\s*""/);
  assert.doesNotMatch(cleanConfig, /catalyst|appsail|onslate|onrender|example-run/i);

  const distIndex = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
  assert.match(distIndex, /<script src="config\.js"><\/script>\s*<script src="static\/js\/app\.js/);

  const checkRes = runNpm(['run', 'check']);
  assert.equal(checkRes.status, 0, `npm run check failed: ${checkRes.stderr || checkRes.stdout}`);
});

test('2. firebase.json & .firebaserc.example validity', () => {
  const firebaseJsonPath = path.join(REPO_ROOT, 'firebase.json');
  const firebasercExamplePath = path.join(REPO_ROOT, '.firebaserc.example');

  assert.equal(fs.existsSync(firebaseJsonPath), true, 'firebase.json must exist');
  assert.equal(fs.existsSync(firebasercExamplePath), true, '.firebaserc.example must exist');
  assert.equal(fs.existsSync(path.join(REPO_ROOT, '.firebaserc')), false, '.firebaserc must not be committed with fake project ID');

  const fb = JSON.parse(fs.readFileSync(firebaseJsonPath, 'utf8'));
  assert.equal(fb.hosting.public, 'frontend/dist');

  const rewrites = fb.hosting.rewrites || [];
  assert.ok(rewrites.some((r) => r.source === '**' && r.destination === '/index.html'), 'SPA rewrite missing');

  const headerRules = fb.hosting.headers || [];
  const hasNoCacheFor = (src) =>
    headerRules.some(
      (rule) =>
        rule.source === src &&
        (rule.headers || []).some(
          (h) => h.key.toLowerCase() === 'cache-control' && h.value.includes('no-cache') && h.value.includes('no-store')
        )
    );
  assert.ok(hasNoCacheFor('/index.html'), '/index.html must have no-cache, no-store');
  assert.ok(hasNoCacheFor('/config.js'), '/config.js must have no-cache, no-store');

  const globalRule = headerRules.find((r) => r.source === '**');
  assert.ok(globalRule, 'Global ** security header rule missing');
  const secKeys = new Set((globalRule.headers || []).map((h) => h.key.toLowerCase()));
  assert.ok(secKeys.has('x-content-type-options'));
  assert.ok(secKeys.has('x-frame-options'));
  assert.ok(secKeys.has('referrer-policy'));

  const fbRc = JSON.parse(fs.readFileSync(firebasercExamplePath, 'utf8'));
  assert.equal(fbRc.projects.default, 'YOUR_FIREBASE_PROJECT_ID');
});

test('3. frontend/src/index.html & frontend/src/js/app.js regression & DOM ID checks', () => {
  const indexHtml = fs.readFileSync(path.join(SRC_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(SRC_DIR, 'js', 'app.js'), 'utf8');

  // Lucide pinned with SRI (no @latest)
  assert.doesNotMatch(indexHtml, /lucide@latest/i);
  assert.match(indexHtml, /https:\/\/unpkg\.com\/lucide@0\.468\.0\/dist\/umd\/lucide\.min\.js/);
  assert.match(indexHtml, /integrity="sha384-[A-Za-z0-9+/=]+"/);
  assert.match(indexHtml, /crossorigin="anonymous"/);

  // JSZip vendored in src and dist
  assert.ok(fs.existsSync(path.join(SRC_DIR, 'js', 'jszip.min.js')));
  assert.ok(fs.existsSync(path.join(DIST_DIR, 'static', 'js', 'jszip.min.js')));

  // Zero query-string cookie leaks or legacy hosting strings
  assert.doesNotMatch(appJs, /\?ig_cookie=|&ig_cookie=|appendIgCookieParam/i);
  assert.doesNotMatch(appJs, /catalyst|appsail|onslate|deploy to render|onrender\.com/i);

  // Header-based cookie auth, X-File-Size fallback, TypeError cross-browser fallback
  assert.match(appJs, /function getCookieHeaders/);
  assert.match(appJs, /headers\['X-IG-Cookie'\]\s*=\s*clientCookie/);
  assert.match(appJs, /response\.headers\.get\('Content-Length'\)\s*\|\|\s*response\.headers\.get\('X-File-Size'\)/);
  assert.match(appJs, /if\s*\(err instanceof TypeError\)/);
  assert.doesNotMatch(appJs, /err instanceof TypeError\s*&&\s*err\.message\.includes\('fetch'\)/);

  // /api/download-zip fallback sends upstream source URLs (not /api/download wrapper URLs)
  assert.match(appJs, /rawSourceUrl\s*=\s*item\.video_url\s*\|\|\s*item\.url/);
  assert.match(appJs, /rawSourceUrl\s*=\s*item\.image_url\s*\|\|\s*item\.url\s*\|\|\s*item\.thumbnail/);
  assert.match(appJs, /items:\s*succeededItems\.map\(/);
  assert.match(appJs, /url:\s*s\.url/);

  // Every DOM element ID looked up in app.js must exist in index.html
  const htmlIds = new Set([...indexHtml.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]));
  const jsIds = [...new Set([...appJs.matchAll(/document\.getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]))];
  assert.ok(jsIds.length > 50, `Expected >50 DOM IDs referenced in app.js, got ${jsIds.length}`);
  const missingIds = jsIds.filter((id) => !htmlIds.has(id));
  assert.deepEqual(missingIds, [], `Missing DOM element IDs in index.html: ${missingIds.join(', ')}`);
});

test('4. Live Integration: serve.mjs + uvicorn backend HTTP & CORS verification', async () => {
  const frontendPort = 4173;
  const backendPort = await getFreePort();
  const frontendOrigin = `http://127.0.0.1:${frontendPort}`;
  const backendBase = `http://127.0.0.1:${backendPort}`;

  const frontendProc = spawn(process.execPath, [path.join(FRONTEND_DIR, 'scripts', 'serve.mjs')], {
    cwd: FRONTEND_DIR,
    env: { ...process.env, PORT: String(frontendPort), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const backendProc = spawn(
    'py',
    ['-3.11', '-m', 'uvicorn', 'app:app', '--host', '127.0.0.1', '--port', String(backendPort)],
    {
      cwd: BACKEND_DIR,
      env: {
        ...process.env,
        CLIPOWN_ENV: 'production',
        CLIPOWN_ENABLE_DIAG: 'false',
        CORS_ORIGINS: frontendOrigin,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  try {
    await waitForHttpReady(`${frontendOrigin}/`);
    await waitForHttpReady(`${backendBase}/api/health`);

    // 1. Frontend assets served with HTTP 200 + SPA fallback
    const assetPaths = [
      '/',
      '/config.js',
      '/static/js/app.js',
      '/static/css/styles.css',
      '/favicon.ico',
      '/favicon.png',
      '/nonexistent-spa-route',
    ];
    for (const p of assetPaths) {
      const res = await fetch(`${frontendOrigin}${p}`);
      assert.equal(res.status, 200, `Expected 200 for ${p}, got ${res.status}`);
      await res.arrayBuffer();
    }

    // 2. Backend /api/health
    const healthRes = await fetch(`${backendBase}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.version, '1.2.4');

    // 3. Backend /api/system-diag returns 404 by default
    const diagRes = await fetch(`${backendBase}/api/system-diag`);
    assert.equal(diagRes.status, 404);
    await diagRes.arrayBuffer();

    // 4. CORS preflight OPTIONS /api/fetch-info with Origin and X-IG-Cookie
    const corsRes = await fetch(`${backendBase}/api/fetch-info`, {
      method: 'OPTIONS',
      headers: {
        Origin: frontendOrigin,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'X-IG-Cookie',
      },
    });
    assert.equal(corsRes.status, 200);
    assert.equal(corsRes.headers.get('access-control-allow-origin'), frontendOrigin);
    assert.match(corsRes.headers.get('access-control-allow-headers') || '', /x-ig-cookie/i);

    // 5. Disallowed origin receives no Access-Control-Allow-Origin header
    const badCorsRes = await fetch(`${backendBase}/api/health`, {
      headers: { Origin: 'https://evil-site.example' },
    });
    assert.equal(badCorsRes.headers.get('access-control-allow-origin'), null);
    await badCorsRes.arrayBuffer();
  } finally {
    await stopChildProcess(frontendProc);
    await stopChildProcess(backendProc);
  }
});
