# ClipOwn — Google Cloud Migration Test & Verification Report (R6)

**Report Date:** 2026-12-02  
**Repository:** `c:\Users\aravi\Documents\AntiGravity\ClipOwn`  
**Branch Verified:** `zoho-catalyst-prep` (`main` untouched per R7)  
**Test Environment:** Windows host (`Python 3.11.9`, `Node.js v24.19.0`, FFmpeg `bin/ffmpeg.exe`, no local `docker` CLI, no `pytest`/`httpx` installed)

> **Reporting Integrity Policy (R6 / R7):** Every test marked **`PASS`** below was genuinely executed against the current workspace code with real FFmpeg binaries, local HTTP servers, or deterministic mocks. Any check that could not be executed locally (Docker container build, live Firebase Hosting deploy, live Google Cloud Run deploy, Secret Manager runtime, and live Instagram network extraction) is explicitly marked **`NOT TESTED`**.

---

## 1. Executive Summary

| Test Category | Command / Scope | Executed | Passed | Failed | Not Tested | Overall Status |
|---|---|---|---|---|---|---|
| **Backend Syntax** | `py -3.11 -m py_compile backend/app.py backend/extractor.py backend/ffmpeg_utils.py backend/trimmer.py` | 1 | 1 | 0 | 0 | **PASS** |
| **Backend Automated Suite** | `py -3.11 -m unittest discover -s backend/tests -p "test_*.py" -v` (`backend/tests/test_clipown_backend.py`) | 22 | 22 | 0 | 0 | **PASS** |
| **Frontend & Live Integration Suite** | `node --test frontend/tests/test_frontend.mjs` (`npm run build`, `npm run check`, `firebase.json`, DOM/security checks, live `serve.mjs` + `uvicorn` CORS/HTTP) | 4 | 4 | 0 | 0 | **PASS** |
| **Legacy Hosting Reference Scan** | PowerShell `Select-String` across all active frontend/backend/config/doc files | 1 | 1 | 0 | 0 | **PASS** |
| **Container Build (`docker build`)** | `docker --version` (`docker` CLI absent on Windows host) | 0 | 0 | 0 | 1 | **NOT TESTED** |
| **Live GCP / Firebase / Instagram E2E** | Live Firebase deploy, Cloud Run deploy, Secret Manager mount, live `instagram.com` extraction | 0 | 0 | 0 | 5 | **NOT TESTED** |

---

## 2. Backend Automated Test Results (`backend/tests/test_clipown_backend.py`)

**Command:**
```powershell
py -3.11 -m unittest discover -s backend/tests -p "test_*.py" -v
```
**Result:** `Ran 22 tests in 8.582s — OK` (**PASS**)

> **Execution Note:** `backend/requirements.txt` does not include `httpx` or `pytest`. `starlette.testclient.TestClient` raises `RuntimeError` when `httpx` is absent. Accordingly, `backend/tests/test_clipown_backend.py` uses Python's standard `unittest` (also compatible with `pytest`) and automatically uses `fastapi.testclient.TestClient` when `httpx` is installed, or a genuine ASGI 3.0 in-process client (`_ASGITestClient`) that executes the real FastAPI `app`, `CORSMiddleware`, `StreamingResponse`, and `BackgroundTasks` when `httpx` is absent. Media tests generate real synthetic MP4 (video+audio & silent video), M4A, and JPG fixtures via `ensure_ffmpeg()` and serve them over a local `ThreadingHTTPServer` with HTTP `Range` support.

