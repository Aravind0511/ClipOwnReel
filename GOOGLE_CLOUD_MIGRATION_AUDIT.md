# ClipOwn — Google Cloud Migration Pre-Modification Audit (R1)

**Audit Date:** 2026-12-02  
**Repository:** `c:\Users\aravi\Documents\AntiGravity\ClipOwn` (`origin`: `https://github.com/Aravind0511/ClipOwnReel.git`)  
**Checked-Out Branch:** `zoho-catalyst-prep` (`main` untouched per R7)  
**Target Architecture:** Frontend on **Firebase Hosting** (`frontend/dist/`) + Backend on **Google Cloud Run** (`backend/` container)  
**Storage Evaluation Summary:** **Google Cloud Storage (GCS) is NOT required.**

---

## 1. Existing Architecture

### 1.1 Repository Layout & Git State

At audit time, the repository is checked out on branch `zoho-catalyst-prep` with a clean working tree (`main` and `production` exist locally and on `origin`, untouched). There are **28 Git-tracked files** plus several untracked/gitignored build and packaging artifacts on disk:

- **Root (6 tracked files):** `.gitignore`, `README.md`, `Procfile`, `render.yaml`, `generate_documentation_pdf.py`, `ClipOwn_Full_Documentation.pdf`
- **Backend (`backend/`, 9 tracked files):** `app.py`, `extractor.py`, `ffmpeg_utils.py`, `trimmer.py`, `requirements.txt`, `Dockerfile`, `.dockerignore`, `.env.example`, `app-config.json`
- **Frontend (`frontend/`, 13 tracked files):** `package.json`, `.env.example`, `scripts/build.mjs`, `scripts/serve.mjs`, `public/favicon.ico`, `public/favicon.png`, `public/static/images/clipown-logo.jpg`, `public/static/images/favicon.ico`, `public/static/images/favicon.png`, `src/index.html`, `src/css/styles.css`, `src/js/app.js`, `src/js/jszip.min.js`
- **Untracked / gitignored artifacts on disk:**
  - `bin/ffmpeg.exe` (87.64 MB, gitignored at `.gitignore:18`)
  - `frontend/dist/` (gitignored at `.gitignore:20`, currently built with `config.js` pointing to Catalyst AppSail)
  - `backend/clipown-backend.zip` (53.87 MB, untracked AppSail deployment bundle; matched by `*.zip` in `.gitignore:15`)
  - `frontend/clipown-slate-frontend.zip` (326.9 KB, untracked Catalyst Slate deployment bundle; matched by `*.zip` in `.gitignore:15`)
  - `__pycache__/`, `backend/__pycache__/`
  - No `.env`, `frontend/.env`, `backend/.env`, `cookies.txt`, or `clipown_cookies.txt` files exist in the workspace.
  - No `firebase.json` or `.firebaserc` exists yet.

### 1.2 Frontend Architecture (`frontend/`)

ClipOwn's frontend is a **zero-framework vanilla HTML5 / CSS3 / ES6+ Single-Page Application** with a zero-dependency Node.js build pipeline (`engines.node >= 18.0.0`):

1. **Source (`frontend/src/`):**
   - `frontend/src/index.html` (926 lines): Semantic HTML5 structure, downloader input/result/carousel/trimmer/progress sections, Settings/Privacy/Terms/Image Lightbox modals, Google Fonts (`Outfit`, `Plus Jakarta Sans`), unpinned Lucide Icons (`unpkg.com/lucide@latest`), `static/js/jszip.min.js`, and `static/js/app.js`.
   - `frontend/src/css/styles.css` (3,864 lines): Dark glassmorphism theme (`--bg-main: #090a11`), Instagram gradient accents, 11 CSS `@keyframes` animations, and responsive `@media` queries (`900px`, `640px`, `600px`, `380px`).
   - `frontend/src/js/app.js` (2,362 lines): Client-side validation, clipboard paste, sample Reel runner, GitHub Pages demo fallback, API client (`getEndpointUrl`, `buildMediaQuery`, `appendIgCookieParam`), `ReadableStream` download progress tracker, `JSZip` carousel packaging + `/api/download-zip` fallback, dual-range video/audio trimmer UI, lightbox viewer, cookie management (`localStorage`), and modals/toasts.
   - `frontend/src/js/jszip.min.js` (97.6 KB): Vendored minified `JSZip` library for client-side ZIP bundling.
2. **Build Pipeline (`frontend/scripts/build.mjs`, lines 1–115):**
   - Reads `frontend/.env` without overwriting existing process environment variables (`build.mjs:12-32, 54`).
   - Resolves `API_BASE_URL` from `VITE_API_BASE_URL || API_BASE_URL || ''` and strips trailing slashes (`build.mjs:48-58`).
   - Cleans and recreates `frontend/dist/`, copies `frontend/public/` -> `frontend/dist/`, `src/css/` -> `dist/static/css/`, and `src/js/` -> `dist/static/js/`.
   - Generates `frontend/dist/config.js` setting `window.__CLIPOWN_CONFIG__ = Object.freeze({ "API_BASE_URL": apiBaseUrl })` (`build.mjs:73-75`).
   - Injects `<script src="config.js"></script>` immediately before `static/js/app.js` in `frontend/dist/index.html` (`build.mjs:78-88`).
   - Verifies 10 core output assets in `frontend/dist/` (`build.mjs:91-108`).
3. **Local Preview Server (`frontend/scripts/serve.mjs`, lines 1–60):**
   - Node `http` static server serving `frontend/dist/` on `127.0.0.1:4173` with path-traversal protection, SPA fallback to `index.html`, and `Cache-Control: no-cache`.

### 1.3 Backend Architecture (`backend/`)

The backend is a **Python 3.11 FastAPI + Uvicorn** media extraction and transcoding API (`backend/app.py`, 1,004 lines):

