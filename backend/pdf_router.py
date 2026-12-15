"""
ClipOwn PDF Converter — FastAPI Backend Service
Deployable as a standalone Google Cloud Run service.
"""

import logging
import os
import re
import uuid
from typing import Dict, List, Optional, Set
from fastapi import APIRouter, BackgroundTasks, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from converter_engine import (
    ConversionError,
    convert_html_to_pdf,
    convert_images_to_pdf,
    convert_office_to_pdf,
    convert_pdf_to_excel,
    convert_pdf_to_images,
    convert_pdf_to_powerpoint,
    convert_pdf_to_txt,
    convert_pdf_to_word,
    convert_txt_to_pdf,
)
from job_store import check_rate_limit, create_job, delete_job, get_job, update_job

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s")
logger = logging.getLogger("clipown.pdf")

MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MiB

ALLOWED_EXTENSIONS: Dict[str, Set[str]] = {
    "jpg-to-pdf": {".jpg", ".jpeg"},
    "jpeg-to-pdf": {".jpg", ".jpeg"},
    "png-to-pdf": {".png"},
    "webp-to-pdf": {".webp"},
    "word-to-pdf": {".doc", ".docx"},
    "excel-to-pdf": {".xls", ".xlsx"},
    "powerpoint-to-pdf": {".ppt", ".pptx"},
    "html-to-pdf": {".html", ".htm"},
    "txt-to-pdf": {".txt"},
    "pdf-to-jpg": {".pdf"},
    "pdf-to-png": {".pdf"},
    "pdf-to-word": {".pdf"},
    "pdf-to-excel": {".pdf"},
    "pdf-to-powerpoint": {".pdf"},
    "pdf-to-txt": {".pdf"},
}

app = FastAPI(
    title="ClipOwn PDF Converter API",
    description="Dedicated document & image PDF conversion service",
    version="1.0.0",
)

_raw_cors = (os.environ.get("CORS_ORIGINS") or "").strip()
_cors_origins = [o.strip().rstrip("/") for o in _raw_cors.split(",") if o.strip()] if _raw_cors else [
    "http://127.0.0.1:4173",
    "http://localhost:4173",
    "http://127.0.0.1:3000",
    "http://localhost:3000",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
    expose_headers=["Content-Disposition", "Content-Length"],
)


router = APIRouter(tags=["ClipOwn PDF Converter"])


@router.get("/api/health")
async def health():
    return {"status": "ok", "service": "clipown-pdf-converter", "version": "1.0.0"}


def _run_conversion_job(
    job_id: str,
    slug: str,
    input_paths: List[str],
    base_name: str,
    options: Dict[str, str],
) -> None:
    job = get_job(job_id)
    if not job:
        return
    job_dir = job["job_dir"]

    try:
        update_job(job_id, status="processing", progress=30, stage="Converting document...")
        out_path: str
        mime: str
        out_name: str

        if slug in ("jpg-to-pdf", "jpeg-to-pdf", "png-to-pdf", "webp-to-pdf"):
            out_name = f"{base_name}.pdf"
            out_path = os.path.join(job_dir, out_name)
            out_path, mime = convert_images_to_pdf(
                input_paths=input_paths,
                output_path=out_path,
                page_size=options.get("page_size", "a4"),
                orientation=options.get("orientation", "portrait"),
                margin=options.get("margin", "small"),
                fit_to_page=options.get("fit_to_page", "true").lower() != "false",
            )
        elif slug in ("word-to-pdf", "excel-to-pdf", "powerpoint-to-pdf"):
            out_name = f"{base_name}.pdf"
            out_path = os.path.join(job_dir, out_name)
            out_path, mime = convert_office_to_pdf(input_paths[0], job_dir, out_path)
        elif slug == "html-to-pdf":
            out_name = f"{base_name}.pdf"
            out_path = os.path.join(job_dir, out_name)
            out_path, mime = convert_html_to_pdf(input_paths[0], out_path)
        elif slug == "txt-to-pdf":
            out_name = f"{base_name}.pdf"
            out_path = os.path.join(job_dir, out_name)
            out_path, mime = convert_txt_to_pdf(input_paths[0], out_path)
        elif slug in ("pdf-to-jpg", "pdf-to-png"):
            fmt = "png" if slug == "pdf-to-png" else "jpg"
            out_path, mime, out_name = convert_pdf_to_images(
                input_path=input_paths[0],
                output_dir=job_dir,
                fmt=fmt,
                dpi=int(options.get("dpi", "150") or 150),
                quality=int(options.get("quality", "85") or 85),
                pages=options.get("pages", "all"),
            )
        elif slug == "pdf-to-word":
            out_name = f"{base_name}.docx"
            out_path = os.path.join(job_dir, out_name)
            out_path, mime = convert_pdf_to_word(input_paths[0], out_path)
        elif slug == "pdf-to-excel":
            out_name = f"{base_name}.xlsx"
            out_path = os.path.join(job_dir, out_name)
            out_path, mime = convert_pdf_to_excel(input_paths[0], out_path)
        elif slug == "pdf-to-powerpoint":
            out_name = f"{base_name}.pptx"
            out_path = os.path.join(job_dir, out_name)
            out_path, mime = convert_pdf_to_powerpoint(input_paths[0], job_dir, out_path)
        elif slug == "pdf-to-txt":
            out_name = f"{base_name}.txt"
            out_path = os.path.join(job_dir, out_name)
            out_path, mime = convert_pdf_to_txt(input_paths[0], out_path)
        else:
            raise ConversionError(f"Unsupported conversion type: {slug}", status_code=404)

        size = os.path.getsize(out_path) if os.path.exists(out_path) else 0
        update_job(
            job_id,
            status="completed",
            progress=100,
            stage="Conversion complete",
            output_path=out_path,
            output_filename=out_name,
            output_size=size,
            media_type=mime,
        )
    except ConversionError as exc:
        update_job(job_id, status="failed", progress=100, stage="Failed", error=exc.message)
    except Exception as exc:
        logger.error("Conversion job %s (%s) failed: %s", job_id, slug, type(exc).__name__)
        update_job(job_id, status="failed", progress=100, stage="Failed", error="Conversion failed. Please verify the uploaded file.")