| # | Test Case | What Was Verified | Status |
|---|---|---|---|
| 1 | `test_health_endpoint` | `GET /api/health` returns `200` `{"status": "ok", "service": "ClipOwn Downloader", "version": "1.2.4"}` | **PASS** |
| 2 | `test_root_endpoint_status_json` | `GET /` returns `200` standalone JSON `{status: "ok", service: "ClipOwn API", version: "1.2.4", health: "/api/health"}` | **PASS** |
| 3 | `test_instagram_hostnames_and_normalization` | `_is_instagram_hostname` & `clean_instagram_url` for `instagram.com`, `instagr.am`, `/reel/`, `/reels/`, `/p/`, `/tv/`, `/stories/`, `/share/reel/`, tracking query stripping, and rejection of lookalike domains | **PASS** |
| 4 | `test_fetch_info_rejects_invalid_and_oversized_urls` | `GET /api/fetch-info` rejects non-Instagram URLs (`400`, including path-spoofed `evil.com/instagram.com/...` and credential-spoofed `instagram.com@evil.com`), rejects URLs `> 2048` chars (`400`), and accepts all valid Instagram URL forms (`/reel/`, `/reels/`, `/p/`, `/tv/`, `/stories/`, `/share/`, `instagr.am/`) | **PASS** |
| 5 | `test_extract_reel_hd_sd_and_audio_offset` | Mocked Direct API + DASH MPD extraction verifying Reel HD/SD URLs, `clips_metadata.music_info` audio URL, and `audio_asset_start_time_in_ms` (`4.5`s offset) | **PASS** |
| 6 | `test_extract_single_video_single_photo_and_carousel` | Mocked `yt_dlp.YoutubeDL` extraction for single-video `/p/` post, single-photo post, and multi-media carousel (mixed video+photo + background audio) | **PASS** |
| 7 | `test_session_expired_401_does_not_wipe_active_cookie` | Upstream `401` sets `session_expired: true` and returns HTTP `401` without wiping server `ACTIVE_COOKIE` | **PASS** |
| 8 | `test_stateless_x_ig_cookie_isolation_and_settings_endpoints` | Sequential `GET /api/fetch-info` calls with distinct `X-IG-Cookie` headers pass isolated `cookie_override` values without bleeding across requests, mutating `ACTIVE_COOKIE`, or writing `cookies.txt`; `GET/POST /api/settings/cookie` preserve schema safely | **PASS** |
| 9 | `test_mux_video_audio_and_extract_mp3_and_silent_error` | Real FFmpeg `mux_video_audio` (with `audio_start` & `duration`), real `extract_mp3_audio` (valid MP3 output), and `NoAudioStreamError` on silent MP4 | **PASS** |
| 10 | `test_trim_media_mp4_and_mp3` | Real FFmpeg `trim_media` producing valid trimmed MP4 (with separate `audio_url` + `audio_start_offset`) and trimmed MP3 | **PASS** |
| 11 | `test_api_download_stream_trim_zip_and_proxy_image` | Real HTTP endpoints: `/api/download` (muxed MP4, MP3, JPG), `/api/stream` (`200` + `Range: bytes=0-1023` → `206 Partial Content`), `/api/trim-download` (MP4 + `400` validation for invalid range & `> 600s`), `POST /api/download-zip` (real multi-item video+image+audio ZIP + temp file cleanup), and `/api/proxy-image` (JPG + inline SVG fallback) | **PASS** |
| 12 | `test_serve_temp_file_over_30_mib_streams_and_cleans_up` | `_serve_temp_file` for file `> 30 MiB`: HEAD sets `X-File-Size`; GET returns chunked `StreamingResponse`, sets `X-File-Size`, omits `Content-Length`, streams all bytes, and deletes temp file on completion | **PASS** |
| 13 | `test_download_endpoint_streams_over_30_mib_with_x_file_size` | `GET /api/download` end-to-end with `> 30 MiB` temp file returns `200`, sets `X-File-Size`, omits `Content-Length`, streams exact bytes, and deletes temp file | **PASS** |
| 14 | `test_system_diag_gated_and_redacted` | `GET /api/system-diag` returns `404` when `CLIPOWN_ENABLE_DIAG=false`; when enabled (mocked network calls), returns `200` with `ffmpeg_bin="[redacted]"`, `raw_exe="[redacted]"`, and no cookie token leakage | **PASS** |
| 15 | `test_ssrf_url_and_redirect_blocking` | `is_safe_remote_url` blocks loopback, localhost, IPv6 `::1`, `::ffff:127.0.0.1`, RFC1918 private IPs, `169.254.169.254`, `metadata.google.internal`, `.local`/`.internal`, decimal/hex/octal IPs, `ftp://`, embedded credentials, and private DNS resolutions; `safe_http_get` blocks `302` redirects to `127.0.0.1` and `169.254.169.254` | **PASS** |
| 16 | `test_ffmpeg_crlf_sanitization` | `_sanitize_ffmpeg_headers` strips `\r` and `\n` to prevent FFmpeg header injection | **PASS** |
| 17 | `test_cors_parsing_and_preflight_headers` | `_parse_cors_origins` returns `[]` in `production` when unset, localhost list in `development`, trims trailing slashes; `OPTIONS /api/fetch-info` allows `X-IG-Cookie` for configured origin | **PASS** |
| 18 | `test_sanitized_errors_and_size_limits` | Internal exceptions return sanitized `500` without tracebacks/FFmpeg stderr; `> 1 MiB` JSON body returns `413`; `> 16 KiB` cookie returns `400` | **PASS** |
| 19 | `test_ffmpeg_302_redirect_ssrf_blocked_and_probe_accuracy` | `probe_url_has_audio` accurately returns `True` on faststart/regular MP4s and `False` on silent MP4s; `probe_url_has_audio`, `mux_video_audio`, and `extract_mp3_audio` download exclusively via `safe_http_get()`/`download_stream_chunked()` (local temp files only, cleaned in `finally`) and record `0` hits on a `302 -> 127.0.0.1` redirector | **PASS** |
| 20 | `test_trim_download_nan_inf_negative_offset_and_case_insensitive_media_type` | `/api/trim-download` rejects `NaN`, `inf`, and negative `audio_start_offset` with HTTP `400`; `media_type=VIDEO` produces a valid `.mp4` (`ftyp`, `Content-Type: video/mp4`); `trim_media()` validates finiteness/non-negative offset and normalizes `media_type` | **PASS** |
| 21 | `test_netscape_cookie_newline_injection_blocked` | `_parse_cookie_dict()`, `is_valid_instagram_cookie()`, and `convert_to_netscape_content()` strip/reject `\r`, `\n`, `\t`, `\x00` and non-Instagram Netscape domains so injected `.evil.com` lines can never be written to temp cookie files | **PASS** |
| 22 | `test_proxy_image_content_type_filtering_and_nosniff` | `/api/proxy-image` proxies safe image MIME types (`image/jpeg`), returns the SVG avatar fallback for `text/html` and `image/svg+xml` upstreams, and sets `X-Content-Type-Options: nosniff` on all responses | **PASS** |