1. **Extraction Engine (`backend/extractor.py`, 1,635 lines):**
   - Validates Instagram domains (`instagram.com`, `instagr.am`, `_is_valid_instagram_domain`, `extractor.py:1071-1087`) and normalizes URLs/shortcodes (`/reel/`, `/reels/`, `/p/`, `/tv/`, `/stories/`, `/share/`).
   - **Multi-layer extraction pipeline (`extract_instagram_media`, `extractor.py:1573-1635`):**
     1. **Authenticated Direct API (`extract_via_direct_api`, `extractor.py:835-1054`):** Uses `curl_cffi` (with Chrome TLS impersonation) or `requests` against `i.instagram.com/api/v1/media/{media_id}/info/` and `www.instagram.com/api/v1` with `X-IG-App-ID: 936619743392459` and `X-ASBD-ID: 198387`. Extracts `video_dash_manifest`, `clips_metadata`/`music_metadata` (`audio_asset_start_time_in_ms`), carousels, and high-res images.
     2. **`yt-dlp` + DASH + Polaris HTML fallback (`extract_via_ytdlp`, `extractor.py:1090-1570`):** Runs unauthenticated Chrome-impersonated extraction first (Pass 1), then authenticated Netscape cookie extraction (Pass 2), plus HTML scraping (`_fetch_html_with_impersonation`) for `video_dash_manifest`, Polaris SSR JSON (`extract_from_polaris_html`), music progressive URLs, and FFmpeg stream audio probing (`probe_url_has_audio`).
   - **In-memory metadata cache:** `MEDIA_REGISTRY` (`OrderedDict` capped at `MAX_REGISTRY_ENTRIES = 1000`, `extractor.py:56-115`) caches `audio_start_offset`, `duration_seconds`, and stream URLs by shortcode and stream URL so `/api/download`, `/api/stream`, `/api/trim-download`, and `/api/download-zip` can auto-resolve metadata.
2. **FFmpeg & Media Processing (`backend/ffmpeg_utils.py` 300 lines, `backend/trimmer.py` 152 lines):**
   - `ensure_ffmpeg()` (`ffmpeg_utils.py:48-110`): Checks system `ffmpeg` via `shutil.which("ffmpeg")` (used in Docker via `apt-get`), then `backend/bin/` and `../bin/`, then falls back to `imageio_ffmpeg.get_ffmpeg_exe()` (symlinking/copying to `clipown_bin/`).
   - `mux_video_audio()` (`ffmpeg_utils.py:220-262`): Directly muxes remote DASH video + audio URLs with `-c:v copy -c:a aac -shortest -movflags +faststart` (`timeout=60`), falling back to `download_stream_chunked()` (`timeout=35`) into `tempfile.gettempdir()` and local FFmpeg muxing.
   - `extract_mp3_audio()` (`ffmpeg_utils.py:265-300`): Extracts audio track to 192 kbps MP3 (`libmp3lame`, `timeout=60`), raising `NoAudioStreamError` if absent, with local download fallback.
   - `trim_media()` (`trimmer.py:23-152`): Downloads source video (and optional separate DASH audio) to `tempfile.gettempdir()`, trims between `[start, end]` (max 600s enforced in `app.py:601`), re-encodes video with `libx264 -preset ultrafast -crf 22` + `aac 192k` (or `libmp3lame 192k` for MP3), and returns the output temp file path.
3. **Temporary File Lifecycle & Preview Cache:**
   - **Intermediate download inputs** (`clipown_dl_<uuid>.{mp4,m4a}` from `ffmpeg_utils.py:126`): Cleaned in `finally` blocks inside `mux_video_audio()`, `extract_mp3_audio()`, and `trim_media()`.
   - **Output artifacts** (`clipown_mux_<uuid>.mp4`, `clipown_audio_<uuid>.mp3`, `clipown_trim_<uuid>.{mp4,mp3}`, `clipown_carousel_<uuid>.zip`): Returned via FastAPI `FileResponse` and deleted post-response via `BackgroundTasks` (`safe_remove_file`, `app.py:108-120`).
   - **Stream preview cache** (`clipown_prev_<md5>.mp4`, `app.py:525-540`): Persisted in `/tmp` and pruned via `_prune_preview_cache` (`app.py:199-211`) to `CLIPOWN_PREVIEW_CACHE_MAX` (default `5`).
   - **Temporary `yt-dlp` cookie files** (`clipown_cookie_<uuid>.txt`, `extractor.py:228`): Removed in `finally` (`extractor.py:1470-1474`).
   - **Legacy global cookie file** (`COOKIE_FILE_PATH`, `extractor.py:29-40`): `backend/cookies.txt` if `backend/` is writable, else `/tmp/clipown_cookies.txt`.

### 1.4 Storage Evaluation: Is Google Cloud Storage (GCS) Required?

**Conclusion: GCS is NOT required for ClipOwn on Google Cloud Run.**

Evidence from repository inspection:
1. **Single-Request Synchronous Lifecycle:** Every media processing endpoint (`/api/download`, `/api/trim-download`, `/api/download-zip`) performs download, muxing, trimming, or zipping synchronously inside a single HTTP request, returns `FileResponse` from the container's local `/tmp`, and deletes the temporary artifact immediately via `BackgroundTasks`. There are no background worker queues, webhook callbacks, or multi-request polling jobs that require sharing temp files across Cloud Run instances.
2. **Preview Cache Resilience:** The only cross-request temporary file is `clipown_prev_<md5>.mp4` in `/api/stream` (`app.py:525-540`). If subsequent `Range` requests from `<video>` hit a different Cloud Run instance (or after scale-to-zero), that instance simply re-muxes the preview on cache miss—requiring no shared GCS bucket.
3. **Client Cookie Isolation:** `cookies.txt` persistence on local container disk is an anti-pattern on stateless multi-instance Cloud Run and leaks sessions across users anyway; passing client cookies per request (`X-IG-Cookie`) removes any need for shared cookie storage.
4. **Timeout & Memory Fit:** Cloud Run supports request timeouts up to **3,600s** (default 300s) and **1–4 GiB RAM**, resolving Zoho AppSail's 30s timeout limit (`README.md:113-116`) without introducing GCS upload/download latency, signed-URL IAM permissions, bucket lifecycle rules, or storage/egress billing.
5. **Re-evaluation Trigger:** GCS would only become necessary if ClipOwn is later redesigned into an async job queue for multi-minute 4K videos or if responses regularly exceed Cloud Run's 32 MB HTTP/1 limit and end-to-end HTTP/2 streaming cannot be used.

