"""
ClipOwn - Modern Instagram Video Downloader
Backend Server (FastAPI)
"""

import sys
import os
_BASE_APP_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, _BASE_APP_DIR)
_VENDOR_DIR = os.path.join(_BASE_APP_DIR, "vendor")
if os.path.isdir(_VENDOR_DIR) and _VENDOR_DIR not in sys.path:
    sys.path.insert(0, _VENDOR_DIR)
import glob
import hashlib
import ipaddress
import json
import re
import shutil
import tempfile
import time
import urllib.parse
import uuid
import zipfile
from typing import List, Optional
import requests
from fastapi import FastAPI, Query, HTTPException, Request, Response, BackgroundTasks
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ValidationError
from extractor import (
    extract_instagram_media,
    COOKIE_FILE_PATH,
    convert_to_netscape_content,
    get_media_meta,
    is_valid_instagram_cookie,
    BROWSER_HEADERS,
    decode_dash_manifest,
    parse_dash_manifest_streams,
)
from trimmer import trim_media
from ffmpeg_utils import (
    CHROME_USER_AGENT,
    ensure_ffmpeg,
    mux_video_audio,
    extract_mp3_audio,
    NoAudioStreamError,
)

DEFAULT_STREAM_HEADERS = {
    "User-Agent": CHROME_USER_AGENT,
    "Accept": "*/*",
}
_EMPTY_PARAM_VALUES = {"none", "null", "undefined"}


def is_safe_remote_url(url: str) -> bool:
    """
    Validates that a URL is a safe remote HTTP or HTTPS endpoint.
    Blocks local file paths, loopback addresses, link-local metadata,
    and private RFC 1918 IPv4/IPv6 networks to prevent SSRF and Path Traversal.
    """
    if not url or not isinstance(url, str):
        return False
    clean = url.strip()
    if len(clean) > 2048 or len(clean) < 10:
        return False
    try:
        parsed = urllib.parse.urlparse(clean)
        if parsed.scheme.lower() not in ("http", "https"):
            return False
        hostname = parsed.hostname
        if not hostname:
            return False
        hostname = hostname.lower()
        if hostname in ("localhost", "127.0.0.1", "0.0.0.0", "::1", "169.254.169.254"):
            return False
        try:
            ip = ipaddress.ip_address(hostname)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_unspecified:
                return False
        except ValueError:
            pass
        return True
    except Exception:
        return False


def _is_instagram_hostname(url: str) -> bool:
    """Checks that the parsed hostname belongs to Instagram (instagram.com or instagr.am)."""
    if not url or not isinstance(url, str):
        return False
    candidate = url.strip()
    if not candidate.lower().startswith(("http://", "https://")):
        candidate = "https://" + candidate
    try:
        host = (urllib.parse.urlparse(candidate).hostname or "").lower()
        return (
            host == "instagram.com"
            or host.endswith(".instagram.com")
            or host == "instagr.am"
            or host.endswith(".instagr.am")
        )
    except Exception:
        return False


def safe_remove_file(path: str):
    """
    Safely deletes a temporary file with retry to avoid Windows PermissionError races.
    """
    if not path or not os.path.exists(path):
        return
    for _ in range(5):
        try:
            os.remove(path)
            return
        except OSError:
            time.sleep(0.2)


def _sanitize_filename(filename: str, default_ext: str, valid_exts: tuple = None) -> str:
    """Sanitizes an output filename and ensures it carries the expected extension."""
    safe = re.sub(r"[^a-zA-Z0-9_\-\.]", "_", (filename or "").strip() or f"clipown{default_ext}")
    exts = valid_exts or (default_ext,)
    if not safe.lower().endswith(exts):
        safe += default_ext
    return safe


def _attachment_headers(safe_filename: str) -> dict:
    """Builds attachment download response headers (CORS headers are managed by CORSMiddleware)."""
    return {
        "Content-Disposition": f'attachment; filename="{safe_filename}"',
    }


def _parse_cors_origins() -> list:
    """Parses CORS_ORIGINS env var (comma-separated origins) or defaults to ['*']."""
    raw = (os.environ.get("CORS_ORIGINS") or "").strip()
    if not raw or raw == "*":
        return ["*"]
    origins = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    return origins or ["*"]


PREVIEW_CACHE_MAX = max(1, int(os.environ.get("CLIPOWN_PREVIEW_CACHE_MAX") or 5))


def _resolve_clip_metadata(
    shortcode: Optional[str],
    clean_url: str,
    audio_url: Optional[str],
    audio_start: Optional[float] = 0.0,
    duration: Optional[float] = None,
    include_download_audio_fallback: bool = True,
) -> tuple:
    """Auto-resolves clip audio stream, start offset, and duration from the server registry."""
    meta = get_media_meta(shortcode) or get_media_meta(clean_url) or {}

    if (audio_start is None or float(audio_start) == 0.0) and meta.get("audio_start_offset"):
        try:
            audio_start = float(meta["audio_start_offset"])
        except (ValueError, TypeError):
            pass

    if (duration is None or float(duration) <= 0.0) and meta.get("duration_seconds"):
        try:
            duration = float(meta["duration_seconds"])
        except (ValueError, TypeError):
            pass

    if (not audio_url or audio_url.lower() in _EMPTY_PARAM_VALUES) and meta.get("separate_audio_url"):
        audio_url = meta["separate_audio_url"]
    if include_download_audio_fallback and (not audio_url or audio_url.lower() in _EMPTY_PARAM_VALUES) and meta.get("download_url_audio"):
        audio_url = meta["download_url_audio"]

    return meta, audio_url, audio_start, duration


