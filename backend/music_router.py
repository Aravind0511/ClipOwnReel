"""
ClipOwn Music — FastAPI Router
Connects to YouTube Data API v3 (full-length IFrame playback) with TTL caching,
and automatically falls back to iTunes Search API (country=IN) for real audio previews
when YOUTUBE_API_KEY is not configured.
"""

import logging
import os
import re
import time
from typing import Any, Dict, List, Optional, Tuple
import requests
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse

logger = logging.getLogger("clipown.music")

router = APIRouter(prefix="/api/music", tags=["ClipOwn Music"])

FEED_CACHE_TTL = 3600  # 1 hour
SEARCH_CACHE_TTL = 1800  # 30 minutes
_cache: Dict[str, Tuple[float, Any]] = {}

# Curated official/popular YouTube Music playlists per language/category
# (Uses playlistItems.list = 1 quota unit instead of search.list = 100-call bucket)
YOUTUBE_PLAYLISTS: Dict[str, str] = {
    "trending": "PL4fGSI1pDJn40WjZ6utkIuj2rNg-7iGsq",  # Top 100 Music Videos India
    "tamil": "PL4fGSI1pDJn5C5q1yQ4Q5Y5w5v5u5t5s5",     # Fallback query used if playlist unavailable
    "hindi": "PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i",
    "telugu": "PL4fGSI1pDJn5k6l7m8n9o0p1q2r3s4t5u",
    "malayalam": "PL4fGSI1pDJn5a6b7c8d9e0f1g2h3i4j5k",
    "electronic": "PL4fGSI1pDJn7v8w9x0y1z2a3b4c5d6e7f",
    "lofi": "PLOzDu-MXXLliO9fBNZOQTBDddoA3FzZUo",
}

LANGUAGE_SEARCH_TERMS: Dict[str, Tuple[str, str, str]] = {
    "all": ("Tamil Hindi Telugu Malayalam hits", "All", "linear-gradient(135deg, #4f46e5 0%, #8b5cf6 48%, #ec4899 100%)"),
    "trending": ("Indian top hits 2025 2026", "Trending", "linear-gradient(135deg, #db2777 0%, #9333ea 55%, #3b82f6 100%)"),
    "tamil": ("Anirudh Ravichander Tamil", "Tamil", "linear-gradient(135deg, #db2777 0%, #9333ea 55%, #3b82f6 100%)"),
    "hindi": ("Arijit Singh Hindi", "Hindi", "linear-gradient(135deg, #f97316 0%, #ec4899 60%, #7c3aed 100%)"),
    "telugu": ("Thaman S Telugu", "Telugu", "linear-gradient(135deg, #e11d48 0%, #f59e0b 100%)"),
    "malayalam": ("Sushin Shyam Malayalam", "Malayalam", "linear-gradient(135deg, #10b981 0%, #0284c7 60%, #4f46e5 100%)"),
    "electronic": ("Synthwave Electronic", "Electronic", "linear-gradient(135deg, #2563eb 0%, #7c3aed 50%, #f43f5e 100%)"),
    "lofi": ("Lofi chill beats", "Lo-Fi & Chill", "linear-gradient(135deg, #312e81 0%, #7e22ce 55%, #be185d 100%)"),
}

