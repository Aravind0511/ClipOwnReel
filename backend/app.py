"""
ClipOwn - Modern Instagram Video Downloader
Backend Server (FastAPI)
"""

import sys
import os
_BASE_APP_DIR = os.path.dirname(os.path.abspath(__file__))
if _BASE_APP_DIR not in sys.path:
    sys.path.insert(0, _BASE_APP_DIR)
import glob
import hashlib
import json
import logging
import math
import re
import shutil
import tempfile
import time
import urllib.parse
import uuid
import zipfile
from typing import List, Optional
from fastapi import FastAPI, Query, HTTPException, Request, Response, BackgroundTasks, File, UploadFile
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ValidationError
from extractor import (
    extract_instagram_media,
    get_media_meta,
    is_valid_instagram_cookie,
    BROWSER_HEADERS,
    decode_dash_manifest,
    parse_dash_manifest_streams,
)
from trimmer import trim_media
from song_service import (
    InstagramUrlClassifier,
    InstagramSongMetadataService,
    AuthorizedAudioSourceService,
    AudioProcessingService,
    AudioFilenameService,
    TemporaryFileCleanupService,
    MAX_AUDIO_UPLOAD_BYTES,
)
from ffmpeg_utils import (
    CHROME_USER_AGENT,
    ensure_ffmpeg,
    mux_video_audio,
    extract_mp3_audio,
    NoAudioStreamError,
    is_safe_remote_url,
    safe_http_get,
)

_LOG_LEVEL_NAME = (os.environ.get("LOG_LEVEL") or "INFO").strip().upper()
_LOG_LEVEL = getattr(logging, _LOG_LEVEL_NAME, logging.INFO)
if not logging.getLogger().handlers:
    logging.basicConfig(
        level=_LOG_LEVEL,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
        stream=sys.stdout,
    )
logger = logging.getLogger("clipown")
logger.setLevel(_LOG_LEVEL)

DEFAULT_STREAM_HEADERS = {
    "User-Agent": CHROME_USER_AGENT,
    "Accept": "*/*",
}
_EMPTY_PARAM_VALUES = {"none", "null", "undefined"}
MAX_JSON_BODY_BYTES = 1_048_576
MAX_COOKIE_LENGTH = 16384
CLOUD_RUN_MAX_BUFFERED_BYTES = 30 * 1024 * 1024
_DEFAULT_DEV_CORS_ORIGINS = [
    "http://127.0.0.1:4173",
    "http://localhost:4173",
    "http://127.0.0.1:8080",
    "http://localhost:8080",
    "http://127.0.0.1:9000",
    "http://localhost:9000",
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
]


def _is_instagram_hostname(url: str) -> bool:
    """Checks that the parsed hostname belongs strictly to Instagram (instagram.com or instagr.am)."""
    if not url or not isinstance(url, str):
        return False
    candidate = url.strip()
    if not candidate:
        return False
    if "://" in candidate and not candidate.lower().startswith(("http://", "https://")):
        return False
    if not candidate.lower().startswith(("http://", "https://")):
        candidate = "https://" + candidate
    try:
        parsed = urllib.parse.urlparse(candidate)
        if parsed.scheme.lower() not in ("http", "https"):
            return False
        if parsed.username is not None or parsed.password is not None:
            return False
        host = (parsed.hostname or "").lower()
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
    """
    Parses CORS_ORIGINS env var (comma-separated origins, trailing slashes stripped).
    In production, an unset/empty CORS_ORIGINS logs a warning and defaults to []
    (no unrestricted wildcard). In non-production, defaults to explicit localhost origins.
    """
    clipown_env = (os.environ.get("CLIPOWN_ENV") or "production").strip().lower()
    raw = (os.environ.get("CORS_ORIGINS") or "").strip()
    if not raw:
        if clipown_env == "production":
            logger.warning("CORS_ORIGINS is unset in production; defaulting to [] (no cross-origin access allowed).")
            return []
        return list(_DEFAULT_DEV_CORS_ORIGINS)
    if raw == "*":
        if clipown_env == "production":
            logger.warning("CORS_ORIGINS='*' configured in production; consider restricting to explicit frontend origins.")
        return ["*"]
    origins = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    if not origins:
        if clipown_env == "production":
            logger.warning("CORS_ORIGINS parsed to empty in production; defaulting to [].")
            return []
        return list(_DEFAULT_DEV_CORS_ORIGINS)
    return origins