def _persist_cookie_file(cookie_str: str):
    """Writes validated Netscape cookies to disk."""
    netscape_data = convert_to_netscape_content(cookie_str)
    with open(COOKIE_FILE_PATH, "w", encoding="utf-8") as f:
        f.write(netscape_data)


def _clear_cookie_file() -> bool:
    """Removes cookies.txt if present; returns True if a file was removed."""
    if os.path.exists(COOKIE_FILE_PATH):
        try:
            os.remove(COOKIE_FILE_PATH)
            return True
        except OSError:
            pass
    return False


def _prune_preview_cache(temp_dir: str, max_files: int = 20):
    """Keeps cached preview MP4s bounded to prevent ephemeral disk growth."""
    try:
        files = glob.glob(os.path.join(temp_dir, "clipown_prev_*.mp4"))
        if len(files) > max_files:
            files.sort(key=os.path.getmtime)
            for old_file in files[:-max_files]:
                try:
                    os.remove(old_file)
                except OSError:
                    pass
    except Exception:
        pass


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
TEMPLATES_DIR = os.path.join(BASE_DIR, "templates")
STATIC_DIR = os.path.join(BASE_DIR, "static")

# Ensure FFmpeg is available and in PATH
ensure_ffmpeg()

app = FastAPI(
    title="ClipOwn API",
    description="Modern Instagram Video & Reel Downloader API",
    version="1.2.4"
)

# Enable CORS from CORS_ORIGINS environment variable (supports Catalyst Slate & custom domains)
cors_origins = _parse_cors_origins()
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=(cors_origins != ["*"]),
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Length", "Content-Disposition"],
)

# Mount static files only when co-hosted locally (skipped in standalone backend/API deployments)
if os.path.isdir(STATIC_DIR):
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# In-memory or env-based cookie store (supports INSTAGRAM_COOKIE and INSTAGRAM_SESSIONID)
raw_env_cookie = (os.environ.get("INSTAGRAM_COOKIE", "") or os.environ.get("INSTAGRAM_SESSIONID", "")).strip()
if raw_env_cookie and is_valid_instagram_cookie(raw_env_cookie):
    ACTIVE_COOKIE = raw_env_cookie
    try:
        _persist_cookie_file(ACTIVE_COOKIE)
        print("Loaded authenticated Instagram cookie from environment variable.")
    except Exception as e:
        print(f"Failed to initialize Instagram cookie from environment: {e}")
else:
    ACTIVE_COOKIE = ""
    if os.path.exists(COOKIE_FILE_PATH):
        try:
            with open(COOKIE_FILE_PATH, "r", encoding="utf-8") as f:
                c_content = f.read()
            if not is_valid_instagram_cookie(c_content):
                if _clear_cookie_file():
                    print("Cleaned up invalid cookie file lacking sessionid.")
        except Exception:
            pass

class CookiePayload(BaseModel):
    cookie: str


async def _parse_json_body(request: Request, model_cls):
    """
    Parses a JSON request body regardless of Content-Type (supports both
    application/json and text/plain;charset=UTF-8 for zero-preflight CORS fetches).
    """
    raw_bytes = await request.body()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty request body.")
    try:
        data = json.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise HTTPException(status_code=400, detail="Invalid JSON request body.")

    try:
        if hasattr(model_cls, "model_validate"):
            return model_cls.model_validate(data)
        return model_cls(**data)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=exc.errors())
    except Exception as exc:
        raise HTTPException(status_code=422, detail=str(exc))

@app.get("/")
async def read_root():
    """Serve bundled SPA if co-hosted locally, otherwise return standalone API service status."""
    index_file = os.path.join(BASE_DIR, "index.html")
    if not os.path.exists(index_file):
        index_file = os.path.join(TEMPLATES_DIR, "index.html")
    if os.path.exists(index_file):
        with open(index_file, "r", encoding="utf-8") as f:
            content = f.read()
        return HTMLResponse(
            content=content,
            headers={
                "Cache-Control": "no-cache, no-store, must-revalidate",
                "Pragma": "no-cache",
                "Expires": "0"
            }
        )
    return {
        "status": "ok",
        "service": "ClipOwn API",
        "version": "1.2.4",
        "health": "/api/health",
    }