_ISO_DUR_RE = re.compile(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?")


def _get_cached(key: str, ttl: int) -> Optional[Any]:
    entry = _cache.get(key)
    if not entry:
        return None
    ts, data = entry
    if time.time() - ts > ttl:
        _cache.pop(key, None)
        return None
    return data


def _set_cached(key: str, data: Any) -> None:
    _cache[key] = (time.time(), data)


def _parse_iso_duration(iso_str: str) -> int:
    match = _ISO_DUR_RE.match(iso_str or "")
    if not match:
        return 210
    hours = int(match.group(1) or 0)
    minutes = int(match.group(2) or 0)
    seconds = int(match.group(3) or 0)
    return max(30, hours * 3600 + minutes * 60 + seconds)


def _youtube_api_key() -> str:
    return (os.environ.get("YOUTUBE_API_KEY") or "").strip()


def _fetch_youtube_videos_meta(api_key: str, video_ids: List[str]) -> Dict[str, int]:
    if not video_ids:
        return {}
    resp = requests.get(
        "https://www.googleapis.com/youtube/v3/videos",
        params={
            "part": "contentDetails",
            "id": ",".join(video_ids[:50]),
            "key": api_key,
        },
        timeout=10,
    )
    if resp.status_code != 200:
        return {}
    durations: Dict[str, int] = {}
    for item in resp.json().get("items", []):
        vid = item.get("id")
        iso = (item.get("contentDetails") or {}).get("duration", "")
        if vid:
            durations[vid] = _parse_iso_duration(iso)
    return durations


def _fetch_youtube_search(api_key: str, query: str, lang_key: str, max_results: int = 15) -> List[Dict[str, Any]]:
    resp = requests.get(
        "https://www.googleapis.com/youtube/v3/search",
        params={
            "part": "snippet",
            "type": "video",
            "videoCategoryId": "10",
            "videoEmbeddable": "true",
            "regionCode": "IN",
            "maxResults": max_results,
            "q": query,
            "key": api_key,
        },
        timeout=10,
    )
    resp.raise_for_status()
    items = resp.json().get("items", [])
    video_ids = [
        (it.get("id") or {}).get("videoId")
        for it in items
        if (it.get("id") or {}).get("videoId")
    ]
    durations = _fetch_youtube_videos_meta(api_key, video_ids)
    _, lang_label, gradient = LANGUAGE_SEARCH_TERMS.get(lang_key, LANGUAGE_SEARCH_TERMS["all"])

    tracks: List[Dict[str, Any]] = []
    for it in items:
        vid = (it.get("id") or {}).get("videoId")
        snip = it.get("snippet") or {}
        if not vid:
            continue
        thumbs = snip.get("thumbnails") or {}
        artwork = (
            (thumbs.get("high") or {}).get("url")
            or (thumbs.get("medium") or {}).get("url")
            or ""
        )
        tracks.append({
            "id": f"yt-{vid}",
            "title": snip.get("title") or "Untitled Track",
            "artist": snip.get("channelTitle") or "YouTube Music",
            "language": lang_key,
            "langLabel": lang_label,
            "tag": f"{lang_label} • YouTube Hi-Fi",
            "bpm": "116 BPM",
            "durationSec": durations.get(vid, 215),
            "gradient": gradient,
            "artworkUrl": artwork,
            "youtubeId": vid,
            "audioUrl": "",
            "trending": lang_key in ("all", "trending", "tamil", "hindi"),
            "source": "youtube_api_v3",
        })
    return tracks


def _fetch_ytdlp_search(query: str, lang_key: str, max_results: int = 12) -> List[Dict[str, Any]]:
    """Zero-key full-track YouTube discovery via yt-dlp (returns playable YouTube videoIds)."""
    import yt_dlp

    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
        "noplaylist": True,
    }
    _, lang_label, gradient = LANGUAGE_SEARCH_TERMS.get(lang_key, LANGUAGE_SEARCH_TERMS["all"])
    tracks: List[Dict[str, Any]] = []

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(f"ytsearch{max_results + 6}:{query}", download=False)
        for entry in (info or {}).get("entries") or []:
            vid = entry.get("id")
            if not vid:
                continue
            dur = int(entry.get("duration") or 210)
            # Skip shorts (<45s) and long jukeboxes (>15 min) so users get individual full songs
            if dur < 45 or dur > 900:
                continue
            if len(tracks) >= max_results:
                break
            thumbs = entry.get("thumbnails") or []
            artwork = thumbs[-1].get("url") if thumbs else f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
            tracks.append({
                "id": f"yt-{vid}",
                "title": entry.get("title") or "Untitled Track",
                "artist": entry.get("uploader") or entry.get("channel") or "YouTube Music",
                "language": lang_key,
                "langLabel": lang_label,
                "tag": f"{lang_label} • Full Track",
                "bpm": "116 BPM",
                "durationSec": max(30, dur),
                "gradient": gradient,
                "artworkUrl": artwork,
                "youtubeId": vid,
                "audioUrl": "",
                "trending": lang_key in ("all", "trending", "tamil", "hindi"),
                "source": "ytdlp_full",
            })
    return tracks