---

## 2. Current Frontend-to-Backend Communication

### 2.1 Base URL Resolution & Runtime Config

In `frontend/src/js/app.js:1013-1018`:
```js
const configuredBase = (window.__CLIPOWN_CONFIG__ && window.__CLIPOWN_CONFIG__.API_BASE_URL) || '';
const storedOverride = localStorage.getItem('clipown_backend_url') || '';
const apiBase = (configuredBase || storedOverride).trim();
return apiBase ? `${apiBase.replace(/\/+$/, '')}${path}` : path;
```
- `frontend/scripts/build.mjs:56-75` writes `frontend/dist/config.js` with `API_BASE_URL` from `VITE_API_BASE_URL` / `API_BASE_URL`.
- Currently on disk, `frontend/dist/config.js:3` still contains `"API_BASE_URL": "https://clipown-backend-50048289310.development.catalystappsail.in"`.
- `localStorage` keys used by the frontend: `clipown_backend_url` (optional runtime override) and `clipown_ig_cookie` (optional Instagram session cookie).

### 2.2 Complete Backend API Endpoint Matrix (`backend/app.py`)

| Endpoint | Method(s) | Frontend Caller (`app.js`) | Request Parameters / Headers / Body | Response Structure & Headers |
|---|---|---|---|---|
| `/` | `GET` | Not called by SPA | None | Serves co-hosted `index.html` (`Cache-Control: no-cache, no-store, must-revalidate`) if present, else `200` JSON `{status, service, version, health}` (`app.py:289-311`) |
| `/api/health` | `GET` | Not called by SPA | None | `200` JSON `{"status": "ok", "service": "ClipOwn Downloader", "version": "1.2.4"}` (`app.py:808-811`) |
| `/api/fetch-info` | `GET` | `app.js:379-391` | Query: `url` (req, max 2048 chars), `ig_cookie` (opt); Header: `X-IG-Cookie` (opt) | `200` JSON media object (`success`, `media_type`, `shortcode`, `title`, `author`, `author_avatar`, `thumbnail`, `duration`, `duration_seconds`, `audio_start_offset`, `format`, `resolution`, `size`, `has_audio`, `auth_required`, `download_url_hd`, `download_url_sd`, `download_url_audio`, `separate_audio_url`, `sd_audio_url`, `preview_url`, `direct_link`, `items`, `audio_title`, `audio_artist`); `400` invalid URL; `401` `{session_expired: true, ...}` (`app.py:313-369`) |
| `/api/download` | `GET`, `HEAD` | `app.js:877, 992, 1364, 1390, 1419, 1445, 1463, 1560, 1610` (plus `ig_cookie` query) | Query: `url` (req), `filename`, `audio_url`, `media_type` (`video`\|`audio`\|`image`), `audio_start`, `duration`, `shortcode` | `200` `FileResponse` (`.mp3` via `extract_mp3_audio` or muxed `.mp4` via `mux_video_audio`) or `StreamingResponse` (progressive MP4/image proxy) with `Content-Disposition: attachment; filename="..."` and `Content-Length`; `400`/`500` JSON error (`app.py:371-491`) |
| `/api/stream` | `GET` | `app.js:720-727, 1856-1863` (`<video>.src`) | Query: `url` (req), `audio_url`, `audio_start`, `duration`, `shortcode`; Header: `Range` | `200`/`206` `FileResponse` (cached muxed MP4 if `audio_url` present) or `StreamingResponse` forwarding `Range`, `Accept-Ranges: bytes`, `Content-Range`, `Content-Length` (`app.py:493-578`) |
| `/api/trim-download` | `GET` | `app.js:2123-2135` (plus `ig_cookie` query) | Query: `url` (req), `start`, `end` (req, `0 <= start < end`, `end-start <= 600`), `media_type`, `filename`, `audio_url`, `audio_start_offset`, `shortcode` | `200` `FileResponse` (`video/mp4` or `audio/mpeg`) with `Content-Disposition: attachment`; `400`/`500` JSON error (`app.py:580-645`) |
| `/api/settings/cookie` | `GET` | Not called by SPA | None | `200` JSON `{"has_cookie": bool, "masked": "••••••••••••••••••••" \| ""}` (`app.py:647-665`) |
| `/api/settings/cookie` | `POST` | `app.js:218-226, 2221-2265` | Body (`application/json` or `text/plain;charset=UTF-8`): `{"cookie": str}` | `200` JSON `{"success": bool, "message": str}`; `400`/`422` error (`app.py:667-694`) |
| `/api/download-zip` | `POST` | `app.js:1664-1679` (fallback only when `!window.JSZip`) | Body (`application/json` or `text/plain;charset=UTF-8`): `{shortcode?, zip_filename?, items: [{url, filename, media_type, audio_url?, audio_start?, duration?, shortcode?}]}` (1–50 items) | `200` `FileResponse` (`application/zip`) with `Content-Disposition: attachment`; `400`/`500` error (`app.py:696-806`) |
| `/api/proxy-image` | `GET` | `app.js:470` (`<img src>`) | Query: `url` (req) | `200` proxied image bytes (`Cache-Control: public, max-age=86400`) or inline Instagram-gradient SVG avatar fallback; `400` invalid URL (`app.py:813-863`) |
| `/api/system-diag` | `GET` | Not called by SPA | Query: `url` (opt, defaults to sample Reel) | `200` JSON diagnostics (OS, cookie metadata, `curl_cffi`, `yt_dlp` formats, FFmpeg binary path/version, `extract_instagram_media` output) (`app.py:865-997`) |