@app.get("/api/fetch-info")
async def fetch_info(
    request: Request,
    url: str = Query(..., description="Instagram Reel, Video, or Post URL"),
    ig_cookie: Optional[str] = Query(None, description="Optional Instagram cookie string (zero-preflight alternative to X-IG-Cookie)")
):
    """
    Fetch media information and available download streams for the given Instagram URL.
    Supports client-provided cookies via ig_cookie query parameter or X-IG-Cookie request header.
    """
    global ACTIVE_COOKIE
    clean_url = url.strip()
    
    if len(clean_url) > 2048:
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "message": "URL exceeds maximum allowed length (2048 characters)."
            }
        )

    # Check client cookie via ig_cookie query param or X-IG-Cookie header, or fallback to server ACTIVE_COOKIE
    client_cookie = (ig_cookie.strip() if isinstance(ig_cookie, str) and ig_cookie.strip() else None) or request.headers.get("X-IG-Cookie")
    req_cookie = client_cookie or ACTIVE_COOKIE
    if req_cookie and isinstance(req_cookie, str) and is_valid_instagram_cookie(req_cookie):
        cookie_clean = req_cookie.strip()
        if not ACTIVE_COOKIE or ACTIVE_COOKIE != cookie_clean:
            ACTIVE_COOKIE = cookie_clean
            try:
                _persist_cookie_file(ACTIVE_COOKIE)
            except Exception:
                pass
    else:
        req_cookie = ACTIVE_COOKIE if (ACTIVE_COOKIE and is_valid_instagram_cookie(ACTIVE_COOKIE)) else None

    # Basic Instagram URL validation
    ig_pattern = r"(?:https?:\/\/)?(?:www\.)?(?:instagram\.com)\/(?:share\/)?(?:p|reels?|tv|stories)\/([A-Za-z0-9_-]+)"
    if not _is_instagram_hostname(clean_url) and not re.search(ig_pattern, clean_url, re.IGNORECASE):
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "message": "Invalid Instagram URL. Please enter a valid Instagram Reel, Video, or Post link."
            }
        )

    # Call extractor
    result = extract_instagram_media(clean_url, cookie_string=req_cookie or ACTIVE_COOKIE)

    # If the session was rejected or expired by Instagram, immediately clean up active credentials
    if result.get("session_expired"):
        ACTIVE_COOKIE = ""
        _clear_cookie_file()
        return JSONResponse(status_code=401, content=result)

    return JSONResponse(content=result)

@app.api_route("/api/download", methods=["GET", "HEAD"])
async def download_media(
    background_tasks: BackgroundTasks,
    url: str = Query(..., description="Direct media URL to download"),
    filename: str = Query("clipown_video.mp4", description="Output filename"),
    audio_url: str = Query(None, description="Optional separate audio stream URL to mux"),
    media_type: str = Query("video", description="Download format type: video or audio"),
    audio_start: float = Query(0.0, description="Optional audio start offset in seconds"),
    duration: float = Query(None, description="Optional clip duration in seconds"),
    shortcode: str = Query(None, description="Optional Instagram shortcode or identifier to auto-resolve clip metadata")
):
    """
    Stream or transcode video/audio file directly to client with forced attachment header.
    Automatically muxes DASH video + audio streams, and converts audio streams to authentic MP3.
    Enforces exact clip offset and duration boundaries.
    """
    clean_url = url.strip()
    if not clean_url or not is_safe_remote_url(clean_url):
        raise HTTPException(status_code=400, detail="Invalid media download URL.")

    # Auto-resolve clip duration, offset, and separate audio stream from server registry
    meta, audio_url, audio_start, duration = _resolve_clip_metadata(
        shortcode, clean_url, audio_url, audio_start, duration, include_download_audio_fallback=True
    )

    # 1. Audio Download Request (extract authentic MP3)
    if media_type.lower() == "audio" or filename.lower().endswith(".mp3"):
        target_audio = clean_url
        if (not target_audio or target_audio.lower() in (_EMPTY_PARAM_VALUES | {"#"})) and meta.get('download_url_audio'):
            target_audio = meta['download_url_audio']
        if not target_audio or not is_safe_remote_url(target_audio):
            raise HTTPException(
                status_code=400,
                detail="Instagram restricted the audio stream for this Reel on guest cloud requests. Please add your Instagram session cookie in Settings to download audio."
            )
        safe_filename = _sanitize_filename(filename, ".mp3")
        try:
            mp3_path = extract_mp3_audio(target_audio, start_time=audio_start, duration=duration)
            background_tasks.add_task(safe_remove_file, mp3_path)
            return FileResponse(
                mp3_path,
                media_type="audio/mpeg",
                filename=safe_filename,
                headers=_attachment_headers(safe_filename),
            )
        except NoAudioStreamError:
            raise HTTPException(
                status_code=400,
                detail="No audio stream detected in this Instagram Reel. On cloud servers, Instagram restricts audio streams for unauthenticated requests. Please add an Instagram session cookie in Settings to download MP3 audio."
            )
        except Exception as e:
            err_msg = str(e)
            if "does not contain any stream" in err_msg.lower() or "no audio stream" in err_msg.lower():
                raise HTTPException(
                    status_code=400,
                    detail="No audio stream detected in this Reel. Please add your Instagram session cookie in Settings to unlock audio extraction."
                )
            raise HTTPException(status_code=500, detail=f"Failed to generate MP3 audio: {err_msg}")

    # 2. Video Download with separate audio stream (mux DASH video + audio)
    valid_audio = audio_url.strip() if (isinstance(audio_url, str) and audio_url.strip()) else None
    if valid_audio and (valid_audio.lower() in (_EMPTY_PARAM_VALUES | {clean_url.lower()}) or not is_safe_remote_url(valid_audio)):
        valid_audio = None
    if valid_audio:
        safe_filename = _sanitize_filename(filename, ".mp4")
        try:
            muxed_path = mux_video_audio(clean_url, valid_audio, audio_start=audio_start, duration=duration)
            background_tasks.add_task(safe_remove_file, muxed_path)
            return FileResponse(
                muxed_path,
                media_type="video/mp4",
                filename=safe_filename,
                headers=_attachment_headers(safe_filename),
            )
        except Exception as e:
            print(f"Video and audio muxing error: {e}")
            if "dash" in clean_url.lower() or "vp09" in clean_url.lower() or "m367" in clean_url.lower():
                raise HTTPException(status_code=500, detail=f"Failed to mux video and audio tracks: {str(e)}")

    # 3. Progressive Video or Direct Streaming
    req = None
    try:
        req = requests.get(clean_url, stream=True, timeout=30, headers=DEFAULT_STREAM_HEADERS)

        if req.status_code != 200:
            req.close()
            raise HTTPException(status_code=req.status_code, detail="Media stream provider returned an error.")

        is_image = media_type.lower() == "image" or filename.lower().endswith(('.jpg', '.jpeg', '.png', '.webp'))
        content_type = req.headers.get("Content-Type")
        if not content_type or "octet-stream" in content_type:
            content_type = "image/jpeg" if is_image else "video/mp4"

        if is_image:
            safe_filename = _sanitize_filename(filename, ".jpg", (".jpg", ".jpeg", ".png", ".webp"))
        else:
            safe_filename = _sanitize_filename(filename, ".mp4", (".mp4", ".mp3", ".m4a"))

        def iterfile():
            try:
                for chunk in req.iter_content(chunk_size=1024 * 64):
                    if chunk:
                        yield chunk
            finally:
                req.close()

        resp_headers = _attachment_headers(safe_filename)
        if "Content-Length" in req.headers:
            resp_headers["Content-Length"] = req.headers["Content-Length"]

        return StreamingResponse(
            iterfile(),
            media_type=content_type,
            headers=resp_headers
        )
    except HTTPException:
        raise
    except Exception as e:
        if req is not None:
            req.close()
        raise HTTPException(status_code=500, detail=f"Failed to stream media: {str(e)}")

