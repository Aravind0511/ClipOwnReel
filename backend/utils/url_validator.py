"""
ClipOwn URL Validator & Normalization Helpers
Validates URL structures, hostnames, schemes, and protects against lookalike domains & SSRF.
"""

import re
import urllib.parse
from typing import Optional

MAX_URL_LENGTH = 2048

INSTAGRAM_HOSTS = frozenset({
    "instagram.com",
    "www.instagram.com",
    "m.instagram.com",
    "instagr.am",
    "www.instagr.am",
})

YOUTUBE_HOSTS = frozenset({
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "www.youtu.be",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
})

_YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_SCHEME_PREFIX_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*://")
_DANGEROUS_SCHEME_RE = re.compile(r"^(javascript|data|vbscript|file):", re.IGNORECASE)


def looks_like_url(raw: str) -> bool:
    """Returns True if the string looks like a URL or domain rather than a plain search phrase."""
    if not raw or not isinstance(raw, str):
        return False
    trimmed = raw.strip()
    if not trimmed or " " in trimmed:
        return False
    if _DANGEROUS_SCHEME_RE.match(trimmed):
        return True
    if _SCHEME_PREFIX_RE.match(trimmed):
        return True
    # Domain-like pattern (e.g. youtube.com/watch?v=... or instagram.com/reel/...)
    return bool(re.match(r"^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([:/?#].*)?$", trimmed))


def parse_safe_http_url(raw: str) -> Optional[urllib.parse.ParseResult]:
    """
    Normalizes and parses a user-supplied HTTP/HTTPS URL.
    Rejects oversized inputs, non-HTTP(S) schemes, embedded credentials, and malformed hosts.
    """
    if not raw or not isinstance(raw, str):
        return None
    candidate = raw.strip()
    if not candidate or len(candidate) > MAX_URL_LENGTH:
        return None
    if any(ch in candidate for ch in ("\r", "\n", "\x00", " ")):
        return None

    if _SCHEME_PREFIX_RE.match(candidate):
        if not candidate.lower().startswith(("http://", "https://")):
            return None
    else:
        candidate = "https://" + candidate

    try:
        parsed = urllib.parse.urlparse(candidate)
    except Exception:
        return None

    if parsed.scheme.lower() not in ("http", "https"):
        return None
    if parsed.username is not None or parsed.password is not None:
        return None
    host = (parsed.hostname or "").lower().rstrip(".")
    if not host or "." not in host:
        return None
    return parsed


def is_instagram_host(host: str) -> bool:
    """Strict hostname check for Instagram domains (no substring matching)."""
    clean = (host or "").lower().rstrip(".")
    return clean in INSTAGRAM_HOSTS


def is_youtube_host(host: str) -> bool:
    """Strict hostname check for YouTube domains (no substring matching)."""
    clean = (host or "").lower().rstrip(".")
    return clean in YOUTUBE_HOSTS


def is_valid_youtube_video_id(video_id: str) -> bool:
    """Validates standard 11-character YouTube video IDs."""
    return bool(video_id and _YOUTUBE_ID_RE.match(video_id))


def extract_youtube_video_id(raw_url: str) -> Optional[str]:
    """
    Extracts and validates a YouTube video ID from supported YouTube URL formats:
    - youtube.com/watch?v=VIDEO_ID
    - youtu.be/VIDEO_ID
    - youtube.com/shorts/VIDEO_ID
    - youtube.com/live/VIDEO_ID
    - youtube.com/embed/VIDEO_ID
    """
    parsed = parse_safe_http_url(raw_url)
    if not parsed:
        return None
    host = (parsed.hostname or "").lower().rstrip(".")
    if not is_youtube_host(host):
        return None

    path_parts = [p for p in parsed.path.split("/") if p]

    if host in ("youtu.be", "www.youtu.be"):
        if path_parts and is_valid_youtube_video_id(path_parts[0]):
            return path_parts[0]
        return None

    if parsed.path in ("/watch", "/watch/"):
        qs = urllib.parse.parse_qs(parsed.query)
        vid = (qs.get("v") or [""])[0].strip()
        return vid if is_valid_youtube_video_id(vid) else None

    if len(path_parts) >= 2 and path_parts[0] in ("shorts", "live", "embed", "v"):
        vid = path_parts[1].strip()
        return vid if is_valid_youtube_video_id(vid) else None

    return None
