"""
ClipOwn Reusable Platform & Content-Type Detector
Classifies URLs for ClipOwn Reels (Instagram), ClipOwn YouTube, or search phrases.
"""

import urllib.parse
from typing import Any, Dict
from utils.url_validator import (
    MAX_URL_LENGTH,
    extract_youtube_video_id,
    is_instagram_host,
    is_youtube_host,
    looks_like_url,
    parse_safe_http_url,
)


def detect_platform_url(raw_input: str) -> Dict[str, Any]:
    """
    Validates, normalizes, and classifies user input from the ClipOwn Launch bar.
    Returns a structured dict describing platform, content_type, route, and video_id (if YouTube).
    """
    text = (raw_input or "").strip()
    if not text:
        return {
            "valid": False,
            "platform": "empty",
            "content_type": "empty",
            "label": "Enter a URL or search phrase",
            "route": None,
            "normalized_url": None,
            "video_id": None,
            "is_search": False,
            "error": "Please paste a supported link or enter a search phrase.",
        }

    if len(text) > MAX_URL_LENGTH:
        return {
            "valid": False,
            "platform": "invalid",
            "content_type": "oversized",
            "label": "Input too long",
            "route": None,
            "normalized_url": None,
            "video_id": None,
            "is_search": False,
            "error": f"Input exceeds maximum length of {MAX_URL_LENGTH} characters.",
        }

    if not looks_like_url(text):
        return {
            "valid": True,
            "platform": "search",
            "content_type": "search_phrase",
            "label": "Search ClipOwn",
            "route": "/music",
            "normalized_url": None,
            "video_id": None,
            "is_search": True,
            "query": text,
            "error": None,
        }

    parsed = parse_safe_http_url(text)
    if not parsed:
        return {
            "valid": False,
            "platform": "unsupported",
            "content_type": "invalid_url",
            "label": "Invalid URL",
            "route": None,
            "normalized_url": None,
            "video_id": None,
            "is_search": False,
            "error": "Invalid or malformed URL. Please check the link and try again.",
        }

    host = (parsed.hostname or "").lower().rstrip(".")
    normalized = urllib.parse.urlunparse((
        "https",
        host + (f":{parsed.port}" if parsed.port else ""),
        parsed.path or "/",
        "",
        parsed.query,
        "",
    ))

    # 1. Instagram Detection -> /reels
    if is_instagram_host(host):
        path = (parsed.path or "/").lower()
        if path.startswith("/reel/") or path.startswith("/reels/"):
            ctype = "instagram_reel"
            label = "Instagram Reel Detected"
        elif path.startswith("/p/"):
            ctype = "instagram_post"
            label = "Instagram Post / Carousel Detected"
        elif path.startswith("/tv/"):
            ctype = "instagram_igtv"
            label = "Instagram IGTV Detected"
        elif path.startswith("/stories/"):
            ctype = "instagram_story"
            label = "Instagram Story Detected"
        else:
            ctype = "instagram_media"
            label = "Instagram Link Detected"

        return {
            "valid": True,
            "platform": "instagram",
            "content_type": ctype,
            "label": label,
            "route": "/reels",
            "normalized_url": normalized,
            "video_id": None,
            "is_search": False,
            "error": None,
        }

    # 2. YouTube Detection -> /youtube
    if is_youtube_host(host):
        video_id = extract_youtube_video_id(normalized)
        if not video_id:
            return {
                "valid": False,
                "platform": "youtube",
                "content_type": "youtube_unsupported",
                "label": "Unsupported YouTube Link",
                "route": "/youtube",
                "normalized_url": normalized,
                "video_id": None,
                "is_search": False,
                "error": "Please paste a valid YouTube video, Shorts, Live, or youtu.be link.",
            }

        path = (parsed.path or "/").lower()
        if path.startswith("/shorts/"):
            ctype = "youtube_shorts"
            label = "YouTube Shorts Detected"
        elif path.startswith("/live/"):
            ctype = "youtube_live"
            label = "YouTube Live Detected"
        elif path.startswith("/embed/"):
            ctype = "youtube_embed"
            label = "YouTube Embed Detected"
        else:
            ctype = "youtube_video"
            label = "YouTube Video Detected"

        canonical_yt = f"https://www.youtube.com/watch?v={video_id}"
        return {
            "valid": True,
            "platform": "youtube",
            "content_type": ctype,
            "label": label,
            "route": "/youtube",
            "normalized_url": canonical_yt,
            "video_id": video_id,
            "is_search": False,
            "error": None,
        }

    # 3. Unknown / Unsupported Domain
    return {
        "valid": False,
        "platform": "unsupported",
        "content_type": "unknown_domain",
        "label": "Unsupported Link",
        "route": None,
        "normalized_url": normalized,
        "video_id": None,
        "is_search": False,
        "error": f"Links from '{host}' are not supported yet. Try an Instagram Reel/Post or YouTube link.",
    }