@app.get("/api/stream")
async def stream_media_for_preview(
    request: Request,
    url: str = Query(..., description="Direct media URL to stream"),
    audio_url: str = Query(None, description="Optional audio stream URL to mux for synchronized preview sound"),
    audio_start: float = Query(0.0, description="Optional audio start offset in seconds"),
    duration: float = Query(None, description="Optional clip duration in seconds"),
    shortcode: str = Query(None, description="Optional Instagram shortcode or identifier to auto-resolve clip metadata")
):
    """
    Proxy video streams with Range request support for smooth browser video preview & scrubbing.
    If audio_url is provided, automatically muxes video + audio into a synchronized preview MP4
    so the browser HTML5 player and trimmer audition with authentic sound.
    """
    clean_url = url.strip()
    if not clean_url or not is_safe_remote_url(clean_url):
        raise HTTPException(status_code=400, detail="Invalid media URL.")

    # Auto-resolve clip duration, offset, and separate audio stream from server registry
    _, audio_url, audio_start, duration = _resolve_clip_metadata(
        shortcode, clean_url, audio_url, audio_start, duration, include_download_audio_fallback=True
    )

    # Check if audio stream should be muxed for synchronized preview sound
    valid_audio = audio_url.strip() if (isinstance(audio_url, str) and audio_url.strip()) else None
    clean_audio = (
        valid_audio
        if (valid_audio and valid_audio.lower() not in (_EMPTY_PARAM_VALUES | {clean_url.lower()}) and is_safe_remote_url(valid_audio))
        else None
    )

    if clean_audio:
        cache_key = hashlib.md5((clean_url + clean_audio + str(audio_start) + str(duration)).encode()).hexdigest()[:16]
        temp_dir = tempfile.gettempdir()
        cached_preview = os.path.join(temp_dir, f"clipown_prev_{cache_key}.mp4")

        if os.path.exists(cached_preview) and os.path.getsize(cached_preview) > 1000:
            return FileResponse(cached_preview, media_type="video/mp4")

        try:
            muxed_file = mux_video_audio(clean_url, clean_audio, audio_start=audio_start, duration=duration)
            if os.path.exists(muxed_file) and os.path.getsize(muxed_file) > 1000:
                try:
                    shutil.move(muxed_file, cached_preview)
                    _prune_preview_cache(temp_dir, max_files=PREVIEW_CACHE_MAX)
                except Exception:
                    cached_preview = muxed_file
                return FileResponse(cached_preview, media_type="video/mp4")
        except Exception as e:
            print(f"Preview mux failed, falling back to direct stream: {e}")

    headers = dict(DEFAULT_STREAM_HEADERS)
    range_header = request.headers.get("Range")
    if range_header:
        headers["Range"] = range_header

    req = None
    try:
        req = requests.get(clean_url, stream=True, timeout=25, headers=headers)

        response_headers = {
            "Content-Type": req.headers.get("Content-Type", "video/mp4"),
            "Accept-Ranges": "bytes",
        }
        for h in ("Content-Range", "Content-Length"):
            if h in req.headers:
                response_headers[h] = req.headers[h]

        def iter_stream():
            try:
                for chunk in req.iter_content(chunk_size=1024 * 64):
                    if chunk:
                        yield chunk
            finally:
                req.close()

        return StreamingResponse(
            iter_stream(),
            status_code=req.status_code,
            headers=response_headers,
            media_type=response_headers["Content-Type"]
        )
    except Exception as e:
        if req is not None:
            req.close()
        raise HTTPException(status_code=500, detail=f"Streaming error: {str(e)}")