---

## 3. Frontend & Live Integration Test Results (`frontend/tests/test_frontend.mjs`)

**Command:**
```powershell
node --test frontend/tests/test_frontend.mjs
```
**Result:** `tests 4, pass 4, fail 0` in `4665ms` (**PASS**)

| # | Test Case | What Was Verified | Status |
|---|---|---|---|
| 1 | Frontend production build & syntax check | `npm run build` with `VITE_API_BASE_URL=https://example-run.a.run.app/` emits `"API_BASE_URL": "https://example-run.a.run.app"` (trailing slash stripped); clean `npm run build` restores `dist/` (`10 core assets verified`, `"API_BASE_URL": ""`, zero Catalyst/Render/example URLs); `npm run check` (`node --check dist/config.js && node --check dist/static/js/app.js`) passes | **PASS** |
| 2 | `firebase.json` & `.firebaserc.example` validity | Valid JSON, `public: "frontend/dist"`, SPA rewrite `** → /index.html`, `no-cache, no-store, must-revalidate` on `/index.html` and `/config.js`, global security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`), `.firebaserc.example` uses placeholder `YOUR_FIREBASE_PROJECT_ID`, and no `.firebaserc` exists | **PASS** |
| 3 | `index.html` & `app.js` regression & DOM ID checks | Lucide pinned to `0.468.0` with SRI `sha384-...` + `crossorigin="anonymous"`; `jszip.min.js` present in `src/` & `dist/`; zero `?ig_cookie=` or `appendIgCookieParam`; zero Catalyst/AppSail/Slate/Render refs; `getCookieHeaders` sends `X-IG-Cookie`; `X-File-Size` fallback present; `err instanceof TypeError` cross-browser fallback present; `/api/download-zip` payload sends upstream source URLs; all `document.getElementById(...)` IDs referenced in `app.js` exist in `index.html` | **PASS** |
| 4 | Live Integration (`serve.mjs` + `uvicorn`) | Starts real `node frontend/scripts/serve.mjs` (`127.0.0.1:4173`) and `py -3.11 -m uvicorn app:app` (`CLIPOWN_ENV=production`, `CORS_ORIGINS=http://127.0.0.1:4173`): verifies HTTP `200` on `/`, `/config.js`, `/static/js/app.js`, `/static/css/styles.css`, `/favicon.ico`, `/favicon.png`, and `/nonexistent-spa-route`; verifies `GET /api/health` (`200`), `GET /api/system-diag` (`404`), `OPTIONS /api/fetch-info` CORS preflight with `X-IG-Cookie` (`200` + matching `Access-Control-Allow-Origin`), and rejection of disallowed `Origin` (`https://evil-site.example`), then shuts down both servers cleanly | **PASS** |

