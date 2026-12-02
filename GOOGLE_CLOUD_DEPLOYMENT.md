# ClipOwn — Google Cloud Production Deployment Guide (16 Steps)

This runbook provides repository-specific commands to deploy **ClipOwn** to **Firebase Hosting** (`frontend/dist/`) and **Google Cloud Run** (`backend/`).

> **Important:** All values wrapped in `<...>` (such as `<YOUR_GCP_PROJECT_ID>`, `<YOUR_FIREBASE_PROJECT_ID>`, `<YOUR_REGION>`, `<YOUR_CLOUD_RUN_URL>`) are placeholders. Replace them with your real values before running commands. Never commit `.env`, `.firebaserc`, or real Instagram cookies to Git.

---

## Step 1: GCP Project Setup

1. Install the [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) and authenticate:
   ```bash
   gcloud auth login
   ```
2. Create a new GCP project (or select an existing one) and link an active billing account (required for Cloud Run and Artifact Registry):
   ```bash
   # Optional: create a new project
   gcloud projects create <YOUR_GCP_PROJECT_ID> --name="ClipOwn"

   # Set active project
   gcloud config set project <YOUR_GCP_PROJECT_ID>

   # Link billing account (list IDs with: gcloud billing accounts list)
   gcloud billing projects link <YOUR_GCP_PROJECT_ID> --billing-account=<YOUR_BILLING_ACCOUNT_ID>
   ```

---

## Step 2: Enabling Required APIs

Enable Cloud Run, Cloud Build, Artifact Registry, Secret Manager, and Firebase APIs on `<YOUR_GCP_PROJECT_ID>`:

```bash
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  secretmanager.googleapis.com \
  firebase.googleapis.com \
  firebasehosting.googleapis.com
```

---

## Step 3: Firebase Hosting Setup

The repository root already includes [`firebase.json`](firebase.json) and [`\.firebaserc.example`](.firebaserc.example):