@app.get("/api/trim-download")
async def trim_download_media(
    background_tasks: BackgroundTasks,
    url: str = Query(..., description="Media source URL to trim"),
    start: float = Query(0.0, description="Start timestamp in seconds"),
    end: float = Query(..., description="End timestamp in seconds"),
    media_type: str = Query("video", description="Trim output format: video or audio"),
    filename: str = Query("clipown_trimmed.mp4", description="Output filename"),
    audio_url: str = Query(None, description="Optional separate audio stream URL for DASH streams"),
    audio_start_offset: float = Query(0.0, description="Optional audio start offset in seconds for music tracks"),
    shortcode: str = Query(None, description="Optional Instagram shortcode or identifier to auto-resolve clip metadata")
):
    """
    Trims video or audio using FFmpeg and streams the cut file directly to the client.
    Guarantees synchronized audio + video for videos, or clean MP3 for audio.
    Cleans up temporary file upon completion.
    """
    clean_url = url.strip()
    if not clean_url or not is_safe_remote_url(clean_url):
        raise HTTPException(status_code=400, detail="Invalid media URL.")

    if start < 0 or end <= start or (end - start) > 600:
        raise HTTPException(status_code=400, detail="Invalid start/end trim timestamps. End must be greater than start, and maximum trim duration is 600 seconds.")

    # Auto-resolve clip offset and separate audio stream from server registry
    _, audio_url, audio_start_offset, _ = _resolve_clip_metadata(
        shortcode, clean_url, audio_url, audio_start_offset, duration=None, include_download_audio_fallback=False
    )

    valid_audio = audio_url.strip() if (isinstance(audio_url, str) and audio_url.strip()) else None
    if valid_audio and not is_safe_remote_url(valid_audio):
        valid_audio = None

    try:
        trimmed_file = trim_media(
            source_url=clean_url,
            start_time=start,
            end_time=end,
            media_type=media_type,
            audio_url=valid_audio,
            audio_start_offset=audio_start_offset
        )

        # File cleanup task after streaming
        background_tasks.add_task(safe_remove_file, trimmed_file)

        # Content type & extension
        is_video = (media_type.lower() == "video")
        ext = ".mp4" if is_video else ".mp3"
        content_type = "video/mp4" if is_video else "audio/mpeg"
        safe_filename = _sanitize_filename(filename, ext)

        return FileResponse(
            trimmed_file,
            media_type=content_type,
            filename=safe_filename,
            headers=_attachment_headers(safe_filename),
        )
    except Exception as e:
        err_msg = str(e)
        if "does not contain any stream" in err_msg.lower() or "no audio stream" in err_msg.lower():
            raise HTTPException(
                status_code=400,
                detail="Unable to trim audio: No audio stream detected in this Instagram Reel. On cloud servers, Instagram restricts audio for unauthenticated requests. Please add an Instagram session cookie in Settings to trim audio."
            )
        raise HTTPException(status_code=500, detail=f"Trim processing failed: {err_msg}")

@app.get("/api/settings/cookie")
async def get_cookie_status():
    """
    Returns whether an authenticated Instagram session cookie is active.
    Masks credentials to preserve privacy and security.
    """
    has_cookie = False
    if ACTIVE_COOKIE and is_valid_instagram_cookie(ACTIVE_COOKIE):
        has_cookie = True
    elif os.path.exists(COOKIE_FILE_PATH) and os.path.getsize(COOKIE_FILE_PATH) > 10:
        try:
            with open(COOKIE_FILE_PATH, "r", encoding="utf-8") as f:
                has_cookie = is_valid_instagram_cookie(f.read())
        except Exception:
            pass
    return {
        "has_cookie": has_cookie,
        "masked": "••••••••••••••••••••" if has_cookie else ""
    }