---

## 4. Security & Configuration Verification

| Control | Verification Method | Result |
|---|---|---|
| Production debug mode disabled | Inspected `backend/app.py` (`debug=False`, `reload=True` only when `CLIPOWN_ENV=development` and `CLIPOWN_DEBUG=true`) | **PASS** |
| Diagnostic endpoint `/api/system-diag` gated | Tested via `TestClient` + live `uvicorn`: `404` when `CLIPOWN_ENABLE_DIAG=false`; redacted when `true` | **PASS** |
| Stateless `X-IG-Cookie` isolation | Tested sequential requests + `POST /api/settings/cookie` + `401` handling; zero query-string `ig_cookie=` in `app.js` | **PASS** |
| SSRF & redirect protection | Tested 16 unsafe URL forms, mocked private DNS resolution, and real `302` redirects to `127.0.0.1` & `169.254.169.254` | **PASS** |
| FFmpeg CRLF header sanitization | Tested `_sanitize_ffmpeg_headers` + `is_safe_remote_url` checks in `ffmpeg_utils.py` & `trimmer.py` | **PASS** |
| Scoped CORS | Tested `_parse_cors_origins` (production vs dev) + live `OPTIONS` preflight with `X-IG-Cookie` | **PASS** |
| Error sanitization & size limits | Tested `500` error scrubbing, `413` on `> 1 MiB` JSON body, `400` on `> 16 KiB` cookie | **PASS** |
| Legacy hosting & secret hygiene | `Select-String` found zero Catalyst/AppSail/Slate/Render refs in active code/configs; `.gitignore` ignores `.env*`, `cookies.txt`, `frontend/dist/`, `.firebase/` | **PASS** |

---

## 5. Feature Preservation Regression Checklist (R2 — All 16 Features)