def _parse_preview_cache_max() -> int:
    """Parses CLIPOWN_PREVIEW_CACHE_MAX clamped safely to 1..10 (default 3 for Cloud Run tmpfs)."""
    try:
        val = int(os.environ.get("CLIPOWN_PREVIEW_CACHE_MAX") or 3)
    except (ValueError, TypeError):
        val = 3
    return max(1, min(10, val))


PREVIEW_CACHE_MAX = _parse_preview_cache_max()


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


def _serve_temp_file(
    temp_path: str,
    media_type: str,
    background_tasks: BackgroundTasks,
    filename: Optional[str] = None,
    delete_after: bool = True,
    is_head: bool = False,
):
    """
    Serves a temporary media file while respecting Cloud Run's 32 MB buffered HTTP/1 limit.
    Files <= 30 MB use FileResponse (preserving Content-Length and Range support);
    files > 30 MB stream via chunked StreamingResponse with X-File-Size and cleanup in finally.
    """
    file_size = os.path.getsize(temp_path)
    headers = _attachment_headers(filename) if filename else {}
    if file_size <= CLOUD_RUN_MAX_BUFFERED_BYTES:
        if delete_after:
            background_tasks.add_task(safe_remove_file, temp_path)
        return FileResponse(
            temp_path,
            media_type=media_type,
            filename=filename,
            headers=headers or None,
        )

    headers["X-File-Size"] = str(file_size)
    if is_head:
        if delete_after:
            background_tasks.add_task(safe_remove_file, temp_path)
        return Response(status_code=200, media_type=media_type, headers=headers)

    def iter_temp_file():
        try:
            with open(temp_path, "rb") as f:
                while True:
                    chunk = f.read(1024 * 64)
                    if not chunk:
                        break
                    yield chunk
        finally:
            if delete_after:
                safe_remove_file(temp_path)

    return StreamingResponse(
        iter_temp_file(),
        media_type=media_type,
        headers=headers,
    )


def _prune_preview_cache(temp_dir: str, max_files: int = 3):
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
    version="1.2.4",
    debug=False,
)

# Enable scoped CORS from CORS_ORIGINS environment variable
cors_origins = _parse_cors_origins()
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=(bool(cors_origins) and cors_origins != ["*"]),
    allow_methods=["GET", "POST", "HEAD", "OPTIONS"],
    allow_headers=["Content-Type", "X-IG-Cookie", "Range"],
    expose_headers=["Content-Length", "Content-Disposition", "Content-Range", "Accept-Ranges", "X-File-Size"],
)

# Mount static files only when co-hosted locally (skipped in standalone backend/API deployments)
if os.path.isdir(STATIC_DIR):
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# Server-side read-only cookie config (supports INSTAGRAM_COOKIE and INSTAGRAM_SESSIONID via Secret Manager)
_raw_env_cookie = (os.environ.get("INSTAGRAM_COOKIE", "") or os.environ.get("INSTAGRAM_SESSIONID", "")).strip()
if _raw_env_cookie and len(_raw_env_cookie) <= MAX_COOKIE_LENGTH and is_valid_instagram_cookie(_raw_env_cookie):
    ACTIVE_COOKIE = _raw_env_cookie
    logger.info("Loaded authenticated Instagram cookie from server environment.")
else:
    ACTIVE_COOKIE = ""
    if _raw_env_cookie:
        logger.warning("Configured INSTAGRAM_COOKIE/INSTAGRAM_SESSIONID is invalid or exceeds size limit; ignoring.")

class CookiePayload(BaseModel):
    cookie: str