@app.post("/api/settings/cookie")
async def save_cookie(request: Request):
    """
    Save or clear the Instagram session cookie.
    Accepts JSON bodies with Content-Type: application/json or text/plain.
    Converts raw cookies or sessionid into Netscape format for yt-dlp.
    """
    global ACTIVE_COOKIE
    payload = await _parse_json_body(request, CookiePayload)
    cookie_str = payload.cookie.strip()
    
    if not cookie_str:
        ACTIVE_COOKIE = ""
        _clear_cookie_file()
        return {"success": True, "message": "Cookie cleared successfully!"}

    if not is_valid_instagram_cookie(cookie_str):
        return {
            "success": False,
            "message": "Invalid Instagram cookie format. Please ensure your cookie string includes your 'sessionid'."
        }

    ACTIVE_COOKIE = cookie_str
    try:
        _persist_cookie_file(ACTIVE_COOKIE)
        return {"success": True, "message": "Cookie saved successfully! Requests are now authenticated with Instagram."}
    except Exception as e:
        return {"success": False, "message": str(e)}

class ZipDownloadItem(BaseModel):
    url: str
    filename: str
    media_type: str = "video"
    audio_url: Optional[str] = None
    audio_start: Optional[float] = 0.0
    duration: Optional[float] = None
    shortcode: Optional[str] = None

class ZipDownloadPayload(BaseModel):
    shortcode: Optional[str] = "Carousel"
    zip_filename: Optional[str] = "ClipOwn_Carousel.zip"
    items: List[ZipDownloadItem]

@app.post("/api/download-zip")
async def download_carousel_zip(
    request: Request,
    background_tasks: BackgroundTasks
):
    """
    Downloads multiple carousel media items, muxes DASH video+audio where required,
    and packages them in order into a ZIP archive for client download.
    Accepts JSON bodies with Content-Type: application/json or text/plain.
    """
    payload = await _parse_json_body(request, ZipDownloadPayload)
    if not payload.items:
        raise HTTPException(status_code=400, detail="No items provided to package into zip.")

    if len(payload.items) > 50:
        raise HTTPException(status_code=400, detail="Too many items requested (maximum 50 items allowed per ZIP archive).")

    temp_dir = tempfile.gettempdir()
    zip_path = os.path.join(temp_dir, f"clipown_carousel_{uuid.uuid4().hex[:8]}.zip")

    added_files = 0
    try:
        with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as zip_f:
            for idx, item in enumerate(payload.items):
                if not item.url or not is_safe_remote_url(item.url):
                    continue

                safe_fn = re.sub(r'[^a-zA-Z0-9_\-\.]', '_', item.filename.strip())
                is_audio = item.media_type.lower() == "audio" or safe_fn.lower().endswith(('.mp3', '.m4a', '.aac'))
                is_image = item.media_type.lower() == "image" or safe_fn.lower().endswith(('.jpg', '.jpeg', '.png', '.webp'))

                # Ensure correct extension
                if is_audio:
                    if not safe_fn.lower().endswith(('.mp3', '.m4a')):
                        safe_fn += ".mp3"
                elif is_image:
                    if not safe_fn.lower().endswith(('.jpg', '.jpeg', '.png', '.webp')):
                        safe_fn += f"_{idx+1:02d}.jpg"
                elif not safe_fn.lower().endswith(('.mp4', '.m4a')):
                    safe_fn += f"_{idx+1:02d}.mp4"

                # 1. Standalone Audio track
                if is_audio:
                    try:
                        mp3_path = extract_mp3_audio(item.url, start_time=item.audio_start or 0.0, duration=item.duration)
                        if os.path.exists(mp3_path) and os.path.getsize(mp3_path) > 500:
                            zip_f.write(mp3_path, arcname=safe_fn)
                            added_files += 1
                            safe_remove_file(mp3_path)
                            continue
                    except Exception as e:
                        print(f"Zip audio extraction failed for {safe_fn}: {e}, falling back to stream")

                # 2. Video with separate audio track
                item_audio = item.audio_url.strip() if (item.audio_url and isinstance(item.audio_url, str)) else None
                if not item_audio or item_audio.lower() in _EMPTY_PARAM_VALUES:
                    item_meta = get_media_meta(item.shortcode) or get_media_meta(item.url) or {}
                    item_audio = item_meta.get("separate_audio_url") or item_meta.get("download_url_audio")
                if item_audio and not is_safe_remote_url(item_audio):
                    item_audio = None

                if not is_audio and not is_image and item_audio and item_audio.lower() not in (_EMPTY_PARAM_VALUES | {item.url.lower()}):
                    try:
                        muxed = mux_video_audio(item.url, item_audio, audio_start=item.audio_start or 0.0, duration=item.duration)
                        if os.path.exists(muxed) and os.path.getsize(muxed) > 1000:
                            zip_f.write(muxed, arcname=safe_fn)
                            added_files += 1
                            safe_remove_file(muxed)
                            continue
                    except Exception as e:
                        print(f"Zip mux failed for {safe_fn}: {e}, falling back to stream")

                # 3. Direct fetch stream (image, audio, or progressive video)
                try:
                    with requests.get(item.url, headers=DEFAULT_STREAM_HEADERS, timeout=25) as r:
                        if r.status_code == 200 and len(r.content) > 100:
                            zip_f.writestr(safe_fn, r.content)
                            added_files += 1
                except Exception as e:
                    print(f"Failed to fetch item {safe_fn} for zip: {e}")
    except Exception as err:
        safe_remove_file(zip_path)
        raise HTTPException(status_code=500, detail=f"Failed to assemble ZIP archive: {str(err)}")

    if added_files == 0:
        safe_remove_file(zip_path)
        raise HTTPException(status_code=400, detail="No accessible media items could be retrieved to build the ZIP.")

    background_tasks.add_task(safe_remove_file, zip_path)
    safe_zip_filename = _sanitize_filename(payload.zip_filename or "ClipOwn_Carousel.zip", ".zip")

    return FileResponse(
        zip_path,
        media_type="application/zip",
        filename=safe_zip_filename,
        headers=_attachment_headers(safe_zip_filename),
    )