| # | Feature | Local / Automated Verification | Live Instagram / Cloud Status |
|---|---|---|---|
| 1 | URL input, validation, paste, clear & sample mode | `TestUrlValidationAndNormalization` + DOM ID & static checks in `test_frontend.mjs` (**PASS**) | Live UI browser click **NOT TESTED** |
| 2 | Instagram Reel downloading (HD 1080p & SD 720p) | Mocked extraction + real FFmpeg mux + `/api/download` MP4 & `> 30 MiB` streaming (**PASS**) | Live `instagram.com` Reel **NOT TESTED** |
| 3 | Single-video post downloading | Mocked `/p/` video extraction + `/api/download` (**PASS**) | Live `instagram.com` video post **NOT TESTED** |
| 4 | Audio preservation, voice+BGM priority & MP3 extraction | `audio_start_offset` extraction + real FFmpeg MP3 + `NoAudioStreamError` (**PASS**) | Live `instagram.com` audio **NOT TESTED** |
| 5 | Single-photo post downloading | Mocked image extraction + `/api/download` image + Lightbox DOM IDs (**PASS**) | Live `instagram.com` photo **NOT TESTED** |
| 6 | Multi-media / carousel processing & selection | Mocked carousel extraction + UI DOM IDs & selection handlers verified (**PASS**) | Live browser interaction **NOT TESTED** |
| 7 | Carousel ZIP packaging (`JSZip` & `/api/download-zip`) | `jszip.min.js` present + `app.js` payload check + real server ZIP of video/image/audio (**PASS**) | Live browser download **NOT TESTED** |
| 8 | Carousel background audio preview & MP3 download | Carousel audio extraction + `/api/download` MP3 + DOM IDs (**PASS**) | Live browser playback **NOT TESTED** |
| 9 | In-browser video preview & synchronized streaming | Real `/api/stream` (`200` and `206 Partial Content` Range) (**PASS**) | Live `<video>` scrubbing **NOT TESTED** |
| 10 | Precision clip trimmer (Video MP4 & Audio MP3) | Real FFmpeg `trim_media` + `/api/trim-download` MP4/MP3 & validation (**PASS**) | Live slider drag **NOT TESTED** |
| 11 | Full-size image lightbox viewer | DOM IDs (`imageViewerModal`, `btnImageViewerPrev/Next`, etc.) verified in `index.html` & `app.js` (**PASS**) | Live browser interaction **NOT TESTED** |
| 12 | Creator avatar proxy & SVG fallback | Real `/api/proxy-image` JPG proxy + inline SVG fallback (**PASS**) | Live Instagram CDN **NOT TESTED** |
| 13 | Real-time download progress bar, cancel & retry | `X-File-Size` header fallback, `err instanceof TypeError`, progress DOM IDs verified (**PASS**) | Live browser download **NOT TESTED** |
| 14 | Session cookie settings & expiry recovery | `X-IG-Cookie` stateless isolation + `401 session_expired` + settings endpoints (**PASS**) | Live Instagram session **NOT TESTED** |
| 15 | Toast notifications, copy link, FAQ, Privacy/Terms, UI | DOM IDs verified + `serve.mjs` serves HTML/CSS/JS/assets HTTP `200` (**PASS**) | Visual browser render **NOT TESTED** |
| 16 | Health, root status & gated `/api/system-diag` | Tested via `TestClient`/ASGI and live `uvicorn` (`200` health, `404` diag) (**PASS**) | Live Cloud Run URL **NOT TESTED** |

---

## 6. Container (`docker build`) & Unexecuted Live Cloud Checks (`NOT TESTED`)

| Check | Exact Observed Output / Reason | Status |
|---|---|---|
| `docker build` (`backend/Dockerfile`) | `docker --version` returned `docker : The term 'docker' is not recognized as the name of a cmdlet, function, script file, or operable program.` (Docker CLI/daemon is not installed on this host). | **NOT TESTED** |
| Firebase Hosting deployment | Forbidden by R7 ("do not deploy without explicit user approval"). | **NOT TESTED** |
| Google Cloud Run deployment & `--use-http2` | Forbidden by R7; requires GCP project/billing & Cloud Build or Docker push. | **NOT TESTED** |
| Secret Manager (`INSTAGRAM_COOKIE`) mount | Requires live GCP project and Cloud Run revision. | **NOT TESTED** |
| Live `instagram.com` end-to-end extraction | External Instagram extraction depends on live Instagram network responses and optional real user session cookies; tested deterministically via mocks + real FFmpeg locally. | **NOT TESTED** |

---

## 7. Pre-Existing / Environmental Notes (Unrelated to Migration)

1. **`pytest` and `httpx` not installed locally:** The workspace Python 3.11 environment includes `backend/requirements.txt` dependencies (`fastapi 0.141.1`, `uvicorn 0.52.4`, `yt-dlp`, `curl_cffi`, `imageio-ffmpeg`, `requests`), while optional dev/test packages `pytest` and `httpx` are not installed. `backend/tests/test_clipown_backend.py` uses standard-library `unittest` (compatible with `pytest`) and falls back seamlessly to a real ASGI 3.0 invoker when `httpx` is absent.
2. **Historical PDF Documentation:** `generate_documentation_pdf.py` and `ClipOwn_Full_Documentation.pdf` remain in the repository untouched as historical pre-migration project artifacts referencing Render/Catalyst.
