# ClipOwn - Modern Instagram Video & Reel Downloader ⚡ (v1.2.4 Release)

A high-performance, modern web application designed to download Instagram Reels, Videos, Carousels, and Posts in crystal-clear High Definition. Built with a sleek dark glassmorphism interface, real-time clipboard integration, server-accelerated video streaming, precision clip trimmer, and zero third-party ads.

☁️ **Target Cloud Architecture**: **Firebase Hosting** (`frontend/dist/`) + **Google Cloud Run** (`backend/` container). See [`GOOGLE_CLOUD_MIGRATION_AUDIT.md`](GOOGLE_CLOUD_MIGRATION_AUDIT.md) and [`GOOGLE_CLOUD_DEPLOYMENT.md`](GOOGLE_CLOUD_DEPLOYMENT.md) for architecture and deployment details.

---

## 🌟 Key Features

- **Modern Glassmorphic UI**: Cosmic dark theme (`#090a11`), Instagram radial gradient glow, Lucide icons, and smooth micro-interactions.
- **1-Click Clipboard Paste**: Instant URL insertion using the modern Web Clipboard API (`navigator.clipboard`).
- **Creator Voice + BGM Preservation**: Prioritizes Instagram's master rendered audio stream so spoken voice and synchronized background music are fully preserved.
- **Instagram Carousel Support**: Full multi-item detection, individual item selection, Select All / Deselect All, individual item downloads, and one-click bulk ZIP bundle generation.
- **Carousel Audio Extraction**: Detects and extracts dedicated audio tracks from multi-image and video carousel posts with 1-click high-bitrate MP3 download.
- **Full-Size Image Lightbox Viewer**: High-definition interactive image viewer modal with keyboard navigation (arrow keys, Escape) and smooth transitions.
- **Single Image Post Downloads**: Instant high-resolution original JPG downloads for single photo posts.
- **Precision Clip Trimmer**: Interactive dual-range slider with 0.5s precision, preset buttons (Full, First 15s, First 30s, Last 15s), live clip playback auditioning, and trimmed MP4/MP3 downloads.
- **Full HD Video & Audio Muxing**: Automatic FFmpeg background muxing for 1080p/720p DASH video streams and high-bitrate (192kbps) MP3 extraction.
- **Same-Origin Avatar Proxy**: Built-in `/api/proxy-image` route to load creator profile photos cleanly without CORS or referrer restrictions, backed by gradient SVG fallbacks.
- **Direct Attachment Streaming**: Backend streams files directly with `Content-Disposition: attachment` headers, bypassing third-party redirection ads.
- **Instagram Authentication Support**: Optional session cookie support (`INSTAGRAM_COOKIE` / Settings Modal) to reliably unlock private or age-restricted Reels.
- **Interactive Sample Mode**: Includes a "Try sample Reel" button to immediately test the download pipeline.
- **Fully Responsive**: Seamlessly optimized for desktop, tablet, iOS Safari, and Android.

---

## 📁 Project Structure

```
ClipOwn/
├── frontend/                          # Firebase Hosting ready vanilla SPA
│   ├── public/
│   │   ├── favicon.ico
│   │   ├── favicon.png
│   │   └── static/images/             # Brand logo & icons
│   ├── src/
│   │   ├── index.html                 # Semantic HTML5 single-page application
│   │   ├── css/styles.css             # Dark glassmorphism styles & responsive layout
│   │   └── js/
│   │       ├── app.js                 # Client logic, Clipboard API, Lightbox & API routing
│   │       └── jszip.min.js           # Client-side carousel ZIP packaging
│   ├── scripts/
│   │   ├── build.mjs                  # Zero-dependency build -> emits dist/ + config.js
│   │   └── serve.mjs                  # Local SPA preview server (127.0.0.1:4173)
│   ├── package.json
│   └── .env.example
├── backend/                           # Stateless FastAPI media backend (Google Cloud Run)
│   ├── app.py                         # FastAPI API server (binds 0.0.0.0:$PORT)
│   ├── extractor.py                   # Multi-engine Instagram extractor (yt-dlp + DASH + API)
│   ├── ffmpeg_utils.py                # FFmpeg locator & video/audio mux/MP3 pipeline
│   ├── trimmer.py                     # Precision clip trimmer
│   ├── requirements.txt               # Python dependencies
│   ├── Dockerfile                     # Production container (python:3.11-slim + ffmpeg, non-root)
│   ├── .dockerignore
│   └── .env.example
├── firebase.json                      # Firebase Hosting config (public: frontend/dist)
├── .firebaserc.example                # Firebase project mapping template
├── GOOGLE_CLOUD_MIGRATION_AUDIT.md    # Pre-modification audit & storage evaluation
├── GOOGLE_CLOUD_DEPLOYMENT.md         # 16-step Google Cloud deployment runbook
├── .gitignore
└── README.md                          # Project documentation
```