### 2.3 Cross-Origin & Streaming Patterns

- **Zero-preflight `text/plain` pattern:** `app.js:220, 1674` sends `Content-Type: text/plain;charset=UTF-8` on `POST` calls so browsers treat them as CORS simple requests; `backend/app.py:267-287` (`_parse_json_body`) parses raw request bytes regardless of `Content-Type`.
- **Client cookie transport:** `app.js:170-175` currently appends `?ig_cookie=...` via `appendIgCookieParam()` on `/api/fetch-info`, `/api/download`, `/api/trim-download`, and `/api/download-zip`, while `backend/app.py:336` already accepts the `X-IG-Cookie` header on `/api/fetch-info`. Note that `<video>` (`/api/stream`) and `<img>` (`/api/proxy-image`) do not pass `ig_cookie`.
- **Progress streaming:** `startProgressDownload()` (`app.js:1187-1290`) uses `fetch()` + `response.body.getReader()` (`ReadableStream`) reading `Content-Length` and `Content-Disposition` headers exposed by CORS (`app.py:235`), falling back to `response.blob()` if `ReadableStream` is unavailable.
- **Carousel ZIP packaging:** `downloadCarouselArchive()` (`app.js:1491-1725`) downloads each selected item via `GET /api/download` and bundles them in-browser via `JSZip` (downloading directly without a ZIP if only 1 item is selected). Only if `window.JSZip` is absent does it fall back to `POST /api/download-zip`.
- **Current CORS configuration (`app.py:138-144, 228-236`):** Reads `CORS_ORIGINS` env var; defaults to `["*"]` when unset. Configures `allow_credentials=(cors_origins != ["*"])`, `allow_methods=["*"]`, `allow_headers=["*"]`, `expose_headers=["Content-Length", "Content-Disposition"]`.

---

## 3. Existing Features and Dependencies

### 3.1 Complete Feature Inventory (16 Features to Preserve per R2)

1. **URL Input, Validation, Paste, Clear & Sample Mode:** `instagram.com`/`instagr.am` validation (`app.js:276-367`, `app.py:349-358`, `extractor.py:1057-1087`), `navigator.clipboard.readText()` paste, clear button, sample Reel `Dcp3JkzJTA6`, Enter key submit.
2. **Instagram Reel Downloading (HD 1080p & SD 720p):** Multi-layer extraction (`Direct API` -> `yt-dlp` + `curl_cffi` -> DASH MPD -> Polaris SSR) + DASH video/audio muxing & progressive fallback (`app.py:371-491`, `app.js:611-650, 1358-1407`).
3. **Single-Video Post Downloading:** `/p/` video post detection, `Instagram Video Post` labeling, `ClipOwn_Video.mp4` / `ClipOwn_Video_720p.mp4` downloads.
4. **Audio Preservation, Voice+BGM Priority & MP3 Extraction:** Master DASH audio selection + `audio_asset_start_time_in_ms` offset sync, `probe_url_has_audio()`, 192 kbps MP3 extraction via `libmp3lame`, `NoAudioStreamError` handling & auth notice banner (`app.py:397-428`, `ffmpeg_utils.py:265-300`, `app.js:479-484, 1409-1435`).
5. **Single-Photo Post Downloading:** Best-resolution candidate extraction & `.jpg` download (`extractor.py:713-754`, `app.py:459-485`, `app.js:572-609, 1438-1453`).
6. **Multi-Media / Carousel Processing & Selection:** Mixed video/image grid rendering, Select All / Deselect All, selected count badge, per-item direct download (`app.js:503-570, 652-769, 1727-1776`).
7. **Carousel ZIP Packaging (Client & Server Fallback):** Client-side `JSZip` archive creation + single-item direct bypass + `POST /api/download-zip` fallback (<= 50 items, `app.js:1491-1725`, `app.py:696-806`).
8. **Carousel Background Audio Preview & MP3 Download:** In-page carousel audio player + MP3 download + optional inclusion in carousel ZIP (`app.js:544-567, 943-1008, 1596-1634`).
9. **In-Browser Video Preview & Synchronized Audio Streaming:** `GET /api/stream` with HTTP `Range` support (`206 Partial Content`) and muxed DASH audio preview caching (`app.py:493-578`, `app.js:718-731, 1851-1886`).
10. **Precision Clip Trimmer (Video MP4 & Audio MP3):** Dual-range sliders (0.5s step), presets (`Full`, `First 15s`, `First 30s`, `Last 15s`), live audition playback, collapse/expand, `GET /api/trim-download` up to 600s with `audio_start_offset` sync (`trimmer.py:23-152`, `app.py:580-645`, `app.js:1815-2151`).
11. **Full-Size Image Lightbox Viewer:** Zoom modal on single photos & carousel images, Prev/Next, counter, keyboard (`Esc`/`ArrowLeft`/`ArrowRight`), touch swipe, direct download (`index.html:887-919`, `app.js:774-940`).
12. **Creator Avatar Proxy & SVG Fallback:** `GET /api/proxy-image` with gradient SVG silhouette & `ui-avatars.com` `onerror` fallback (`app.py:813-863`, `app.js:458-474`).
13. **Real-Time Download Progress Bar, Cancel & Retry:** Animated 0–25% prep, `ReadableStream` 25–98% speed/MB tracking, `AbortController` cancel, error view + Try Again, 6s auto-dismiss (`app.js:1029-1356`).
14. **Instagram Session Cookie Settings & Expiry Recovery:** Settings modal, `localStorage` persistence, masked UI (`••••...`), cookie normalization, 401 `session_expired` recovery (`app.js:148-237, 2156-2273`, `app.py:335-367, 647-694`).
15. **Toast Notifications, Copy Direct Link, FAQ, Privacy/Terms, Responsive UI:** Toast notifications, copy link, GitHub Pages demo mode, modals, responsive CSS (`index.html`, `styles.css`, `app.js`).
16. **Health & Root Status + Diagnostics:** `GET /`, `GET /api/health`, and `GET /api/system-diag` (which must be gated/protected in production per R5).

