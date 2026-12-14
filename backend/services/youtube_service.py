"""
ClipOwn YouTube Service
- Official YouTube Data API v3 metadata retrieval with TTL caching
- Zero unauthorized extraction or downloading of YouTube media
- Authorized local/uploaded media trimming via FFmpeg
"""

import logging
import math
import os
import re
import subprocess
import tempfile
import time
import uuid
from typing import Any, Dict, Optional, Tuple
import requests

from ffmpeg_utils import ensure_ffmpeg, _safe_remove
from utils.url_validator import extract_youtube_video_id, is_valid_youtube_video_id

logger = logging.getLogger("clipown.youtube")

METADATA_CACHE_TTL = 900  # 15 minutes
_metadata_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_ISO_DURATION_RE = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")

MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MiB cap for local authorized media trimming
ALLOWED_UPLOAD_EXTS = {".mp4", ".webm", ".mov", ".m4v", ".mp3", ".wav", ".m4a", ".ogg", ".aac"}


class YouTubeServiceError(Exception):
    """Structured error raised by YouTube service with HTTP status code."""

    def __init__(self, message: str, status_code: int = 400, code: str = "youtube_error"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


def get_youtube_api_key() -> str:
    return (os.environ.get("YOUTUBE_API_KEY") or "").strip()


def parse_iso_duration_seconds(iso_str: str) -> int:
    match = _ISO_DURATION_RE.match((iso_str or "").strip())
    if not match:
        return 0
    hours = int(match.group(1) or 0)
    minutes = int(match.group(2) or 0)
    seconds = int(match.group(3) or 0)
    return hours * 3600 + minutes * 60 + seconds


def format_duration(total_seconds: int) -> str:
    if total_seconds <= 0:
        return "0:00"
    hours, rem = divmod(total_seconds, 3600)
    minutes, seconds = divmod(rem, 60)
    if hours > 0:
        return f"{hours}:{minutes:02d}:{seconds:02d}"
    return f"{minutes}:{seconds:02d}"


def _get_cached_meta(video_id: str) -> Optional[Dict[str, Any]]:
    entry = _metadata_cache.get(video_id)
    if not entry:
        return None
    ts, data = entry
    if time.time() - ts > METADATA_CACHE_TTL:
        _metadata_cache.pop(video_id, None)
        return None
    return data


def _set_cached_meta(video_id: str, data: Dict[str, Any]) -> None:
    if len(_metadata_cache) >= 500:
        oldest_key = min(_metadata_cache, key=lambda k: _metadata_cache[k][0])
        _metadata_cache.pop(oldest_key, None)
    _metadata_cache[video_id] = (time.time(), data)


def fetch_youtube_video_metadata(video_id_or_url: str) -> Dict[str, Any]:
    """
    Retrieves official video metadata via YouTube Data API v3.
    Never scrapes pages or returns downloadable media streams.
    """
    raw = (video_id_or_url or "").strip()
    if is_valid_youtube_video_id(raw):
        video_id = raw
    else:
        video_id = extract_youtube_video_id(raw) or ""

    if not video_id:
        raise YouTubeServiceError(
            "Invalid YouTube URL or video ID. Supported formats: watch?v=, youtu.be/, shorts/, live/, embed/.",
            status_code=400,
            code="invalid_youtube_url",
        )

    canonical_url = f"https://www.youtube.com/watch?v={video_id}"
    cached = _get_cached_meta(video_id)
    if cached is not None:
        return {"cached": True, **cached}

    api_key = get_youtube_api_key()
    if not api_key:
        # Return compliant fallback metadata so the official IFrame player can still load
        return {
            "cached": False,
            "api_configured": False,
            "video_id": video_id,
            "canonical_url": canonical_url,
            "embed_url": f"https://www.youtube.com/embed/{video_id}",
            "title": f"YouTube Video ({video_id})",
            "channel_name": "YouTube Creator",
            "description": "Official YouTube Data API v3 key is not configured on the server; displaying official embedded preview.",
            "published_at": None,
            "duration_seconds": 0,
            "duration_formatted": None,
            "thumbnail": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
            "embeddable": True,
            "download_allowed": False,
            "compliance_note": "YouTube media cannot be extracted or downloaded. Use the official embedded player to preview.",
        }

    try:
        resp = requests.get(
            "https://www.googleapis.com/youtube/v3/videos",
            params={
                "part": "snippet,contentDetails,status",
                "id": video_id,
                "key": api_key,
            },
            timeout=10,
        )
    except requests.RequestException as exc:
        logger.warning("YouTube Data API network error for %s: %s", video_id, exc)
        raise YouTubeServiceError(
            "Unable to reach YouTube Data API right now. Please try again.",
            status_code=502,
            code="youtube_api_unreachable",
        )

    if resp.status_code in (403, 429):
        err_text = ""
        try:
            err_json = resp.json()
            err_reason = ((err_json.get("error") or {}).get("errors") or [{}])[0].get("reason", "")
            err_text = err_reason
        except Exception:
            pass
        if "quota" in err_text.lower() or resp.status_code == 429:
            raise YouTubeServiceError(
                "YouTube Data API quota limit reached. Please try again later.",
                status_code=429,
                code="youtube_quota_exceeded",
            )
        raise YouTubeServiceError(
            "YouTube Data API access denied. Check server API key configuration.",
            status_code=502,
            code="youtube_api_forbidden",
        )

    if resp.status_code != 200:
        raise YouTubeServiceError(
            "Failed to retrieve YouTube video metadata.",
            status_code=502,
            code="youtube_api_error",
        )

    items = resp.json().get("items") or []
    if not items:
        raise YouTubeServiceError(
            "Video not found or is private/unavailable on YouTube.",
            status_code=404,
            code="video_not_found",
        )

    item = items[0]
    snippet = item.get("snippet") or {}
    content_details = item.get("contentDetails") or {}
    status = item.get("status") or {}

    thumbs = snippet.get("thumbnails") or {}
    thumbnail = (
        (thumbs.get("maxres") or {}).get("url")
        or (thumbs.get("standard") or {}).get("url")
        or (thumbs.get("high") or {}).get("url")
        or (thumbs.get("medium") or {}).get("url")
        or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
    )

    dur_sec = parse_iso_duration_seconds(content_details.get("duration", ""))
    embeddable = bool(status.get("embeddable", True))

    payload = {
        "api_configured": True,
        "video_id": video_id,
        "canonical_url": canonical_url,
        "embed_url": f"https://www.youtube.com/embed/{video_id}",
        "title": snippet.get("title") or f"YouTube Video ({video_id})",
        "channel_name": snippet.get("channelTitle") or "YouTube Channel",
        "description": (snippet.get("description") or "")[:1200],
        "published_at": snippet.get("publishedAt"),
        "duration_seconds": dur_sec,
        "duration_formatted": format_duration(dur_sec) if dur_sec > 0 else None,
        "thumbnail": thumbnail,
        "embeddable": embeddable,
        "privacy_status": status.get("privacyStatus", "public"),
        "download_allowed": False,
        "compliance_note": "YouTube media cannot be extracted or downloaded. Use the official embedded player to preview.",
    }
    _set_cached_meta(video_id, payload)
    return {"cached": False, **payload}


def trim_uploaded_local_media(
    input_path: str,
    start_time: float,
    end_time: float,
    output_format: str = "mp4",
) -> str:
    """
    Trims a user-uploaded authorized local media file using FFmpeg.
    Returns path to temporary trimmed output file.
    """
    ffmpeg_bin = ensure_ffmpeg()
    if not ffmpeg_bin or not os.path.exists(ffmpeg_bin):
        raise FileNotFoundError("FFmpeg binary is not available.")

    start_val = float(start_time)
    end_val = float(end_time)
    if not (math.isfinite(start_val) and math.isfinite(end_val)):
        raise ValueError("Trim start and end times must be finite numbers.")
    if start_val < 0:
        start_val = 0.0
    if end_val <= start_val:
        end_val = start_val + 1.0

    duration = end_val - start_val
    fmt = (output_format or "mp4").strip().lower()
    if fmt not in ("mp4", "mp3"):
        raise ValueError("Unsupported output format. Use 'mp4' or 'mp3'.")

    out_path = os.path.join(tempfile.gettempdir(), f"clipown_local_trim_{uuid.uuid4().hex[:10]}.{fmt}")

    if fmt == "mp3":
        cmd = [
            ffmpeg_bin,
            "-y",
            "-ss", f"{start_val:.3f}",
            "-t", f"{duration:.3f}",
            "-i", input_path,
            "-vn",
            "-acodec", "libmp3lame",
            "-q:a", "2",
            out_path,
        ]
    else:
        cmd = [
            ffmpeg_bin,
            "-y",
            "-ss", f"{start_val:.3f}",
            "-t", f"{duration:.3f}",
            "-i", input_path,
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-crf", "23",
            "-c:a", "aac",
            "-movflags", "+faststart",
            out_path,
        ]

    res = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if res.returncode != 0 or not os.path.exists(out_path) or os.path.getsize(out_path) == 0:
        _safe_remove(out_path)
        logger.error("Local media trim FFmpeg error: %s", (res.stderr or "")[-400:])
        raise RuntimeError("Failed to trim uploaded media file. Ensure the file has a valid video/audio stream.")

    return out_path
