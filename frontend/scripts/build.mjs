import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(FRONTEND_ROOT, 'src');
const MUSIC_FRONTEND_DIR = path.resolve(FRONTEND_ROOT, '..', 'music', 'frontend');
const PUBLIC_DIR = path.join(FRONTEND_ROOT, 'public');
const DIST_DIR = path.join(FRONTEND_ROOT, 'dist');

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function normalizeBaseUrl(raw) {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function build() {
  // Load local .env if present (process/CI environment variables take precedence)
  loadEnvFile(path.join(FRONTEND_ROOT, '.env'));

  const apiBaseUrl = normalizeBaseUrl(
    process.env.VITE_API_BASE_URL || process.env.API_BASE_URL || ''
  );

  // Clean and recreate dist/
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST_DIR, 'static', 'css'), { recursive: true });
  fs.mkdirSync(path.join(DIST_DIR, 'static', 'js'), { recursive: true });

  // 1. Copy public static assets (images, favicons)
  copyDirRecursive(PUBLIC_DIR, DIST_DIR);

  // 2. Copy CSS & JS sources into dist/static/
  copyDirRecursive(path.join(SRC_DIR, 'css'), path.join(DIST_DIR, 'static', 'css'));
  copyDirRecursive(path.join(SRC_DIR, 'js'), path.join(DIST_DIR, 'static', 'js'));
  if (fs.existsSync(MUSIC_FRONTEND_DIR)) {
    copyDirRecursive(path.join(MUSIC_FRONTEND_DIR, 'css'), path.join(DIST_DIR, 'static', 'css'));
    copyDirRecursive(path.join(MUSIC_FRONTEND_DIR, 'js'), path.join(DIST_DIR, 'static', 'js'));
  }

  // 3. Emit runtime configuration script injected from build environment variables
  const configPayload = { API_BASE_URL: apiBaseUrl };
  const configScript = `// Auto-generated at build time by scripts/build.mjs\nwindow.__CLIPOWN_CONFIG__ = Object.freeze(${JSON.stringify(configPayload, null, 2)});\n`;
  fs.writeFileSync(path.join(DIST_DIR, 'config.js'), configScript, 'utf8');

  // 4. Process HTML pages and ensure config.js loads before page scripts
  const htmlPages = ['index.html', 'reels.html', 'youtube.html', 'products.html', 'tools.html'];
  for (const page of htmlPages) {
    const srcPath = path.join(SRC_DIR, page);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing source HTML page: src/${page}`);
    }
    let html = fs.readFileSync(srcPath, 'utf8');
    if (!html.includes('config.js')) {
      html = html.replace('</body>', '    <script src="config.js"></script>\n</body>');
    }
    // Ensure config.js is loaded before app.js / home.js / youtube.js
    html = html.replace(
      /(<script\s+src=["']static\/js\/(?:app|home|youtube|shared-nav)\.js[^"']*["']><\/script>)/i,
      (match) => (html.includes('<script src="config.js"></script>\n    ' + match) ? match : `<script src="config.js"></script>\n    ${match}`)
    );
    // Deduplicate config.js if both matched
    const cfgMatches = html.match(/<script src="config\.js"><\/script>/g) || [];
    if (cfgMatches.length > 1) {
      let seen = false;
      html = html.replace(/<script src="config\.js"><\/script>\s*/g, (m) => {
        if (!seen) { seen = true; return m; }
        return '';
      });
    }
    fs.writeFileSync(path.join(DIST_DIR, page), html, 'utf8');
  }

  const musicSrc = path.join(MUSIC_FRONTEND_DIR, 'music.html');
  if (fs.existsSync(musicSrc)) {
    let musicHtml = fs.readFileSync(musicSrc, 'utf8');
    const musicScriptPattern = /(<script\s+src=["']static\/js\/music\.js[^"']*["']><\/script>)/i;
    if (musicScriptPattern.test(musicHtml)) {
      musicHtml = musicHtml.replace(
        musicScriptPattern,
        '<script src="config.js"></script>\n    $1'
      );
    }
    fs.writeFileSync(path.join(DIST_DIR, 'music.html'), musicHtml, 'utf8');
  }

  // 5. Verify required output assets exist in dist/
  const requiredOutputs = [
    'index.html',
    'reels.html',
    'youtube.html',
    'products.html',
    'tools.html',
    'music.html',
    'config.js',
    'favicon.ico',
    'favicon.png',
    'static/css/styles.css',
    'static/css/shared-nav.css',
    'static/css/home.css',
    'static/css/youtube.css',
    'static/css/music.css',
    'static/js/app.js',
    'static/js/home.js',
    'static/js/youtube.js',
    'static/js/url-detector.js',
    'static/js/shared-nav.js',
    'static/js/music.js',
    'static/js/jszip.min.js',
    'static/images/clipown-logo.jpg',
    'static/images/favicon.ico',
    'static/images/favicon.png',
  ];
  for (const rel of requiredOutputs) {
    const target = path.join(DIST_DIR, rel);
    if (!fs.existsSync(target)) {
      throw new Error(`Build verification failed: missing output file ${rel}`);
    }
  }

  // 6. Verify dist/config.js accurately reflects current environment (no stale URLs)
  const emittedConfig = fs.readFileSync(path.join(DIST_DIR, 'config.js'), 'utf8');
  if (!emittedConfig.includes(`"API_BASE_URL": ${JSON.stringify(apiBaseUrl)}`)) {
    throw new Error('Build verification failed: dist/config.js API_BASE_URL mismatch');
  }
  if (!apiBaseUrl && /https?:\/\//i.test(emittedConfig)) {
    throw new Error('Build verification failed: dist/config.js contains stale URL while API_BASE_URL is unset');
  }

  console.log(
    `[ClipOwn Frontend] Built dist/ cleanly (${requiredOutputs.length} core assets verified, API_BASE_URL=${apiBaseUrl || '<same-origin>'})`
  );
}

build();