@app.get("/api/health")
async def health_check():
    """Health check endpoint."""
    return {"status": "ok", "service": "ClipOwn Downloader", "version": "1.2.4"}

@app.get("/api/proxy-image")
async def proxy_image(url: str = Query(..., description="Image URL to proxy")):
    """
    Proxies creator avatars and thumbnails to bypass cross-origin hotlinking restrictions,
    adblockers, and referrer blocking. Automatically serves an elegant SVG fallback if unavailable.
    """
    clean_url = url.strip()
    if not clean_url or not is_safe_remote_url(clean_url):
        raise HTTPException(status_code=400, detail="Invalid image URL.")

    headers = {
        "User-Agent": CHROME_USER_AGENT,
        "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
    }
    try:
        with requests.get(clean_url, headers=headers, timeout=8) as req:
            if req.status_code == 200 and req.content and len(req.content) > 100:
                content_type = req.headers.get("Content-Type", "image/jpeg")
                return Response(
                    content=req.content,
                    media_type=content_type,
                    headers={
                        "Cache-Control": "public, max-age=86400",
                    }
                )
    except Exception:
        pass

    # Graceful SVG avatar fallback (Instagram gradient with user silhouette)
    svg_fallback = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">'
        '<defs>'
        '<linearGradient id="ig" x1="0%" y1="100%" x2="100%" y2="0%">'
        '<stop offset="0%" stop-color="#f09433"/>'
        '<stop offset="25%" stop-color="#e6683c"/>'
        '<stop offset="50%" stop-color="#dc2743"/>'
        '<stop offset="75%" stop-color="#cc2366"/>'
        '<stop offset="100%" stop-color="#bc1888"/>'
        '</linearGradient>'
        '</defs>'
        '<circle cx="64" cy="64" r="64" fill="url(#ig)"/>'
        '<path d="M64 60a18 18 0 1 0 0-36 18 18 0 0 0 0 36zm0 10c-20 0-40 10-40 22v8h80v-8c0-12-20-22-40-22z" fill="#ffffff" opacity="0.95"/>'
        '</svg>'
    )
    return Response(
        content=svg_fallback,
        media_type="image/svg+xml",
        headers={
            "Cache-Control": "public, max-age=86400",
        }
    )