### 3.2 Dependencies

- **Backend Python (`backend/requirements.txt`, lines 1–6):**
  - `fastapi>=0.110.0` (verified in Python 3.11: `0.141.1`)
  - `uvicorn[standard]>=0.28.0` (`0.52.4`)
  - `yt-dlp>=2025.2.19` (`2026.8.19`)
  - `requests>=2.31.0` (`2.34.2`)
  - `imageio-ffmpeg>=0.5.0` (`0.6.0` — bundles a ~75 MB static FFmpeg binary for local dev when system `ffmpeg` is absent; redundant in Docker where `apt-get` installs `ffmpeg`)
  - `curl-cffi>=0.7.0` (`0.16.3` — Chrome TLS fingerprinting)
  - Transitive: `pydantic` (`2.13.5`), `starlette`
- **System Dependencies:**
  - `ffmpeg` (installed via `apt-get install -y --no-install-recommends ffmpeg ca-certificates` in `backend/Dockerfile:14-16`; local dev uses `bin/ffmpeg.exe` 7.1-essentials or `imageio-ffmpeg`)
  - `ca-certificates`
- **Frontend Dependencies (`frontend/package.json`):**
  - **Zero** npm `dependencies` or `devDependencies` (`node >= 18.0.0` built-ins `fs`, `path`, `http`, `url` only).
  - Vendored: `frontend/src/js/jszip.min.js`.
  - Runtime External CDNs: Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`), Lucide Icons (`https://unpkg.com/lucide@latest`), `ui-avatars.com` (avatar fallback).

---

## 4. Existing Hosting-Specific Code

| Platform | File / Location | Hosting-Specific Code / Artifact |
|---|---|---|
| **Zoho Catalyst AppSail** | `backend/Dockerfile:1,9,31,33-34` | Comment referencing AppSail; `ENV X_ZOHO_CATALYST_LISTEN_PORT=9000`; `EXPOSE 9000`; `CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${X_ZOHO_CATALYST_LISTEN_PORT:-${PORT:-9000}}"]` |
| **Zoho Catalyst AppSail** | `backend/app-config.json:1-11` | Entire file (`command: python3 app.py`, `stack: python_3_11`, `memory: 1024`, `CORS_ORIGINS: *`) |
| **Zoho Catalyst AppSail** | `backend/app.py:10-12, 1001` | `backend/vendor/` `sys.path` injection (for AppSail zip builds); `X_ZOHO_CATALYST_LISTEN_PORT` precedence over `PORT` |
| **Zoho Catalyst AppSail** | `backend/ffmpeg_utils.py:84` | Comment referencing AppSail ephemeral disk |
| **Zoho Catalyst AppSail/Slate** | `backend/.env.example:1,4-5,12-13,23` | AppSail `X_ZOHO_CATALYST_LISTEN_PORT=9000`, Slate `https://clipown-frontend.onslate.com`, Catalyst Console comments |
| **Zoho Catalyst AppSail** | `backend/clipown-backend.zip` | Untracked 53.87 MB local AppSail deployment bundle |
| **Zoho Catalyst Slate** | `frontend/package.json:5` | `"description": "... (Zoho Catalyst Slate Ready)"` |
| **Zoho Catalyst Slate** | `frontend/.env.example:1,4-6` | Catalyst Slate / AppSail / Render comments |
| **Zoho Catalyst Slate** | `frontend/scripts/build.mjs:53` | Comment `"Catalyst Slate console env vars take precedence"` |
| **Zoho Catalyst Slate** | `frontend/scripts/serve.mjs:45` | Comment `"(matches Catalyst Slate)"` |
| **Zoho Catalyst Slate** | `frontend/dist/config.js:3` | Hardcodes `"API_BASE_URL": "https://clipown-backend-50048289310.development.catalystappsail.in"` |
| **Zoho Catalyst Slate** | `frontend/clipown-slate-frontend.zip` | Untracked 326.9 KB local Slate deployment bundle |
| **Zoho Catalyst** | `.gitignore:22` | `.catalyst/` ignore rule |
| **Render** | `render.yaml:1-14` | Entire file (Render Python 3.11.0 web service `clipown`, `rootDir: backend`) |
| **Render** | `Procfile:1` | `web: uvicorn app:app --app-dir backend --host 0.0.0.0 --port $PORT` |
| **Render** | `frontend/src/js/app.js:398, 418` | GitHub Pages demo notice referencing `"deploy to Render"` |
| **Docs (Catalyst & Render)** | `README.md:5,32,48-49,56,58-59,90-117` | Live Render link (`instagram-reels-downloader-project.onrender.com`), Catalyst Slate/AppSail directory tree & deployment blueprint |
| **Docs (Historical PDF)** | `generate_documentation_pdf.py` | Lines 261, 314, 558, 638–676, 808–832, 897, 928 reference Render/Catalyst (historical project PDF generator) |

---

## 5. Migration Risks

1. **[CRITICAL] Cloud Run Port Binding Failure (`X_ZOHO_CATALYST_LISTEN_PORT=9000`):**
   - `backend/Dockerfile:9` sets `ENV X_ZOHO_CATALYST_LISTEN_PORT=9000` and line 34 runs `--port ${X_ZOHO_CATALYST_LISTEN_PORT:-${PORT:-9000}}`. Because `X_ZOHO_CATALYST_LISTEN_PORT` is non-empty, Cloud Run's injected `PORT=8080` is ignored, causing Cloud Run's startup TCP health check on `:8080` to fail and abort revisions.