@router.post("/api/convert/{slug}")
async def start_conversion(
    slug: str,
    request: Request,
    background_tasks: BackgroundTasks,
    files: List[UploadFile] = File(...),
    page_size: str = Form("a4"),
    orientation: str = Form("portrait"),
    margin: str = Form("small"),
    fit_to_page: str = Form("true"),
    dpi: str = Form("150"),
    quality: str = Form("85"),
    pages: str = Form("all"),
):
    client_ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many conversion requests. Please wait a minute.")

    allowed = ALLOWED_EXTENSIONS.get(slug)
    if not allowed:
        raise HTTPException(status_code=404, detail=f"Unknown conversion endpoint: {slug}")

    if not files:
        raise HTTPException(status_code=400, detail="No files uploaded.")

    job = create_job(slug)
    job_id = job["job_id"]
    job_dir = job["job_dir"]
    input_paths: List[str] = []
    total_bytes = 0
    first_stem = "clipown_converted"

    try:
        for idx, up in enumerate(files):
            orig = os.path.basename(up.filename or f"file_{idx}")
            stem, ext = os.path.splitext(orig)
            ext_lower = ext.lower()
            if ext_lower not in allowed:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid file extension '{ext_lower or 'none'}' for {slug}. Allowed: {', '.join(sorted(allowed))}",
                )
            if idx == 0 and stem:
                first_stem = re.sub(r"[^a-zA-Z0-9_\-]", "_", stem)[:48] or "clipown_converted"

            safe_in = os.path.join(job_dir, f"in_{idx}_{uuid.uuid4().hex[:8]}{ext_lower}")
            with open(safe_in, "wb") as f:
                while True:
                    chunk = await up.read(1024 * 256)
                    if not chunk:
                        break
                    total_bytes += len(chunk)
                    if total_bytes > MAX_UPLOAD_BYTES:
                        raise HTTPException(status_code=413, detail="Total upload exceeds 50 MB limit.")
                    f.write(chunk)
            if os.path.getsize(safe_in) == 0:
                raise HTTPException(status_code=400, detail=f"Uploaded file '{orig}' is empty.")
            input_paths.append(safe_in)
    except HTTPException:
        delete_job(job_id)
        raise

    options = {
        "page_size": page_size,
        "orientation": orientation,
        "margin": margin,
        "fit_to_page": fit_to_page,
        "dpi": dpi,
        "quality": quality,
        "pages": pages,
    }
    background_tasks.add_task(_run_conversion_job, job_id, slug, input_paths, first_stem, options)

    return {
        "job_id": job_id,
        "status": "queued",
        "progress": 5,
        "stage": "Queued for conversion",
    }


@router.get("/api/convert/status/{job_id}")
async def conversion_status(job_id: str):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Conversion job not found or expired.")
    return {
        "job_id": job["job_id"],
        "conversion_type": job["conversion_type"],
        "status": job["status"],
        "progress": job["progress"],
        "stage": job["stage"],
        "output_filename": job["output_filename"],
        "output_size": job["output_size"],
        "error": job["error"],
    }


@router.get("/api/convert/download/{job_id}")
async def download_converted(job_id: str, background_tasks: BackgroundTasks):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Conversion job not found or expired.")
    if job["status"] != "completed" or not job.get("output_path") or not os.path.exists(job["output_path"]):
        raise HTTPException(status_code=409, detail="Converted file is not ready yet.")

    out_path = job["output_path"]
    out_name = job["output_filename"] or "converted_output"
    media_type = job["media_type"]

    background_tasks.add_task(delete_job, job_id)
    return FileResponse(
        path=out_path,
        media_type=media_type,
        filename=out_name,
        headers={"Content-Disposition": f'attachment; filename="{out_name}"'},
    )


@router.delete("/api/convert/jobs/{job_id}")
async def cancel_or_delete_job(job_id: str):
    deleted = delete_job(job_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Job not found.")
    return {"deleted": True, "job_id": job_id}


app.include_router(router)