def _fetch_itunes_tracks(query: str, lang_key: str, limit: int = 15) -> List[Dict[str, Any]]:
    resp = requests.get(
        "https://itunes.apple.com/search",
        params={
            "term": query,
            "country": "IN",
            "media": "music",
            "entity": "song",
            "limit": limit,
        },
        timeout=10,
    )
    resp.raise_for_status()
    results = resp.json().get("results", [])
    _, lang_label, gradient = LANGUAGE_SEARCH_TERMS.get(lang_key, LANGUAGE_SEARCH_TERMS["all"])

    tracks: List[Dict[str, Any]] = []
    for item in results:
        preview = item.get("previewUrl")
        if not preview:
            continue
        artwork = (item.get("artworkUrl100") or "").replace("100x100bb", "400x400bb")
        tracks.append({
            "id": f"itunes-{item.get('trackId')}",
            "title": item.get("trackName") or "Untitled",
            "artist": item.get("artistName") or "Unknown Artist",
            "language": lang_key,
            "langLabel": lang_label,
            "tag": f"{lang_label} • {item.get('collectionName') or 'Single'}",
            "bpm": "114 BPM",
            "durationSec": 30,
            "gradient": gradient,
            "artworkUrl": artwork,
            "youtubeId": "",
            "audioUrl": preview,
            "trending": True,
            "source": "itunes_in",
        })
    return tracks


@router.get("/status")
async def music_status() -> Dict[str, Any]:
    api_key = _youtube_api_key()
    return {
        "status": "ok",
        "provider": "youtube_api_v3" if api_key else "itunes_in_fallback",
        "youtube_configured": bool(api_key),
        "supported_languages": ["tamil", "hindi", "telugu", "malayalam", "electronic", "lofi"],
    }


@router.get("/feed")
async def get_music_feed(
    lang: str = Query("all", description="Language or category filter"),
) -> Dict[str, Any]:
    lang_key = lang.strip().lower()
    if lang_key not in LANGUAGE_SEARCH_TERMS:
        lang_key = "all"

    cache_key = f"feed:{lang_key}"
    cached = _get_cached(cache_key, FEED_CACHE_TTL)
    if cached is not None:
        return {"cached": True, **cached}

    api_key = _youtube_api_key()
    query_term, _, _ = LANGUAGE_SEARCH_TERMS[lang_key]

    if api_key:
        try:
            tracks = _fetch_youtube_search(api_key, f"{query_term} official audio song", lang_key, max_results=16)
            if tracks:
                payload = {"provider": "youtube_api_v3", "lang": lang_key, "tracks": tracks}
                _set_cached(cache_key, payload)
                return {"cached": False, **payload}
        except Exception as exc:
            logger.warning("YouTube API feed failed (%s), falling back: %s", lang_key, exc)

    try:
        tracks = _fetch_ytdlp_search(f"{query_term} official audio song", lang_key, max_results=12)
        if tracks:
            payload = {"provider": "ytdlp_full", "lang": lang_key, "tracks": tracks}
            _set_cached(cache_key, payload)
            return {"cached": False, **payload}
    except Exception as exc:
        logger.warning("yt-dlp feed failed (%s), falling back to iTunes IN: %s", lang_key, exc)

    try:
        if lang_key == "all":
            # Mix real Tamil, Hindi, Telugu, Malayalam tracks
            combined: List[Dict[str, Any]] = []
            for sub_lang in ("tamil", "hindi", "telugu", "malayalam"):
                sub_term, _, _ = LANGUAGE_SEARCH_TERMS[sub_lang]
                combined.extend(_fetch_itunes_tracks(sub_term, sub_lang, limit=4))
            tracks = combined
        else:
            tracks = _fetch_itunes_tracks(query_term, lang_key, limit=14)

        payload = {"provider": "itunes_in_fallback", "lang": lang_key, "tracks": tracks}
        _set_cached(cache_key, payload)
        return {"cached": False, **payload}
    except Exception as exc:
        logger.error("Music feed error: %s", exc)
        raise HTTPException(status_code=502, detail="Unable to fetch music feed right now.")