- `firebase.json` serves `frontend/dist`, configures `"cleanUrls": true`, `"trailingSlash": false`, SPA rewrite (`**` → `/index.html`), security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`), `Cache-Control: no-cache, no-store, must-revalidate` on `/index.html` and `/config.js`, and immutable 1-year caching on `/static/**`.

1. Install the Firebase CLI (requires Node.js 18+) and authenticate:
   ```bash
   npm install -g firebase-tools
   firebase login
   ```
2. Add Firebase to `<YOUR_GCP_PROJECT_ID>` (or use your existing Firebase project ID `<YOUR_FIREBASE_PROJECT_ID>`):
   ```bash
   firebase projects:addfirebase <YOUR_GCP_PROJECT_ID>
   ```
3. Create your local `.firebaserc` (gitignored/local-only; never commit real project IDs if keeping the template clean) from `.firebaserc.example`:
   ```bash
   # Linux / macOS
   cp .firebaserc.example .firebaserc

   # PowerShell (Windows)
   Copy-Item .firebaserc.example .firebaserc
   ```
   Edit `.firebaserc` to replace `YOUR_FIREBASE_PROJECT_ID` with `<YOUR_FIREBASE_PROJECT_ID>`:
   ```json
   {
     "projects": {
       "default": "<YOUR_FIREBASE_PROJECT_ID>"
     }
   }
   ```

---

## Step 4: Frontend Production Build

`frontend/scripts/build.mjs` reads `VITE_API_BASE_URL` (or `API_BASE_URL`) from process environment variables or `frontend/.env`, strips trailing slashes, and writes `window.__CLIPOWN_CONFIG__` into `frontend/dist/config.js`.

For your initial Firebase Hosting deploy (before the Cloud Run URL exists), build with an empty or temporary placeholder URL — you will rebuild with the real Cloud Run URL in **Step 12**:

```bash
cd frontend
# Initial build (same-origin placeholder until Cloud Run URL is issued in Step 8)
npm run build
npm run check
cd ..
```

Verify `npm run check` (`node --check dist/config.js && node --check dist/static/js/app.js`) exits `0` and `frontend/dist/` contains all 10 required assets.

---

## Step 5: Deploying Frontend to Firebase Hosting

Deploy the static SPA from the repository root (where `firebase.json` resides):

```bash
firebase deploy --only hosting
```

Firebase CLI outputs your live hosting URLs:
- `https://<YOUR_FIREBASE_PROJECT_ID>.web.app`
- `https://<YOUR_FIREBASE_PROJECT_ID>.firebaseapp.com`

---

## Step 6: Cloud Run & Artifact Registry Setup

1. Choose a Cloud Run region (for example `us-central1` or `asia-south1`) and set it as default:
   ```bash
   gcloud config set run/region <YOUR_REGION>
   ```
2. Create a Docker repository in Google Cloud Artifact Registry:
   ```bash
   gcloud artifacts repositories create <YOUR_AR_REPO> \
     --repository-format=docker \
     --location=<YOUR_REGION> \
     --description="ClipOwn backend container images"
   ```
3. If pushing locally with Docker, configure Docker authentication for Artifact Registry:
   ```bash
   gcloud auth configure-docker <YOUR_REGION>-docker.pkg.dev
   ```

---

## Step 7: Building & Pushing the Backend Container Image

The backend container definition in [`backend/Dockerfile`](backend/Dockerfile) uses `python:3.11-slim`, installs system `ffmpeg` and `ca-certificates`, installs Python dependencies from `backend/requirements.txt`, copies only `app.py`, `extractor.py`, `ffmpeg_utils.py`, and `trimmer.py`, runs as non-root `appuser` (UID `10001`), and binds `uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080}`. [`backend/.dockerignore`](backend/.dockerignore) excludes `.env`, `tests/`, `bin/`, `*.mp4`, `*.mp3`, `*.zip`, and `.git/`.

Choose **one** of the two build methods below:

### Option A: Build Remotely with Google Cloud Build (Recommended — no local Docker required)

```bash
gcloud builds submit ./backend \
  --tag <YOUR_REGION>-docker.pkg.dev/<YOUR_GCP_PROJECT_ID>/<YOUR_AR_REPO>/clipown-backend:latest
```

### Option B: Build & Push Locally with Docker

```bash
docker build --platform linux/amd64 \
  -t <YOUR_REGION>-docker.pkg.dev/<YOUR_GCP_PROJECT_ID>/<YOUR_AR_REPO>/clipown-backend:latest \
  ./backend

docker push <YOUR_REGION>-docker.pkg.dev/<YOUR_GCP_PROJECT_ID>/<YOUR_AR_REPO>/clipown-backend:latest
```

---

## Step 8: Deploying Backend to Google Cloud Run

Deploy the container image to Cloud Run with settings tuned for FFmpeg video muxing, trimming, and `/tmp` in-memory `tmpfs`:

```bash
gcloud run deploy <YOUR_CLOUD_RUN_SERVICE> \
  --image=<YOUR_REGION>-docker.pkg.dev/<YOUR_GCP_PROJECT_ID>/<YOUR_AR_REPO>/clipown-backend:latest \
  --platform=managed \
  --region=<YOUR_REGION> \
  --allow-unauthenticated \
  --port=8080 \
  --memory=2Gi \
  --cpu=2 \
  --timeout=300 \
  --concurrency=4 \
  --use-http2 \
  --min-instances=0 \
  --max-instances=10 \
  --set-env-vars="CLIPOWN_ENV=production,CLIPOWN_PREVIEW_CACHE_MAX=3,CLIPOWN_ENABLE_DIAG=false,LOG_LEVEL=INFO,CORS_ORIGINS=https://<YOUR_FIREBASE_PROJECT_ID>.web.app^:^https://<YOUR_FIREBASE_PROJECT_ID>.firebaseapp.com"
```

> **Note on `^:^` delimiter:** `gcloud run deploy --set-env-vars` uses `,` as a separator between key-value pairs; prefixing with `^:^` (or passing an `--env-vars-file` YAML) allows commas inside `CORS_ORIGINS` (see Step 9).

### Cloud Run Resource & Storage Notes
- **`--port=8080`:** Matches `EXPOSE 8080` and `${PORT:-8080}` in `backend/Dockerfile`.
- **`--memory=2Gi --cpu=2`:** Cloud Run `/tmp` is backed by RAM (`tmpfs`), shared with FFmpeg (`libx264` trimming, muxing, ZIP assembly, and up to `CLIPOWN_PREVIEW_CACHE_MAX` cached previews). `2Gi` prevents OOM kills under concurrent jobs.
- **`--concurrency=4`:** Caps concurrent requests per instance so parallel FFmpeg processes do not exhaust CPU or `/tmp` tmpfs.
- **`--timeout=300` (up to `600`):** Handles long video muxing and up to 600-second trims without premature gateway timeouts (use `--timeout=600` if users regularly trim full 10-minute videos).
- **`--use-http2`:** Enables end-to-end HTTP/2 streaming so responses larger than 32 MB are not blocked by Cloud Run's 32 MB HTTP/1 buffered limit (the backend also automatically switches files `> 30 MiB` to chunked `StreamingResponse` with `X-File-Size`).
- **`--min-instances=0` (or `1`):** `0` minimizes idle cost (scale-to-zero); set `1` if you want to eliminate cold starts.
- **Google Cloud Storage (GCS) Non-Requirement:** GCS is **not** required. Every download, mux, trim, and ZIP operation completes synchronously within a single request using ephemeral `/tmp` with immediate `BackgroundTasks` / generator `finally` deletion.

Record the deployed Service URL returned by `gcloud run deploy` (for example `https://<YOUR_CLOUD_RUN_SERVICE>-<HASH>-<REGION>.a.run.app`, referred to below as `<YOUR_CLOUD_RUN_URL>`).

---

## Step 9: Environment Variables Configuration

Review [`backend/.env.example`](backend/.env.example) for all supported backend environment variables:

| Variable | Recommended Production Value | Purpose |
|---|---|---|
| `CLIPOWN_ENV` | `production` | Disables dev `uvicorn` reload and enforces strict `CORS_ORIGINS` |
| `CLIPOWN_DEBUG` | `false` | Must remain `false` in production |
| `CLIPOWN_PREVIEW_CACHE_MAX` | `3` | Bounds `/tmp/clipown_prev_*.mp4` cache (clamped `1..10`) |
| `CLIPOWN_ENABLE_DIAG` | `false` | Keeps `/api/system-diag` returning `404` in production |
| `CORS_ORIGINS` | `https://<YOUR_FIREBASE_PROJECT_ID>.web.app,https://<YOUR_FIREBASE_PROJECT_ID>.firebaseapp.com` | Comma-separated allowed frontend origins (no trailing slashes) |
| `LOG_LEVEL` | `INFO` | Controls Cloud Logging verbosity (`INFO` or `WARNING`) |

To update environment variables cleanly without delimiter escaping issues, create a temporary local `env.yaml` (gitignored — do not commit) or pass `--env-vars-file`:

```yaml
# Example env.yaml (keep local, do not commit)
CLIPOWN_ENV: "production"
CLIPOWN_DEBUG: "false"
CLIPOWN_PREVIEW_CACHE_MAX: "3"
CLIPOWN_ENABLE_DIAG: "false"
LOG_LEVEL: "INFO"
CORS_ORIGINS: "https://<YOUR_FIREBASE_PROJECT_ID>.web.app,https://<YOUR_FIREBASE_PROJECT_ID>.firebaseapp.com"
```

```bash
gcloud run services update <YOUR_CLOUD_RUN_SERVICE> \
  --region=<YOUR_REGION> \
  --env-vars-file=env.yaml
```

---

## Step 10: Google Cloud Secret Manager Setup

Server-side Instagram cookies (`INSTAGRAM_COOKIE` or `INSTAGRAM_SESSIONID`) are **optional**—end users can supply their own cookie per request via the frontend Settings modal (`X-IG-Cookie` header), which never mutates server state. If you want a read-only server fallback cookie for unauthenticated requests from GCP datacenter IPs, store it in **Secret Manager**:

1. Create the secret (never put real cookies in Git or plain env vars):
   ```bash
   printf '%s' '<YOUR_INSTAGRAM_COOKIE_OR_SESSIONID>' | \
     gcloud secrets create clipown-instagram-cookie --data-file=-
   ```
   *(To rotate later: `printf '%s' '<NEW_COOKIE>' | gcloud secrets versions add clipown-instagram-cookie --data-file=-`.)*
2. Identify the Cloud Run runtime service account (by default `<PROJECT_NUMBER>-compute@developer.gserviceaccount.com`, or a dedicated service account `<YOUR_SERVICE_ACCOUNT>`):
   ```bash
   gcloud run services describe <YOUR_CLOUD_RUN_SERVICE> \
     --region=<YOUR_REGION> \
     --format='value(spec.template.spec.serviceAccountName)'
   ```
3. Grant the runtime service account access to read the secret:
   ```bash
   gcloud secrets add-iam-policy-binding clipown-instagram-cookie \
     --member="serviceAccount:<YOUR_SERVICE_ACCOUNT>" \
     --role="roles/secretmanager.secretAccessor"
   ```
4. Mount the secret into Cloud Run:
   ```bash
   gcloud run services update <YOUR_CLOUD_RUN_SERVICE> \
     --region=<YOUR_REGION> \
     --set-secrets="INSTAGRAM_COOKIE=clipown-instagram-cookie:latest"
   ```

---

## Step 11: CORS Configuration & Verification

`backend/app.py` restricts CORS in production (`CLIPOWN_ENV=production`) to the exact origins listed in `CORS_ORIGINS` (stripping trailing slashes), allowing methods `GET, POST, HEAD, OPTIONS`, request headers `Content-Type, X-IG-Cookie, Range`, and exposing `Content-Length, Content-Disposition, Content-Range, Accept-Ranges, X-File-Size`.

Verify preflight behavior against `<YOUR_CLOUD_RUN_URL>`:

```bash
curl -i -X OPTIONS "<YOUR_CLOUD_RUN_URL>/api/fetch-info" \
  -H "Origin: https://<YOUR_FIREBASE_PROJECT_ID>.web.app" \
  -H "Access-Control-Request-Method: GET" \
  -H "Access-Control-Request-Headers: X-IG-Cookie"
```

Confirm the response includes:
- `HTTP/2 200`
- `access-control-allow-origin: https://<YOUR_FIREBASE_PROJECT_ID>.web.app`
- `access-control-allow-headers` containing `X-IG-Cookie`

---

## Step 12: Connecting Frontend to Backend

Now inject the real `<YOUR_CLOUD_RUN_URL>` (with **no trailing slash**) into `frontend/dist/config.js` and redeploy Firebase Hosting:

1. Build `frontend/` with `VITE_API_BASE_URL`:
   ```bash
   cd frontend

   # Linux / macOS
   VITE_API_BASE_URL="<YOUR_CLOUD_RUN_URL>" npm run build
   npm run check

   # PowerShell (Windows)
   $env:VITE_API_BASE_URL="<YOUR_CLOUD_RUN_URL>"
   npm run build
   npm run check
   Remove-Item Env:VITE_API_BASE_URL

   cd ..
   ```
   Verify `frontend/dist/config.js` contains `"API_BASE_URL": "<YOUR_CLOUD_RUN_URL>"`.
2. Redeploy Firebase Hosting from the repo root:
   ```bash
   firebase deploy --only hosting
   ```
3. Verify the live config endpoint is not stale-cached:
   ```bash
   curl -i "https://<YOUR_FIREBASE_PROJECT_ID>.web.app/config.js"
   ```
   Confirm `Cache-Control: no-cache, no-store, must-revalidate` and `"API_BASE_URL": "<YOUR_CLOUD_RUN_URL>"`.

---

## Step 13: Custom Domain Configuration

### Frontend Custom Domain (Firebase Hosting)
1. Open the [Firebase Console](https://console.firebase.google.com/) → **Hosting** → **Add custom domain** and enter `<YOUR_CUSTOM_FRONTEND_DOMAIN>` (e.g., `clipown.example.com`).
2. Add the DNS verification TXT record and A/AAAA records provided by Firebase at your DNS registrar.
3. Update Cloud Run `CORS_ORIGINS` (Step 9) to include your custom domain alongside `.web.app` and `.firebaseapp.com`:
   ```
   CORS_ORIGINS="https://<YOUR_CUSTOM_FRONTEND_DOMAIN>,https://<YOUR_FIREBASE_PROJECT_ID>.web.app,https://<YOUR_FIREBASE_PROJECT_ID>.firebaseapp.com"
   ```

### Optional Custom API Domain (Cloud Run)
- Either keep `<YOUR_CLOUD_RUN_URL>` in `VITE_API_BASE_URL` (recommended; automatic Google-managed TLS and HTTP/2) or map `<YOUR_CUSTOM_API_DOMAIN>` via Cloud Run Domain Mappings / Cloud Load Balancing, then rebuild and redeploy `frontend/dist/config.js` with `VITE_API_BASE_URL=https://<YOUR_CUSTOM_API_DOMAIN>`.

---

## Step 14: HTTPS & Security Verification

Run these checks against your live URLs before sharing the app:

1. **HTTPS & Security Headers (Firebase Hosting):**
   ```bash
   curl -I "https://<YOUR_FIREBASE_PROJECT_ID>.web.app/"
   ```
   Confirm `HTTP/2 200`, `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: strict-origin-when-cross-origin`, and `cache-control: no-cache, no-store, must-revalidate`.
2. **Diagnostic Endpoint Disabled:**
   ```bash
   curl -i "<YOUR_CLOUD_RUN_URL>/api/system-diag"
   ```
   Confirm `404 Not Found` (`CLIPOWN_ENABLE_DIAG=false`).
3. **SSRF Guard Verification:**
   ```bash
   curl -i "<YOUR_CLOUD_RUN_URL>/api/proxy-image?url=http://169.254.169.254/latest/meta-data/"
   curl -i "<YOUR_CLOUD_RUN_URL>/api/download?url=http://127.0.0.1:8080/api/health"
   ```
   Confirm both return `400 Bad Request`.
4. **Cookie Transport & Secret Hygiene:**
   - Open browser DevTools → Network while fetching a Reel with a saved cookie in Settings: verify `sessionid` is sent in the `X-IG-Cookie` request header and **never** appears as `?ig_cookie=` in the URL query string.
   - Verify `git status` shows no `.env`, `.firebaserc`, or `cookies.txt` tracked.

---

## Step 15: Live End-to-End Testing Checklist

After deploying both services, test every preserved ClipOwn feature in a live browser (`https://<YOUR_FIREBASE_PROJECT_ID>.web.app`):

- [ ] **Health Check:** `GET <YOUR_CLOUD_RUN_URL>/api/health` returns `200` `{"status":"ok","service":"ClipOwn Downloader","version":"1.2.4"}`.
- [ ] **Diagnostic Gate:** `GET <YOUR_CLOUD_RUN_URL>/api/system-diag` returns `404`.
- [ ] **Instagram Reel (Sample / Public):** Click **Try sample Reel** (or paste a public Reel URL) → metadata, thumbnail, creator avatar (`/api/proxy-image`), and video preview (`/api/stream` with `206` Range scrubbing) load; **Download Video HD (1080p)**, **Download 720p**, and **Download Audio Only (MP3)** produce valid files with synchronized audio.
- [ ] **Single-Video Post (`/p/`):** Paste a public single-video post → downloads MP4 with audio.
- [ ] **Single-Photo Post (`/p/`):** Paste a public single-photo post → opens full-size lightbox viewer and downloads `.jpg`.
- [ ] **Carousel Post:** Paste a multi-item carousel → **Select All / Deselect All**, single-item download, **Download All (ZIP)** (`JSZip` client bundle + carousel background audio MP3 if present), and lightbox Prev/Next navigation.
- [ ] **Precision Clip Trimmer:** Adjust start/end sliders and presets (`First 15s`, `Last 15s`), audition playback, download **Trimmed Video (HD)** (`.mp4`) and **Trimmed Audio (MP3)** (`.mp3`).
- [ ] **Session Cookie Settings & 401 Recovery:** Save a test cookie in Settings (`localStorage` + masked UI + `X-IG-Cookie` header), clear cookie, and verify invalid/expired cookie handling.
- [ ] **Error & Cancellation UX:** Test invalid non-Instagram URL rejection (`400`), cancel an active download with **Cancel**, and test responsive mobile layout.

---

## Step 16: Logs, Monitoring, Troubleshooting & Updating/Redeploying

### Viewing Cloud Run Logs
```bash
gcloud run services logs read <YOUR_CLOUD_RUN_SERVICE> \
  --region=<YOUR_REGION> \
  --limit=100
```
Or view structured logs in **Google Cloud Console → Cloud Run → `<YOUR_CLOUD_RUN_SERVICE>` → Logs** (filter by `severity>=ERROR`).

### Common Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| CORS error in browser console | `CORS_ORIGINS` missing exact origin or has trailing `/` | Update `CORS_ORIGINS` (Step 9) to match `https://<YOUR_FIREBASE_PROJECT_ID>.web.app` exactly |
| Frontend still calls old backend URL | Forgot to rebuild/redeploy `dist/config.js` | Re-run Step 12 (`VITE_API_BASE_URL=... npm run build` + `firebase deploy --only hosting`) |
| `503` / container restart during large video mux/trim | `/tmp` tmpfs + FFmpeg exceeded memory limit | Ensure `--memory=2Gi`, `--concurrency=4`, and `CLIPOWN_PREVIEW_CACHE_MAX=3` |
| Download fails or truncates near ~32 MB | HTTP/1 response limit hit | Ensure `--use-http2` is enabled on Cloud Run (Step 8) |
| Reel audio missing on cloud IP | Instagram datacenter IP audio restriction | Add user cookie in Settings (`X-IG-Cookie`) or mount `INSTAGRAM_COOKIE` via Secret Manager (Step 10) |
| `404` on `/api/system-diag` | Expected production security behavior | Temporarily set `CLIPOWN_ENABLE_DIAG=true` only during debugging, then revert to `false` |

### Updating & Redeploying

**Backend update:**
```bash
gcloud builds submit ./backend \
  --tag <YOUR_REGION>-docker.pkg.dev/<YOUR_GCP_PROJECT_ID>/<YOUR_AR_REPO>/clipown-backend:latest

gcloud run deploy <YOUR_CLOUD_RUN_SERVICE> \
  --image=<YOUR_REGION>-docker.pkg.dev/<YOUR_GCP_PROJECT_ID>/<YOUR_AR_REPO>/clipown-backend:latest \
  --region=<YOUR_REGION>
```

**Frontend update:**
```bash
cd frontend
VITE_API_BASE_URL="<YOUR_CLOUD_RUN_URL>" npm run build
npm run check
cd ..
firebase deploy --only hosting
```