2. **[HIGH] Multi-Instance State Divergence & Cross-Tenant Cookie Leakage:**
   - `backend/app.py:245, 323-367, 647-694` stores `ACTIVE_COOKIE` in process memory and persists `cookies.txt` on local disk. On Cloud Run:
     - **Privacy/Security:** Any user sending `ig_cookie` or `POST /api/settings/cookie` overwrites `ACTIVE_COOKIE` and `cookies.txt` for all other users routed to that container instance (and a `401` on one user clears everyone's session).
     - **Multi-instance inconsistency:** `POST /api/settings/cookie` only updates one container instance, so subsequent requests routed to another instance do not see the cookie.
   - `extractor.py:57` (`MEDIA_REGISTRY`) is also per-instance in-memory; this is low-impact for `/api/download`, `/api/stream`, and `/api/trim-download` because `app.js:192-205` (`buildMediaQuery`) forwards `audio_url`, `audio_start`/`audio_start_offset`, `duration`, and `shortcode` in query params, **except** `/api/download-zip` fallback items (`app.js:1666-1670`) omit `audio_url` and rely on `get_media_meta()` unless resolved via `/api/download` URLs.
3. **[HIGH] Cloud Run 32 MB HTTP/1 Response Size Limit:**
   - Cloud Run enforces a **32 MB response size limit for non-streaming / HTTP/1.1 buffered responses** (such as `FileResponse` with `Content-Length` if served over HTTP/1 or exceeding buffer rules, whereas HTTP/2 end-to-end streaming / chunked `StreamingResponse` bypasses the 32 MB cap). Long HD 1080p Reels, trimmed videos, or multi-video server ZIPs exceeding 32 MB risk truncation or `413`/`502` responses if Cloud Run HTTP/2 is not enabled or `FileResponse` triggers the HTTP/1 response limit.
4. **[HIGH] Cloud Run `/tmp` In-Memory `tmpfs` & OOM Risk:**
   - On Cloud Run (2nd gen / 1st gen), `/tmp` is backed by **in-memory `tmpfs`** that counts directly against the container's memory limit. Concurrent `mux_video_audio()` / `trim_media()` / `download_carousel_zip()` runs plus up to `CLIPOWN_PREVIEW_CACHE_MAX=5` cached `clipown_prev_*.mp4` files plus `libx264` encoding RAM can easily exhaust a 512 MiB or 1 GiB container and trigger `OOMKilled` (`503`).
5. **[MEDIUM] Firebase Hosting Caching of `config.js` and `index.html`:**
   - `frontend/scripts/build.mjs` emits `dist/config.js` and `dist/index.html` without content hashes or cache-busting query strings on `config.js`. If Firebase Hosting applies default CDN/browser caching to `config.js` or `index.html`, backend Cloud Run URL updates will be ignored by returning clients until browser cache expires.
6. **[MEDIUM] Cross-Browser `fetch` Fallback Failure (`app.js:1329`):**
   - `if (err instanceof TypeError && err.message.includes('fetch'))` is Chromium-specific (`"Failed to fetch"`). Safari throws `"Load failed"` and Firefox throws `"NetworkError when attempting to fetch resource"`, bypassing the direct-download fallback. Moreover, `triggerBrowserDownload(url)` at line 1331 passes `url` without `appendIgCookieParam` (or breaks if cookies move to headers).
7. **[LOW] Unpinned CDN Dependency (`lucide@latest`) & Instagram Datacenter IP Throttling:**
   - `frontend/src/index.html:16` loads `https://unpkg.com/lucide@latest` without a pinned version or `integrity` hash (SRI). Any breaking `lucide` major release or CDN compromise affects production UI.
   - Moving from Render/AppSail to GCP Cloud Run datacenter IPs preserves the existing Instagram anonymous-audio restriction behavior, making per-request user cookies (`X-IG-Cookie`) and optional server `INSTAGRAM_COOKIE` (via Secret Manager) critical to preserve per R2.

---

## 6. Required Modifications

### 6.1 Backend & Cloud Run (`backend/` — Milestone M1)
1. **`backend/Dockerfile`:**
   - Remove `ENV X_ZOHO_CATALYST_LISTEN_PORT=9000` and `X_ZOHO_CATALYST_LISTEN_PORT` shell expansion; expose `8080` (`EXPOSE 8080`) and bind `CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080}"]`.
   - Keep `python:3.11-slim`, `apt-get install -y --no-install-recommends ffmpeg ca-certificates`, and non-root `appuser` (`UID 10001`).
   - Add a writable `/tmp` check / clean Docker layer structure; copy only runtime files (`app.py`, `extractor.py`, `ffmpeg_utils.py`, `trimmer.py`).
2. **`backend/.dockerignore`:**
   - Keep existing exclusions (`__pycache__/`, `.env`, `cookies.txt`, `bin/`, `*.zip`, `.git/`) and also exclude `tests/`, `*.md`, `.pytest_cache/`, `app-config.json`.
3. **`backend/app.py` (Port, Statelessness, Logging & Streaming):**
   - Change `listen_port` fallback (`app.py:1001`) to `int(os.environ.get("PORT") or 8080)` (remove `X_ZOHO_CATALYST_LISTEN_PORT` and `backend/vendor/` AppSail shim at lines 10–12).
   - Replace `print(...)` calls with structured Python `logging` suitable for Google Cloud Logging, ensuring cookies/secrets are never logged.
   - Isolate client-supplied cookies (`X-IG-Cookie` header / `ig_cookie` fallback) strictly per-request so they are **never** written to global `ACTIVE_COOKIE` or shared `COOKIE_FILE_PATH` (preserving `ACTIVE_COOKIE` read-only from `INSTAGRAM_COOKIE`/`INSTAGRAM_SESSIONID` env vars, and keeping `/api/settings/cookie` compatible without cross-tenant state mutation).
   - Stream large `FileResponse` / `POST /api/download-zip` downloads safely (`StreamingResponse` chunked generator or `FileResponse` with Cloud Run `--use-http2` guidance + cleanup in `finally`/generator close) and avoid full-response RAM buffering (`r.content`) in `/api/download-zip`.
4. **`backend/.env.example`:**
   - Replace Zoho Catalyst AppSail/Slate variables and comments with Cloud Run / Firebase Hosting equivalents (`PORT=8080`, `CLIPOWN_ENV=production`, `CORS_ORIGINS=https://<your-project>.web.app,https://<your-project>.firebaseapp.com`, `CLIPOWN_PREVIEW_CACHE_MAX=3`, `CLIPOWN_ENABLE_DIAG=false`, `INSTAGRAM_COOKIE=`, `INSTAGRAM_SESSIONID=`, Secret Manager notes).
5. **Cloud Run Runtime Guidance (Documented in `GOOGLE_CLOUD_DEPLOYMENT.md`):**
   - Recommended flags: `--memory=2Gi` (min `1Gi` due to `/tmp` tmpfs), `--cpu=2`, `--timeout=300` (up to `600` for max trims), `--concurrency=4` (protect tmpfs/CPU from concurrent FFmpeg jobs), `--use-http2` (bypass 32 MB HTTP/1 response limit), `--min-instances=0` (or `1` to eliminate cold start).

### 6.2 Storage Decision (`R4`)
- **Keep ephemeral `/tmp` + `BackgroundTasks` cleanup; do NOT implement GCS.**
- Reduce default `CLIPOWN_PREVIEW_CACHE_MAX` from `5` to `3` (or configurable low integer) and fix all temp-file cleanup edge cases in `/api/download-zip`.

### 6.3 Security Hardening (`backend/` & `frontend/` — Milestones M1 & M2)
1. **SSRF Hardening (`backend/app.py` & `backend/ffmpeg_utils.py`):**
   - Enhance `is_safe_remote_url()` to block `metadata.google.internal` / `.internal` / `.local`, resolve hostnames via `socket.getaddrinfo()`, reject any resolved private/loopback/link-local/multicast/reserved/unspecified IPv4 or IPv6 address (closing decimal/hex IP & DNS-rebinding bypasses), and validate every HTTP redirect target (`allow_redirects=False` or custom redirect validator) in `requests.get()` calls (`/api/download`, `/api/stream`, `/api/download-zip`, `/api/proxy-image`, `download_stream_chunked`).
2. **Diagnostic Endpoint Gating (`backend/app.py:865`):**
   - Gate `/api/system-diag` behind explicit opt-in `CLIPOWN_ENABLE_DIAG=true` (returning `404`/`403` when disabled in production by default) and redact `ffmpeg_bin`/`raw_exe`/`active_cookie_len`/cookie details.
3. **CORS Scoping (`backend/app.py:138-144, 228-236`):**
   - Support explicit comma-separated `CORS_ORIGINS`; warn or tighten production defaults instead of silently permitting `*` in production configs; explicitly allow `GET, POST, HEAD, OPTIONS` and headers `Content-Type, X-IG-Cookie, Range`, exposing `Content-Length, Content-Disposition, Content-Range, Accept-Ranges`.
4. **Error Sanitization & Body Limits (`backend/app.py`, `backend/extractor.py`):**
   - Replace raw `str(e)` / FFmpeg stderr / `error_detail` in HTTP responses with safe generic messages while logging full tracebacks server-side.
   - Enforce a max body byte limit (e.g., `1 MiB`) in `_parse_json_body()`.
5. **Client Cookie Transport (`frontend/src/js/app.js`):**
   - Send saved cookies via `X-IG-Cookie` header on `fetch()` calls (`/api/fetch-info`, `/api/download`, `/api/trim-download`, `/api/download-zip`) instead of `?ig_cookie=` URL query parameters so `sessionid` tokens are never written to Cloud Run access logs or browser history (while backend retains `ig_cookie` fallback only if explicitly needed for `<a download>`).

### 6.4 Frontend & Firebase Hosting (`frontend/` & root — Milestone M2)
1. **`firebase.json` (new) & `.firebaserc.example` (optional template, no fake project IDs):**
   - Configure `"hosting": { "public": "frontend/dist", "ignore": ["firebase.json", "**/.*", "**/node_modules/**"] }`.
   - Set `"Cache-Control": "no-cache, no-store, must-revalidate"` for `/index.html` and `/config.js`, and `"Cache-Control": "public, max-age=31536000, immutable"` (or appropriate `max-age`) for `/static/**` assets, plus security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`).
   - Include clean SPA rewrite (`"**" -> "/index.html"`) if client routes are hit directly.
2. **`frontend/.env.example`, `frontend/package.json`, `frontend/scripts/build.mjs`, `frontend/scripts/serve.mjs`:**
   - Remove Catalyst/Render text and update `.env.example` for Firebase Hosting + Cloud Run (`VITE_API_BASE_URL=https://<your-cloud-run-service-url>`, preserving `http://127.0.0.1:9000` / `8080` local dev instructions).
   - Rebuild `frontend/dist/` cleanly with empty/dev `API_BASE_URL` (no leftover Catalyst AppSail URL in `frontend/dist/config.js`).
3. **`frontend/src/index.html` & `frontend/src/js/app.js`:**
   - Pin Lucide version (`https://unpkg.com/lucide@0.468.0/dist/umd/lucide.min.js` or verified pinned release) with SRI `integrity` if feasible, or safe pinned URL.
   - Fix `app.js:1329` cross-browser network fallback (`TypeError` detection across Chrome/Safari/Firefox).
   - Fix `app.js:1664-1678` `/api/download-zip` fallback payload to pass original source item URLs (`item.video_url || item.image_url || item.url`), `audio_url`, `audio_start`, `duration`, and `shortcode` rather than `/api/download?...` wrapper URLs.
   - Remove `"deploy to Render"` copy in `app.js:418`.

### 6.5 Obsolete Hosting Cleanup (Milestones M1 & M2)
- **Remove tracked obsolete files:** `render.yaml`, `Procfile`, `backend/app-config.json`.
- **Clean untracked deployment zips:** `backend/clipown-backend.zip`, `frontend/clipown-slate-frontend.zip`.
- **Update `.gitignore`:** Keep `.env`/`cookies.txt`/`*.zip`/`frontend/dist/`, remove `.catalyst/` or leave harmlessly if desired, ensure `.firebaserc` local file considerations are clean.
- **Update `README.md`:** Replace Render/Catalyst blueprint with Firebase Hosting + Google Cloud Run architecture, directory layout, and local dev steps. (Leave `generate_documentation_pdf.py` / `ClipOwn_Full_Documentation.pdf` untouched or note as historical release doc unless explicitly updated.)

### 6.6 Testing & Deployment Docs (Milestone M3)
- Add automated backend tests (`backend/tests/` with `pytest` + `fastapi.testclient` + mocked extraction/FFmpeg + real FFmpeg integration where available).
- Add frontend verification/unit checks (`node --check`, build verification, DOM/URL/query helper tests).
- Deliver `GOOGLE_CLOUD_TEST_REPORT.md`, `GOOGLE_CLOUD_DEPLOYMENT.md` (all 16 steps), and final release-preparation report (sections A–I).

---

## 7. Potential Bugs or Deployment Blockers

| # | Severity | Location | Finding & Impact |
|---|---|---|---|
| 1 | **CRITICAL (Blocker)** | `backend/Dockerfile:9, 34` & `backend/app.py:1001` | `ENV X_ZOHO_CATALYST_LISTEN_PORT=9000` forces Uvicorn to listen on port `9000`, ignoring Cloud Run's `PORT=8080`. Container fails startup health check. |
| 2 | **HIGH (Security/Privacy)** | `backend/app.py:245, 323-367, 647-694` | Global `ACTIVE_COOKIE` & `COOKIE_FILE_PATH` (`cookies.txt`) shared across all requests on an instance: one user's `ig_cookie` or `POST /api/settings/cookie` leaks to other users and breaks multi-instance Cloud Run consistency. |
| 3 | **HIGH (Security/DoS)** | `backend/app.py:865-997` | Unauthenticated `/api/system-diag` leaks server binary paths, OS, cookie status/lengths, and triggers live `curl_cffi` + `yt_dlp` + `ffmpeg` execution on every hit. |
| 4 | **HIGH (Security — SSRF)** | `backend/app.py:57-86, 453, 551, 784, 828` & `backend/ffmpeg_utils.py:128` | `is_safe_remote_url()` skips DNS resolution (allows `metadata.google.internal`, DNS rebinding) and fails to block non-dotted IP literals (decimal `2130706433` / hex `0x7f000001` raise `ValueError` in `ipaddress.ip_address()` and pass as `True`). `requests.get()` and FFmpeg follow HTTP redirects (`allow_redirects=True`) without re-checking destination IPs, enabling 302-redirect SSRF to GCP metadata (`169.254.169.254`). |
| 5 | **HIGH (Cloud Run Limit)** | `backend/app.py:410, 439, 530, 540, 632, 801` | `FileResponse` on `/api/download`, `/api/stream`, `/api/trim-download`, `/api/download-zip` can hit Cloud Run's **32 MB HTTP/1 response limit** if HTTP/2 is not enabled or streaming is buffered. |
| 6 | **HIGH (Bug — Broken ZIP Fallback)** | `frontend/src/js/app.js:1584, 1664-1678` | When `window.JSZip` is unavailable, `POST /api/download-zip` sends `succeededItems` containing `url: itemDownloadUrl` (which is already the backend's own `/api/download?...` URL, not the upstream Instagram CDN URL!). In local dev (`127.0.0.1`), `is_safe_remote_url` blocks `127.0.0.1` (`400`), and in Cloud Run the backend recursively calls its own `/api/download` endpoint (and omits `audio_url`/`audio_start`/`duration`/`shortcode`). |
| 7 | **MEDIUM (Security — Log Leak)** | `frontend/src/js/app.js:170-175, 379, 1185, 1672, 2135` | `ig_cookie` is appended to URL query strings, exposing Instagram `sessionid` credentials in Cloud Run request logs, browser history, and referrer/proxy logs. |
| 8 | **MEDIUM (Security — Info Leak)** | `backend/app.py:428, 448, 491, 578, 645, 694, 792` & `extractor.py:1569` | Raw Python exceptions and FFmpeg stderr (`err[-400:]`, `error_detail`) are returned directly in HTTP responses to clients. |
| 9 | **MEDIUM (Reliability/OOM)** | `backend/app.py:755-788` & `backend/ffmpeg_utils.py:73-93` | (a) In `/api/download-zip`, `zip_f.writestr(safe_fn, r.content)` buffers entire video files in RAM; (b) if `mp3_path`/`muxed` exists with `<= 500` / `<= 1000` bytes or `zip_f.write()` raises, `safe_remove_file()` is skipped, leaking `/tmp` tmpfs RAM; (c) `_parse_json_body` (`app.py:272`) reads unbounded request bodies; (d) `CLIPOWN_PREVIEW_CACHE_MAX` shares Cloud Run tmpfs RAM. |
| 10 | **MEDIUM (Security — CORS)** | `backend/app.py:138-144, 228-236` | `CORS_ORIGINS` silently defaults to `["*"]` when unset. |
| 11 | **MEDIUM (Compat Bug)** | `frontend/src/js/app.js:1329-1331` | `err.message.includes('fetch')` only matches Chromium `TypeError` strings (breaks Safari/Firefox fallback), and `triggerBrowserDownload(url)` drops any cookie/auth parameter. |
| 12 | **LOW-MEDIUM (Supply Chain)** | `frontend/src/index.html:16` | Unpinned `https://unpkg.com/lucide@latest` without version pin or SRI hash. |
| 13 | **LOW (Image Size / Redundancy)** | `backend/requirements.txt:5` | `imageio-ffmpeg>=0.5.0` installs ~75 MB unused binary inside Docker alongside system `ffmpeg` (keep optional or document for local Windows/macOS dev). |
| 14 | **LOW (Process Blocker)** | Entire repo | Zero automated backend or frontend tests exist (`frontend/package.json` only has `node --check`), and `frontend/dist/config.js` on disk points to Catalyst AppSail. |