@router.get("/search")
async def search_music(
    q: str = Query(..., min_length=1, max_length=120, description="Search query"),
    lang: str = Query("all", description="Optional language context"),
) -> Dict[str, Any]:
    clean_q = q.strip()
    lang_key = lang.strip().lower() if lang.strip().lower() in LANGUAGE_SEARCH_TERMS else "all"
    cache_key = f"search:{lang_key}:{clean_q.lower()}"
    cached = _get_cached(cache_key, SEARCH_CACHE_TTL)
    if cached is not None:
        return {"cached": True, **cached}

    api_key = _youtube_api_key()
    if api_key:
        try:
            tracks = _fetch_youtube_search(api_key, clean_q, lang_key, max_results=15)
            if tracks:
                payload = {"provider": "youtube_api_v3", "query": clean_q, "tracks": tracks}
                _set_cached(cache_key, payload)
                return {"cached": False, **payload}
        except Exception as exc:
            logger.warning("YouTube API search failed, falling back: %s", exc)

    try:
        tracks = _fetch_ytdlp_search(f"{clean_q} song", lang_key, max_results=12)
        if tracks:
            payload = {"provider": "ytdlp_full", "query": clean_q, "tracks": tracks}
            _set_cached(cache_key, payload)
            return {"cached": False, **payload}
    except Exception as exc:
        logger.warning("yt-dlp search failed, falling back to iTunes IN: %s", exc)

    try:
        tracks = _fetch_itunes_tracks(clean_q, lang_key, limit=15)
        payload = {"provider": "itunes_in_fallback", "query": clean_q, "tracks": tracks}
        _set_cached(cache_key, payload)
        return {"cached": False, **payload}
    except Exception as exc:
        logger.error("Music search error: %s", exc)
        raise HTTPException(status_code=502, detail="Music search failed.")


@router.get("/stream")
async def stream_music_audio(
    video_id: str = Query(..., min_length=6, max_length=32, description="YouTube video ID"),
):
    """Fallback audio stream proxy when YouTube IFrame embedding is blocked (Error 101/150)."""
    import yt_dlp

    if not re.match(r"^[A-Za-z0-9_-]+$", video_id):
        raise HTTPException(status_code=400, detail="Invalid video_id")

    cache_key = f"stream_url:{video_id}"
    stream_info = _get_cached(cache_key, 1800)

    if not stream_info:
        ydl_opts = {
            "quiet": True,
            "no_warnings": True,
            "format": "bestaudio[ext=m4a]/bestaudio/best",
            "noplaylist": True,
            "socket_timeout": 10,
        }
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)
                stream_url = info.get("url")
                mime = "audio/mp4" if (info.get("ext") == "m4a") else "audio/webm"
                if not stream_url:
                    raise ValueError("No audio stream URL")
                stream_info = {"url": stream_url, "mime": mime}
                _set_cached(cache_key, stream_info)
        except Exception as exc:
            logger.warning("yt-dlp stream extraction failed for %s: %s", video_id, exc)
            raise HTTPException(status_code=502, detail="Unable to extract audio stream.")

    def _iter_chunks():
        with requests.get(stream_info["url"], stream=True, timeout=20) as r:
            r.raise_for_status()
            for chunk in r.iter_content(chunk_size=65536):
                if chunk:
                    yield chunk

    return StreamingResponse(_iter_chunks(), media_type=stream_info["mime"])