---

## 🚀 Quick Start Guide (Local Development)

### 1. Start the Backend API (`backend/`)
Make sure Python 3.11+ and FFmpeg are installed (or `imageio-ffmpeg` from `requirements.txt`):
```bash
cd backend
pip install -r requirements.txt
cp .env.example .env
# In .env, set CLIPOWN_ENV=development for local localhost CORS defaults
uvicorn app:app --host 127.0.0.1 --port 8080
```
API health check: `http://127.0.0.1:8080/api/health`

### 2. Build & Run the Frontend (`frontend/`)
Requires Node.js 18+:
```bash
cd frontend
cp .env.example .env
# frontend/.env.example defaults VITE_API_BASE_URL=http://127.0.0.1:8080
npm run build
npm run check
npm run preview
```
Open in browser: `http://127.0.0.1:4173`

---

## ☁️ Google Cloud Deployment Architecture

- **Frontend (`frontend/dist/`) → Firebase Hosting**:
  - Build with `VITE_API_BASE_URL=https://YOUR_CLOUD_RUN_SERVICE_URL npm run build` inside `frontend/`.
  - `firebase.json` serves `frontend/dist`, applies `no-cache, no-store, must-revalidate` to `/index.html` and `/config.js`, long-lived immutable caching to `/static/**`, SPA rewrites to `/index.html`, and security headers.
- **Backend (`backend/`) → Google Cloud Run**:
  - Containerized via `backend/Dockerfile` (`python:3.11-slim`, system `ffmpeg`, non-root `appuser`, listening on `0.0.0.0:$PORT`).
  - Stateless per-request processing using ephemeral `/tmp` tmpfs and `BackgroundTasks` cleanup (no Cloud Storage bucket required).
  - Recommended Cloud Run settings: `--memory=2Gi`, `--cpu=2`, `--timeout=300`, `--concurrency=4`, `--use-http2`, plus `CORS_ORIGINS` restricted to your Firebase Hosting origins and optional `INSTAGRAM_COOKIE` via Secret Manager.
- See [`GOOGLE_CLOUD_DEPLOYMENT.md`](GOOGLE_CLOUD_DEPLOYMENT.md) for the complete 16-step deployment guide.

---

## 👨‍💻 Developer & Contact

- **Lead Developer**: **Aravind kumar k**
- **Location**: Tiruppur, Tamil Nadu, India 📍
- **Email Support**: [aravindvjm2004@gmail.com](mailto:aravindvjm2004@gmail.com) ✉️
- **Contact Number**: [+91 8807006909](tel:8807006909) 📞
- **GitHub**: [github.com/Aravind0511](https://github.com/Aravind0511) 🐙
- **LinkedIn**: [linkedin.com/in/aravind-k0504](https://www.linkedin.com/in/aravind-k0504/) 💼

---

## ⚙️ Optional: Instagram Session Cookie Configuration

Instagram frequently limits anonymous public requests. If an Instagram post requires authentication:
1. Open the web app and click **Settings** (top right) or the notice banner.
2. In your browser, log in to [instagram.com](https://www.instagram.com).
3. Press `F12` > **Application** > **Cookies** > copy the value of `sessionid`.
4. Paste the value in ClipOwn's Settings Modal and click **Save Settings**.
5. All restricted reels and posts can now be downloaded with full original audio and video streams!



📜 Copyright & Usage

Copyright © 2026 Aravind. All Rights Reserved.

ClipOwn and its source code are the intellectual property of the project author.

This repository is publicly available for viewing and educational/reference purposes only. You may view the source code on GitHub, but you may not:

- ❌ Copy or reproduce the source code
- ❌ Modify or create derivative works
- ❌ Redistribute or republish the source code
- ❌ Use the source code in another project
- ❌ Use the source code for commercial purposes
- ❌ Claim the source code or project as your own

No permission is granted to reuse, copy, modify, distribute, or commercially exploit any part of this project's source code without prior written permission from the author.

For permission to use any part of the code, please contact the project author.

All rights reserved.