@app.get("/api/system-diag")
async def system_diag(url: str = Query("https://www.instagram.com/reel/DbUlcPTTb-l/")):
    """Diagnostic endpoint to inspect FFmpeg, direct API data, curl-cffi, and yt-dlp formats for any Reel."""
    if not url or not is_safe_remote_url(url) or not _is_instagram_hostname(url):
        url = "https://www.instagram.com/reel/DbUlcPTTb-l/"
    import subprocess
    import yt_dlp
    import imageio_ffmpeg
    exe = ensure_ffmpeg()
    try:
        raw_exe = imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        raw_exe = ""

    try:
        ver_res = subprocess.run([exe, "-version"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=5)
        ffmpeg_ver = ver_res.stdout.splitlines()[0] if ver_res.returncode == 0 else f"Error: {ver_res.stderr}"
    except Exception as e:
        ffmpeg_ver = f"Exception: {str(e)}"

    # Auto-clean poisoned/invalid cookie files if found
    cookie_purged = False
    if os.path.exists(COOKIE_FILE_PATH):
        try:
            with open(COOKIE_FILE_PATH, "r", encoding="utf-8") as f:
                content = f.read()
            if not is_valid_instagram_cookie(content):
                cookie_purged = _clear_cookie_file()
        except Exception:
            pass

    # Inspect curl_cffi capabilities
    curl_diag = {}
    try:
        from curl_cffi import requests as c_req
        curl_diag['available'] = True
        try:
            r_c = c_req.get(url, impersonate="chrome", timeout=12)
            curl_diag['status_code'] = r_c.status_code
            curl_diag['length'] = len(r_c.text)
            curl_diag['has_manifest'] = 'video_dash_manifest' in r_c.text
            matches = re.findall(r'"video_dash_manifest":\s*"((?:\\.|[^"\\])*)"', r_c.text)
            curl_diag['manifests_found'] = len(matches)
            if matches:
                raw_xml = decode_dash_manifest(matches[0])
                curl_diag['xml_len'] = len(raw_xml)
                curl_diag['has_audio_in_xml'] = 'audio' in raw_xml.lower() or 'mp4a' in raw_xml.lower()
                a_s, v_s = parse_dash_manifest_streams(raw_xml)
                curl_diag['audio_streams_found'] = len(a_s)
                curl_diag['video_streams_found'] = len(v_s)
                if a_s:
                    curl_diag['first_audio_url'] = a_s[0]['url'][:75]
                rep_ids = re.findall(r'id=["\']([^"\']+)["\']', raw_xml)
                curl_diag['rep_ids'] = rep_ids[:15]
            music_urls = re.findall(r'"(?:progressive_download_url|fast_start_progressive_download_url)":\s*"([^"]+)"', r_c.text)
            curl_diag['music_urls_found'] = len(music_urls)
            m78_matches = re.findall(r'https://[^\s"\']+/m78/[^\s"\']+', r_c.text)
            curl_diag['m78_matches'] = len(m78_matches)
        except Exception as c_err:
            curl_diag['request_error'] = str(c_err)
    except ImportError:
        curl_diag['available'] = False

    formats_summary = []
    raw_manifest = ''
    has_audio_in_manifest = False
    manifest_len = 0
    try:
        ydl_opts = {'quiet': True, 'skip_download': True, 'no_warnings': True}
        try:
            from yt_dlp.networking.impersonate import ImpersonateTarget
            ydl_opts['impersonate'] = ImpersonateTarget.from_str('chrome')
        except Exception:
            ydl_opts['http_headers'] = BROWSER_HEADERS

        if os.path.exists(COOKIE_FILE_PATH) and os.path.getsize(COOKIE_FILE_PATH) > 10:
            ydl_opts['cookiefile'] = COOKIE_FILE_PATH
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=False)
            formats_summary = [{
                'id': f.get('format_id'),
                'ext': f.get('ext'),
                'vcodec': f.get('vcodec'),
                'acodec': f.get('acodec'),
                'format_note': f.get('format_note'),
                'url_snippet': f.get('url', '').split('?')[0][-35:] if f.get('url') else None
            } for f in (info.get('formats') or [])]
            raw_manifest = info.get('video_dash_manifest') or ''
            has_audio_in_manifest = 'audio' in raw_manifest.lower()
            manifest_len = len(raw_manifest)
    except Exception as e:
        formats_summary = f"Error: {str(e)}"

    cookie_status = "Not configured"
    if os.path.exists(COOKIE_FILE_PATH):
        try:
            with open(COOKIE_FILE_PATH, "r", encoding="utf-8") as f:
                raw_c = f.read()
                has_sess = "sessionid" in raw_c
                has_uid = "ds_user_id" in raw_c
                valid = is_valid_instagram_cookie(raw_c)
                cookie_status = f"Active Netscape file ({len(raw_c)} bytes, sessionid={has_sess}, ds_user_id={has_uid}, valid={valid})"
        except Exception as e:
            cookie_status = f"Error reading: {e}"

    extract_diag = None
    try:
        extract_diag = extract_instagram_media(url, cookie_string=ACTIVE_COOKIE)
        if isinstance(extract_diag, dict):
            for k in list(extract_diag.keys()):
                if 'url' in k and isinstance(extract_diag[k], str) and extract_diag[k]:
                    extract_diag[k] = extract_diag[k][:90] + "..."
    except Exception as e:
        extract_diag = f"Extract exception: {str(e)}"

    return {
        "os": os.name,
        "active_cookie_len": len(ACTIVE_COOKIE),
        "cookie_file_exists": os.path.exists(COOKIE_FILE_PATH),
        "cookie_purged": cookie_purged,
        "cookie_status": cookie_status,
        "curl_cffi": curl_diag,
        "extract_diag": extract_diag,
        "ffmpeg_bin": exe,
        "ffmpeg_exists": os.path.exists(exe),
        "raw_exe": raw_exe,
        "raw_exe_exists": bool(raw_exe and os.path.exists(raw_exe)),
        "ffmpeg_version": ffmpeg_ver,
        "manifest_len": manifest_len,
        "has_audio_in_manifest": has_audio_in_manifest,
        "formats_count": len(formats_summary) if isinstance(formats_summary, list) else 0,
        "formats": formats_summary
    }

if __name__ == "__main__":
    import uvicorn
    listen_port = int(os.environ.get("X_ZOHO_CATALYST_LISTEN_PORT") or os.environ.get("PORT") or 9000)
    is_dev = (os.environ.get("CLIPOWN_ENV") or "production").strip().lower() == "development"
    print(f"Starting ClipOwn server at http://0.0.0.0:{listen_port} ...")
    uvicorn.run("app:app", host="0.0.0.0", port=listen_port, reload=is_dev)
