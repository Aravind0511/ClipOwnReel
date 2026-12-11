# ClipOwn Music

Dedicated module for **ClipOwn Music**, separated from the Instagram Downloader while sharing the same Firebase Hosting + Google Cloud Run deployment.

## Folder Structure

```
music/
├── frontend/
│   ├── music.html          # Main ClipOwn Music UI
│   ├── css/music.css       # Dark glassmorphism styles & wavy progress bar
│   └── js/music.js         # Player, YouTube IFrame API & backend API client
├── backend/
│   ├── __init__.py
│   └── router.py           # FastAPI /api/music/* router with TTL cache
└── README.md
```

## API Connection

1. **YouTube Data API v3 (Full-Length Playback):**
   - Set `YOUTUBE_API_KEY` in `backend/.env` (or Google Cloud Secret Manager).
   - `/api/music/feed` and `/api/music/search` return playable `youtubeId` tracks, played via the visible YouTube IFrame Player API.
2. **Automatic Fallback (No API Key Required):**
   - When `YOUTUBE_API_KEY` is not set, `/api/music/*` (and the frontend fallback) fetches real **Tamil, Hindi, Telugu, Malayalam, Electronic, and Lo-Fi** tracks from the iTunes Search API (`country=IN`) with 30-second AAC audio streams.
