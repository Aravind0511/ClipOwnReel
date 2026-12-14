"""
ClipOwn YouTube Router
- /api/youtube/status: API configuration status
- /api/youtube/info: Official YouTube Data API v3 metadata (no media extraction)
- /api/youtube/trim-upload: Authorized local/uploaded media trimming via FFmpeg
"""

import logging
import os
import re
import tempfile
import uuid
from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse

from ffmpeg_utils import _safe_remove
from services.youtube_service import (
    ALLOWED_UPLOAD_EXTS,
    MAX_UPLOAD_BYTES,
    YouTubeServiceError,
    fetch_youtube_video_metadata,
    get_youtube_api_key,
    trim_uploaded_local_media,
)
from utils.url_validator import MAX_URL_LENGTH

logger = logging.getLogger("clipown.youtube")

router = APIRouter(prefix="/api/youtube", tags=["ClipOwn YouTube"])


@router.get("/status")
async def youtube_status():
    return {
        "status": "ok",
        "api_configured": bool(get_youtube_api_key()),
        "official_player": "youtube_iframe_api",
        "local_trimmer": True,
        "youtube_download_supported": False,
    }


@router.get("/info")
async def youtube_info(
    url: str = Query(..., min_length=3, max_length=MAX_URL_LENGTH, description="YouTube URL or 11-char video ID"),
):
    try:
        return fetch_youtube_video_metadata(url)
    except YouTubeServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
    except Exception as exc:
        logger.error("Unexpected error in /api/youtube/info: %s", exc)
        raise HTTPException(status_code=500, detail="Unable to process YouTube request.")


@router.post("/trim-upload")
async def youtube_trim_upload(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    start_time: float = Form(0.0),
    end_time: float = Form(10.0),
    output_format: str = Form("mp4"),
):
    """
    Trims a user-uploaded authorized local video/audio file using FFmpeg.
    """
    orig_name = os.path.basename(file.filename or "clipown_media.mp4")
    _, ext = os.path.splitext(orig_name.lower())
    if ext not in ALLOWED_UPLOAD_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file extension '{ext or 'unknown'}'. Allowed: {', '.join(sorted(ALLOWED_UPLOAD_EXTS))}.",
        )

    fmt = (output_format or "mp4").strip().lower()
    if fmt not in ("mp4", "mp3"):
        raise HTTPException(status_code=400, detail="output_format must be 'mp4' or 'mp3'.")

    temp_in = os.path.join(tempfile.gettempdir(), f"clipown_upload_{uuid.uuid4().hex[:10]}{ext}")
    temp_out = None
    total_read = 0

    try:
        with open(temp_in, "wb") as f:
            while True:
                chunk = await file.read(1024 * 256)
                if not chunk:
                    break
                total_read += len(chunk)
                if total_read > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"Uploaded file exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.",
                    )
                f.write(chunk)

        if total_read == 0:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")

        temp_out = trim_uploaded_local_media(
            input_path=temp_in,
            start_time=start_time,
            end_time=end_time,
            output_format=fmt,
        )

        safe_stem = re.sub(r"[^a-zA-Z0-9_\-]", "_", os.path.splitext(orig_name)[0])[:48] or "clipown_trim"
        download_name = f"{safe_stem}_trimmed.{fmt}"
        media_type = "audio/mpeg" if fmt == "mp3" else "video/mp4"

        background_tasks.add_task(_safe_remove, temp_in)
        background_tasks.add_task(_safe_remove, temp_out)

        return FileResponse(
            path=temp_out,
            media_type=media_type,
            filename=download_name,
            headers={"Content-Disposition": f'attachment; filename="{download_name}"'},
        )
    except HTTPException:
        _safe_remove(temp_in)
        if temp_out:
            _safe_remove(temp_out)
        raise
    except ValueError as exc:
        _safe_remove(temp_in)
        if temp_out:
            _safe_remove(temp_out)
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        _safe_remove(temp_in)
        if temp_out:
            _safe_remove(temp_out)
        logger.error("Local media trim failed: %s", exc)
        raise HTTPException(status_code=500, detail="Media trimming failed. Ensure the uploaded file is valid.")