async def _parse_json_body(request: Request, model_cls):
    """
    Parses a JSON request body regardless of Content-Type (supports both
    application/json and text/plain;charset=UTF-8 for zero-preflight CORS fetches).
    Enforces a strict 1 MiB body size limit (HTTP 413).
    """
    content_length_hdr = request.headers.get("Content-Length")
    if content_length_hdr:
        try:
            if int(content_length_hdr) > MAX_JSON_BODY_BYTES:
                raise HTTPException(status_code=413, detail="Request body too large (maximum 1 MB).")
        except ValueError:
            pass

    chunks = []
    total_bytes = 0
    async for chunk in request.stream():
        total_bytes += len(chunk)
        if total_bytes > MAX_JSON_BODY_BYTES:
            raise HTTPException(status_code=413, detail="Request body too large (maximum 1 MB).")
        chunks.append(chunk)
    raw_bytes = b"".join(chunks)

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
        logger.warning("Request payload validation failed: %s", exc.error_count())
        raise HTTPException(status_code=422, detail="Invalid request payload.")
    except Exception:
        logger.exception("Unexpected payload validation error")
        raise HTTPException(status_code=422, detail="Invalid request payload.")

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
    Supports per-request client-provided cookies via X-IG-Cookie request header or ig_cookie query parameter
    without mutating shared server state.
    """
    clean_url = url.strip()

    if len(clean_url) > 2048:
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "message": "URL exceeds maximum allowed length (2048 characters)."
            }
        )

    # Per-request client cookie isolation (never overwrite global ACTIVE_COOKIE or disk files)
    raw_client_cookie = (
        ig_cookie.strip() if isinstance(ig_cookie, str) and ig_cookie.strip() else None
    ) or (request.headers.get("X-IG-Cookie") or "").strip() or None

    if raw_client_cookie and len(raw_client_cookie) > MAX_COOKIE_LENGTH:
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "message": "Cookie exceeds maximum allowed length."
            }
        )

    if raw_client_cookie and is_valid_instagram_cookie(raw_client_cookie):
        req_cookie = raw_client_cookie
    else:
        req_cookie = ACTIVE_COOKIE if (ACTIVE_COOKIE and is_valid_instagram_cookie(ACTIVE_COOKIE)) else None

    # Basic Instagram URL validation (strict hostname check)
    if not _is_instagram_hostname(clean_url):
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "message": "Invalid Instagram URL. Please enter a valid Instagram Reel, Video, or Post link."
            }
        )

    # Call extractor with isolated per-request cookie override
    result = extract_instagram_media(clean_url, cookie_override=req_cookie)

    # Never wipe server-level ACTIVE_COOKIE when a client request gets 401
    if result.get("session_expired"):
        return JSONResponse(status_code=401, content=result)

    return JSONResponse(content=result)

@app.api_route("/api/download", methods=["GET", "HEAD"])
async def download_media(
    request: Request,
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

    is_head = request.method.upper() == "HEAD"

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
            return _serve_temp_file(
                mp3_path,
                media_type="audio/mpeg",
                background_tasks=background_tasks,
                filename=safe_filename,
                delete_after=True,
                is_head=is_head,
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
            logger.exception("Failed to generate MP3 audio")
            raise HTTPException(status_code=500, detail="Failed to generate MP3 audio. Please try again.")

    # 2. Video Download with separate audio stream (mux DASH video + audio)
    valid_audio = audio_url.strip() if (isinstance(audio_url, str) and audio_url.strip()) else None
    if valid_audio and (valid_audio.lower() in (_EMPTY_PARAM_VALUES | {clean_url.lower()}) or not is_safe_remote_url(valid_audio)):
        valid_audio = None
    if valid_audio:
        safe_filename = _sanitize_filename(filename, ".mp4")
        try:
            muxed_path = mux_video_audio(clean_url, valid_audio, audio_start=audio_start, duration=duration)
            return _serve_temp_file(
                muxed_path,
                media_type="video/mp4",
                background_tasks=background_tasks,
                filename=safe_filename,
                delete_after=True,
                is_head=is_head,
            )
        except Exception:
            logger.exception("Video and audio muxing error")
            if "dash" in clean_url.lower() or "vp09" in clean_url.lower() or "m367" in clean_url.lower():
                raise HTTPException(status_code=500, detail="Failed to mux video and audio tracks. Please try again.")

    # 3. Progressive Video or Direct Streaming
    req = None
    try:
        req = safe_http_get(clean_url, stream=True, timeout=30, headers=DEFAULT_STREAM_HEADERS)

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

        resp_headers = _attachment_headers(safe_filename)
        upstream_len = req.headers.get("Content-Length")
        if upstream_len:
            try:
                if int(upstream_len) <= CLOUD_RUN_MAX_BUFFERED_BYTES:
                    resp_headers["Content-Length"] = upstream_len
                else:
                    resp_headers["X-File-Size"] = upstream_len
            except ValueError:
                pass

        if is_head:
            req.close()
            return Response(status_code=200, media_type=content_type, headers=resp_headers)

        def iterfile():
            try:
                for chunk in req.iter_content(chunk_size=1024 * 64):
                    if chunk:
                        yield chunk
            finally:
                req.close()

        return StreamingResponse(
            iterfile(),
            media_type=content_type,
            headers=resp_headers
        )
    except HTTPException:
        raise
    except ValueError:
        if req is not None:
            req.close()
        raise HTTPException(status_code=400, detail="Invalid media download URL.")
    except Exception:
        if req is not None:
            req.close()
        logger.exception("Failed to stream media")
        raise HTTPException(status_code=500, detail="Failed to stream media. Please try again.")

@app.get("/api/stream")
async def stream_media_for_preview(
    request: Request,
    background_tasks: BackgroundTasks,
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
            return _serve_temp_file(cached_preview, media_type="video/mp4", background_tasks=background_tasks, delete_after=False)

        try:
            muxed_file = mux_video_audio(clean_url, clean_audio, audio_start=audio_start, duration=duration)
            if os.path.exists(muxed_file) and os.path.getsize(muxed_file) > 1000:
                is_cached = False
                try:
                    shutil.move(muxed_file, cached_preview)
                    _prune_preview_cache(temp_dir, max_files=PREVIEW_CACHE_MAX)
                    is_cached = True
                except Exception:
                    cached_preview = muxed_file
                return _serve_temp_file(
                    cached_preview,
                    media_type="video/mp4",
                    background_tasks=background_tasks,
                    delete_after=not is_cached,
                )
        except Exception as e:
            logger.warning("Preview mux failed, falling back to direct stream: %s", e)

    headers = dict(DEFAULT_STREAM_HEADERS)
    range_header = request.headers.get("Range")
    if range_header:
        headers["Range"] = range_header

    req = None
    try:
        req = safe_http_get(clean_url, stream=True, timeout=25, headers=headers)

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
    except ValueError:
        if req is not None:
            req.close()
        raise HTTPException(status_code=400, detail="Invalid media URL.")
    except Exception:
        if req is not None:
            req.close()
        logger.exception("Preview streaming error")
        raise HTTPException(status_code=500, detail="Streaming error. Please try again.")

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

    if (
        not math.isfinite(start)
        or not math.isfinite(end)
        or not math.isfinite(audio_start_offset)
        or start < 0
        or end <= start
        or (end - start) > 600
        or audio_start_offset < 0
    ):
        raise HTTPException(
            status_code=400,
            detail="Invalid start/end trim timestamps or audio offset. Values must be finite and non-negative, end must be greater than start, and maximum trim duration is 600 seconds.",
        )

    # Auto-resolve clip offset and separate audio stream from server registry
    _, audio_url, audio_start_offset, _ = _resolve_clip_metadata(
        shortcode, clean_url, audio_url, audio_start_offset, duration=None, include_download_audio_fallback=False
    )
    if audio_start_offset is None or not math.isfinite(float(audio_start_offset)) or float(audio_start_offset) < 0:
        audio_start_offset = 0.0

    valid_audio = audio_url.strip() if (isinstance(audio_url, str) and audio_url.strip()) else None
    if valid_audio and not is_safe_remote_url(valid_audio):
        valid_audio = None

    normalized_media_type = (media_type or "video").strip().lower()

    try:
        trimmed_file = trim_media(
            source_url=clean_url,
            start_time=start,
            end_time=end,
            media_type=normalized_media_type,
            audio_url=valid_audio,
            audio_start_offset=audio_start_offset
        )

        # Content type & extension
        is_video = (normalized_media_type == "video")
        ext = ".mp4" if is_video else ".mp3"
        content_type = "video/mp4" if is_video else "audio/mpeg"
        safe_filename = _sanitize_filename(filename, ext)

        return _serve_temp_file(
            trimmed_file,
            media_type=content_type,
            background_tasks=background_tasks,
            filename=safe_filename,
            delete_after=True,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        err_msg = str(e)
        if "does not contain any stream" in err_msg.lower() or "no audio stream" in err_msg.lower():
            raise HTTPException(
                status_code=400,
                detail="Unable to trim audio: No audio stream detected in this Instagram Reel. On cloud servers, Instagram restricts audio for unauthenticated requests. Please add an Instagram session cookie in Settings to trim audio."
            )
        logger.exception("Trim processing failed")
        raise HTTPException(status_code=500, detail="Trim processing failed. Please try again.")

@app.get("/api/settings/cookie")
async def get_cookie_status():
    """
    Returns whether a server-level Instagram session cookie is configured.
    Masks credentials to preserve privacy and security.
    """
    has_cookie = bool(ACTIVE_COOKIE and is_valid_instagram_cookie(ACTIVE_COOKIE))
    return {
        "has_cookie": has_cookie,
        "masked": "••••••••••••••••••••" if has_cookie else ""
    }

@app.post("/api/settings/cookie")
async def save_cookie(request: Request):
    """
    Validates a client-supplied Instagram session cookie without mutating shared
    server state or writing shared disk cookies (stateless Cloud Run isolation).
    Accepts JSON bodies with Content-Type: application/json or text/plain.
    """
    payload = await _parse_json_body(request, CookiePayload)
    cookie_str = payload.cookie.strip()

    if len(cookie_str) > MAX_COOKIE_LENGTH:
        return JSONResponse(
            status_code=400,
            content={"success": False, "message": "Cookie exceeds maximum allowed length."}
        )

    if not cookie_str:
        return {"success": True, "message": "Cookie cleared successfully!"}

    if not is_valid_instagram_cookie(cookie_str):
        return {
            "success": False,
            "message": "Invalid Instagram cookie format. Please ensure your cookie string includes your 'sessionid'."
        }

    return {"success": True, "message": "Cookie validated! Requests will authenticate per-request with Instagram."}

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
                    mp3_path = None
                    try:
                        mp3_path = extract_mp3_audio(item.url, start_time=item.audio_start or 0.0, duration=item.duration)
                        if mp3_path and os.path.exists(mp3_path) and os.path.getsize(mp3_path) > 500:
                            zip_f.write(mp3_path, arcname=safe_fn)
                            added_files += 1
                            continue
                    except Exception as e:
                        logger.warning("Zip audio extraction failed for %s: %s, falling back to stream", safe_fn, e)
                    finally:
                        if mp3_path:
                            safe_remove_file(mp3_path)

                # 2. Video with separate audio track
                item_audio = item.audio_url.strip() if (item.audio_url and isinstance(item.audio_url, str)) else None
                if not item_audio or item_audio.lower() in _EMPTY_PARAM_VALUES:
                    item_meta = get_media_meta(item.shortcode) or get_media_meta(item.url) or {}
                    item_audio = item_meta.get("separate_audio_url") or item_meta.get("download_url_audio")
                if item_audio and not is_safe_remote_url(item_audio):
                    item_audio = None

                if not is_audio and not is_image and item_audio and item_audio.lower() not in (_EMPTY_PARAM_VALUES | {item.url.lower()}):
                    muxed = None
                    try:
                        muxed = mux_video_audio(item.url, item_audio, audio_start=item.audio_start or 0.0, duration=item.duration)
                        if muxed and os.path.exists(muxed) and os.path.getsize(muxed) > 1000:
                            zip_f.write(muxed, arcname=safe_fn)
                            added_files += 1
                            continue
                    except Exception as e:
                        logger.warning("Zip mux failed for %s: %s, falling back to stream", safe_fn, e)
                    finally:
                        if muxed:
                            safe_remove_file(muxed)

                # 3. Direct fetch stream to temp file (avoids buffering large media in RAM)
                item_tmp = os.path.join(temp_dir, f"clipown_zip_item_{uuid.uuid4().hex[:8]}.bin")
                try:
                    with safe_http_get(item.url, headers=DEFAULT_STREAM_HEADERS, stream=True, timeout=25) as r:
                        if r.status_code == 200:
                            written = 0
                            with open(item_tmp, "wb") as f_out:
                                for chunk in r.iter_content(chunk_size=1024 * 128):
                                    if chunk:
                                        f_out.write(chunk)
                                        written += len(chunk)
                            if written > 100 and os.path.exists(item_tmp):
                                zip_f.write(item_tmp, arcname=safe_fn)
                                added_files += 1
                except Exception as e:
                    logger.warning("Failed to fetch item %s for zip: %s", safe_fn, e)
                finally:
                    safe_remove_file(item_tmp)
    except Exception:
        safe_remove_file(zip_path)
        logger.exception("Failed to assemble ZIP archive")
        raise HTTPException(status_code=500, detail="Failed to assemble ZIP archive. Please try again.")

    if added_files == 0:
        safe_remove_file(zip_path)
        raise HTTPException(status_code=400, detail="No accessible media items could be retrieved to build the ZIP.")

    safe_zip_filename = _sanitize_filename(payload.zip_filename or "ClipOwn_Carousel.zip", ".zip")

    return _serve_temp_file(
        zip_path,
        media_type="application/zip",
        background_tasks=background_tasks,
        filename=safe_zip_filename,
        delete_after=True,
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
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    }
    max_image_bytes = 10 * 1024 * 1024
    try:
        with safe_http_get(clean_url, headers=headers, stream=True, timeout=8) as req:
            if req.status_code == 200:
                raw_ct = (req.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
                is_safe_image_ct = raw_ct.startswith("image/") and not raw_ct.startswith("image/svg")
                if is_safe_image_ct:
                    chunks = []
                    total = 0
                    for chunk in req.iter_content(chunk_size=1024 * 64):
                        if chunk:
                            total += len(chunk)
                            if total > max_image_bytes:
                                chunks = []
                                break
                            chunks.append(chunk)
                    content_bytes = b"".join(chunks)
                    if len(content_bytes) > 100:
                        return Response(
                            content=content_bytes,
                            media_type=raw_ct,
                            headers={
                                "Cache-Control": "public, max-age=86400",
                                "X-Content-Type-Options": "nosniff",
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
            "X-Content-Type-Options": "nosniff",
        }
    )

@app.get("/api/system-diag")
async def system_diag(url: str = Query("https://www.instagram.com/reel/DbUlcPTTb-l/")):
    """Opt-in diagnostic endpoint (gated by CLIPOWN_ENABLE_DIAG=true) with sensitive fields redacted."""
    diag_enabled = (os.environ.get("CLIPOWN_ENABLE_DIAG") or "").strip().lower() in ("true", "1")
    if not diag_enabled:
        raise HTTPException(status_code=404, detail="Not found")

    if not url or not is_safe_remote_url(url) or not _is_instagram_hostname(url):
        url = "https://www.instagram.com/reel/DbUlcPTTb-l/"
    import subprocess
    import yt_dlp
    import imageio_ffmpeg
    from extractor import create_netscape_cookiefile

    exe = ensure_ffmpeg()
    try:
        raw_exe = imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        raw_exe = ""

    try:
        ver_res = subprocess.run([exe, "-version"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=5)
        ffmpeg_ver = ver_res.stdout.splitlines()[0] if ver_res.returncode == 0 else "FFmpeg unavailable"
    except Exception:
        ffmpeg_ver = "FFmpeg execution error"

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
        except Exception:
            curl_diag['request_error'] = "Request failed"
    except ImportError:
        curl_diag['available'] = False

    formats_summary = []
    raw_manifest = ''
    has_audio_in_manifest = False
    manifest_len = 0
    diag_cookie_file = None
    try:
        ydl_opts = {'quiet': True, 'skip_download': True, 'no_warnings': True}
        try:
            from yt_dlp.networking.impersonate import ImpersonateTarget
            ydl_opts['impersonate'] = ImpersonateTarget.from_str('chrome')
        except Exception:
            ydl_opts['http_headers'] = BROWSER_HEADERS

        if ACTIVE_COOKIE and is_valid_instagram_cookie(ACTIVE_COOKIE):
            diag_cookie_file = create_netscape_cookiefile(ACTIVE_COOKIE)
            ydl_opts['cookiefile'] = diag_cookie_file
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
    except Exception:
        formats_summary = "Error extracting formats"
    finally:
        if diag_cookie_file:
            safe_remove_file(diag_cookie_file)

    has_server_cookie = bool(ACTIVE_COOKIE and is_valid_instagram_cookie(ACTIVE_COOKIE))
    cookie_status = "Configured" if has_server_cookie else "Not configured"

    extract_diag = None
    try:
        extract_diag = extract_instagram_media(url, cookie_override=ACTIVE_COOKIE)
        if isinstance(extract_diag, dict):
            for k in list(extract_diag.keys()):
                if 'url' in k and isinstance(extract_diag[k], str) and extract_diag[k]:
                    extract_diag[k] = extract_diag[k][:90] + "..."
    except Exception:
        extract_diag = "Extract failed"

    return {
        "os": os.name,
        "cookie_configured": has_server_cookie,
        "cookie_status": cookie_status,
        "curl_cffi": curl_diag,
        "extract_diag": extract_diag,
        "ffmpeg_bin": "[redacted]",
        "ffmpeg_exists": bool(exe and os.path.exists(exe)),
        "raw_exe": "[redacted]",
        "raw_exe_exists": bool(raw_exe and os.path.exists(raw_exe)),
        "ffmpeg_version": ffmpeg_ver,
        "manifest_len": manifest_len,
        "has_audio_in_manifest": has_audio_in_manifest,
        "formats_count": len(formats_summary) if isinstance(formats_summary, list) else 0,
        "formats": formats_summary
    }

# ===========================================================================
# SONG / AUTHORIZED AUDIO DOWNLOADER ENDPOINTS
# ===========================================================================

@app.get("/api/classify-url")
async def classify_instagram_url(url: str = Query(..., description="Instagram URL to classify")):
    """Classifies an Instagram URL into reel_media, song_audio, or unsupported."""
    return InstagramUrlClassifier.classify(url)


@app.get("/api/song/info")
async def get_song_info(request: Request, url: str = Query(..., description="Instagram song/audio attribution URL")):
    """
    Safely inspects an Instagram song/audio attribution URL without bypassing
    platform access controls or DRM.
    """
    try:
        return InstagramSongMetadataService.resolve_song_link(url)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception("Error resolving Instagram song link")
        raise HTTPException(status_code=500, detail="Unable to process the song link.")


@app.post("/api/song/upload")
async def upload_authorized_song(request: Request, file: UploadFile = File(...)):
    """
    Accepts a user-supplied authorized audio/video file, validates its MIME type,
    size, and audio stream via FFmpeg, and creates a temporary session for preview,
    trimming, and MP3 export.
    """
    try:
        raw_bytes = await file.read(MAX_AUDIO_UPLOAD_BYTES + 1)
        if len(raw_bytes) > MAX_AUDIO_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="File exceeds the 100 MB maximum size limit.")
        result = AuthorizedAudioSourceService.store_uploaded_audio(
            raw_bytes=raw_bytes,
            original_filename=file.filename or "Authorized_Audio.mp3",
            content_type=file.content_type,
        )
        return result
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception("Failed to process uploaded authorized audio")
        raise HTTPException(status_code=500, detail="Failed to process uploaded audio file.")


@app.get("/api/song/stream/{token}")
async def stream_authorized_song(token: str, request: Request):
    """Streams an uploaded authorized audio file with HTTP Range support for the audio player."""
    session = AuthorizedAudioSourceService.get_session(token)
    if not session or not os.path.exists(session["file_path"]):
        raise HTTPException(status_code=404, detail="Audio session not found or expired.")

    file_path = session["file_path"]
    file_size = os.path.getsize(file_path)
    ext = os.path.splitext(file_path)[1].lower()
    mime_map = {
        ".mp3": "audio/mpeg",
        ".m4a": "audio/mp4",
        ".aac": "audio/aac",
        ".wav": "audio/wav",
        ".ogg": "audio/ogg",
        ".opus": "audio/opus",
        ".flac": "audio/flac",
        ".webm": "audio/webm",
        ".mp4": "video/mp4",
        ".mov": "video/quicktime",
    }
    media_type = mime_map.get(ext, "application/octet-stream")

    range_header = request.headers.get("range")
    if range_header:
        m = re.match(r"bytes=(\d+)-(\d*)", range_header)
        if m:
            start = int(m.group(1))
            end = int(m.group(2)) if m.group(2) else file_size - 1
            if start >= file_size or end >= file_size or start > end:
                raise HTTPException(status_code=416, detail="Requested range not satisfiable")
            chunk_len = end - start + 1

            def iter_range():
                with open(file_path, "rb") as f:
                    f.seek(start)
                    remaining = chunk_len
                    while remaining > 0:
                        data = f.read(min(65536, remaining))
                        if not data:
                            break
                        remaining -= len(data)
                        yield data

            return StreamingResponse(
                iter_range(),
                status_code=206,
                media_type=media_type,
                headers={
                    "Content-Range": f"bytes {start}-{end}/{file_size}",
                    "Accept-Ranges": "bytes",
                    "Content-Length": str(chunk_len),
                },
            )

    return FileResponse(
        file_path,
        media_type=media_type,
        headers={"Accept-Ranges": "bytes"},
    )


@app.get("/api/song/artwork/{token}")
async def get_song_artwork(token: str):
    """Serves extracted embedded artwork for an uploaded authorized audio file."""
    session = AuthorizedAudioSourceService.get_session(token)
    if not session or not session.get("artwork_path") or not os.path.exists(session["artwork_path"]):
        raise HTTPException(status_code=404, detail="Artwork not available.")
    return FileResponse(session["artwork_path"], media_type="image/jpeg")


@app.get("/api/song/download/{token}")
async def download_authorized_song(
    token: str,
    background_tasks: BackgroundTasks,
    request: Request,
    start: Optional[float] = Query(None, ge=0.0),
    end: Optional[float] = Query(None, gt=0.0),
    title: Optional[str] = Query(None),
):
    """
    Exports full or trimmed authorized audio as MP3 with clean ClipOwn filename
    (`Song_Name_ClipOwn.mp3` or `Song_Name_Trimmed_ClipOwn.mp3`).
    """
    session = AuthorizedAudioSourceService.get_session(token)
    if not session or not os.path.exists(session["file_path"]):
        raise HTTPException(status_code=404, detail="Audio session not found or expired.")

    duration = session.get("duration") or 0.0
    is_trimmed = (start is not None and start > 0) or (end is not None)

    if is_trimmed:
        start_val = start or 0.0
        end_val = end if end is not None else duration
        if duration > 0 and end_val > duration + 0.5:
            end_val = duration
        if end_val <= start_val + 0.1:
            raise HTTPException(status_code=400, detail="Invalid trim range: end time must be greater than start time.")
    else:
        start_val = None
        end_val = None

    try:
        out_mp3 = AudioProcessingService.process_song_to_mp3(
            source_path=session["file_path"],
            start_time=start_val,
            end_time=end_val,
            source_codec=session.get("codec"),
            source_bitrate_kbps=session.get("bitrate_kbps"),
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception("Failed to export song MP3")
        raise HTTPException(status_code=500, detail="Failed to export MP3 audio.")

    effective_title = title.strip() if (title and title.strip()) else session.get("title")
    filename = AudioFilenameService.build_filename(effective_title, trimmed=is_trimmed)
    encoded_fn = urllib.parse.quote(filename)
    ascii_fn = filename.encode("ascii", "ignore").decode("ascii") or (
        "ClipOwn_Song_Trimmed.mp3" if is_trimmed else "ClipOwn_Song.mp3"
    )

    background_tasks.add_task(TemporaryFileCleanupService.safe_remove, out_mp3)

    return FileResponse(
        out_mp3,
        media_type="audio/mpeg",
        headers={
            "Content-Disposition": f"attachment; filename=\"{ascii_fn}\"; filename*=UTF-8''{encoded_fn}",
            "X-Content-Type-Options": "nosniff",
        },
    )


if __name__ == "__main__":
    import uvicorn
    listen_port = int(os.environ.get("PORT") or 8080)
    clipown_env = (os.environ.get("CLIPOWN_ENV") or "production").strip().lower()
    clipown_debug = (os.environ.get("CLIPOWN_DEBUG") or "").strip().lower() in ("true", "1", "yes")
    is_dev = (clipown_env == "development") and clipown_debug
    logger.info("Starting ClipOwn server at http://0.0.0.0:%s (env=%s, reload=%s)", listen_port, clipown_env, is_dev)
    uvicorn.run("app:app", host="0.0.0.0", port=listen_port, reload=is_dev)
