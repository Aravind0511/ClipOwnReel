"""
ClipOwn PDF Tools Router
Implements all 18 PDF operations under /api/pdf/* plus job status, download, delete, and /health.
"""

import json
import logging
import os
import re
import shutil
import uuid
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse

from job_store import check_rate_limit, create_job, delete_job, get_job, update_job
from services.pdf_ops import (
    PdfOpError,
    pdf_add_images,
    pdf_add_text,
    pdf_annotate,
    pdf_compress,
    pdf_crop,
    pdf_edit,
    pdf_extract_pages,
    pdf_highlight,
    pdf_merge,
    pdf_ocr,
    pdf_organize,
    pdf_page_numbers,
    pdf_protect,
    pdf_remove_pages,
    pdf_reorder,
    pdf_rotate,
    pdf_sign,
    pdf_split,
)

logger = logging.getLogger("clipown.pdf_tools")

router = APIRouter(tags=["ClipOwn PDF Tools"])

MAX_PDF_UPLOAD_BYTES = int(os.environ.get("PDF_MAX_UPLOAD_BYTES", str(50 * 1024 * 1024)))
ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}


@router.get("/health")
async def service_health():
    """Actual service health and dependency readiness check."""
    deps = {
        "pymupdf": True,
        "pypdf": True,
        "pillow": True,
        "libreoffice": bool(shutil.which("soffice") or shutil.which("libreoffice")),
        "tesseract": bool(shutil.which("tesseract")),
    }
    return {
        "status": "ok",
        "service": "clipown-pdf-tools",
        "dependencies": deps,
    }


async def _save_uploads(
    files: List[UploadFile],
    job_dir: str,
    allowed_exts: set,
) -> tuple[List[str], str]:
    paths: List[str] = []
    total = 0
    first_stem = "clipown_pdf"

    for idx, up in enumerate(files):
        orig = os.path.basename(up.filename or f"file_{idx}.pdf")
        stem, ext = os.path.splitext(orig)
        ext_l = ext.lower()
        if ext_l not in allowed_exts:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid file type '{ext_l or 'none'}'. Allowed: {', '.join(sorted(allowed_exts))}",
            )
        if idx == 0 and stem:
            first_stem = re.sub(r"[^a-zA-Z0-9_\-]", "_", stem)[:48] or "clipown_pdf"

        dest = os.path.join(job_dir, f"in_{idx}_{uuid.uuid4().hex[:8]}{ext_l}")
        with open(dest, "wb") as f:
            while True:
                chunk = await up.read(1024 * 256)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_PDF_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="Uploaded file exceeds size limit.")
                f.write(chunk)
        if os.path.getsize(dest) == 0:
            raise HTTPException(status_code=400, detail=f"Uploaded file '{orig}' is empty.")
        paths.append(dest)

    return paths, first_stem


def _run_pdf_job(job_id: str, op_name: str, fn, *args, out_name: str = "output.pdf", **kwargs) -> None:
    try:
        update_job(job_id, status="processing", progress=35, stage=f"Running {op_name}...")
        result = fn(*args, **kwargs)
        stats = None
        if len(result) == 2:
            out_path, mime = result
            final_name = out_name
        else:
            out_path, mime, third = result
            if isinstance(third, dict):
                stats = third
                final_name = out_name
            else:
                final_name = str(third)

        size = os.path.getsize(out_path) if os.path.exists(out_path) else 0
        update_job(
            job_id,
            status="completed",
            progress=100,
            stage="Completed",
            output_path=out_path,
            output_filename=final_name,
            output_size=size,
            media_type=mime,
            stats=stats,
        )
    except PdfOpError as exc:
        update_job(job_id, status="failed", progress=100, stage="Failed", error=exc.message)
    except Exception as exc:
        logger.error("PDF job %s (%s) failed: %s", job_id, op_name, type(exc).__name__)
        update_job(job_id, status="failed", progress=100, stage="Failed", error="PDF processing failed. Please verify your file.")


def _guard_rate(request: Request) -> None:
    ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(ip):
        raise HTTPException(status_code=429, detail="Too many requests. Please wait a minute.")


def _job_response(job: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "job_id": job["job_id"],
        "status": job["status"],
        "progress": job["progress"],
        "stage": job["stage"],
    }


@router.post("/api/pdf/merge")
async def api_pdf_merge(request: Request, background_tasks: BackgroundTasks, files: List[UploadFile] = File(...)):
    _guard_rate(request)
    if len(files) < 2:
        raise HTTPException(status_code=400, detail="Select at least 2 PDF files to merge.")
    job = create_job("merge-pdf")
    try:
        paths, stem = await _save_uploads(files, job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_merged.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "merge-pdf", pdf_merge, paths, out_path, out_name=f"{stem}_merged.pdf")
    return _job_response(job)


@router.post("/api/pdf/split")
async def api_pdf_split(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    mode: str = Form("every"),
    ranges: str = Form(""),
):
    _guard_rate(request)
    job = create_job("split-pdf")
    try:
        paths, _ = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    background_tasks.add_task(_run_pdf_job, job["job_id"], "split-pdf", pdf_split, paths[0], job["job_dir"], mode, ranges)
    return _job_response(job)


@router.post("/api/pdf/remove-pages")
async def api_pdf_remove_pages(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    pages: str = Form("1"),
):
    _guard_rate(request)
    job = create_job("remove-pdf-pages")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_removed.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "remove-pages", pdf_remove_pages, paths[0], out_path, pages, out_name=f"{stem}_removed.pdf")
    return _job_response(job)


@router.post("/api/pdf/extract-pages")
async def api_pdf_extract_pages(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    pages: str = Form("1"),
):
    _guard_rate(request)
    job = create_job("extract-pdf-pages")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_extracted.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "extract-pages", pdf_extract_pages, paths[0], out_path, pages, out_name=f"{stem}_extracted.pdf")
    return _job_response(job)


@router.post("/api/pdf/organize")
async def api_pdf_organize(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    page_ops: str = Form(...),
):
    _guard_rate(request)
    try:
        parsed_ops = json.loads(page_ops)
        if not isinstance(parsed_ops, list):
            raise ValueError()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid page_ops JSON array.")

    job = create_job("organize-pdf")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_organized.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "organize-pdf", pdf_organize, paths[0], out_path, parsed_ops, out_name=f"{stem}_organized.pdf")
    return _job_response(job)


@router.post("/api/pdf/rotate")
async def api_pdf_rotate(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    angle: int = Form(90),
    pages: str = Form("all"),
):
    _guard_rate(request)
    job = create_job("rotate-pdf")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_rotated.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "rotate-pdf", pdf_rotate, paths[0], out_path, angle, pages, out_name=f"{stem}_rotated.pdf")
    return _job_response(job)


@router.post("/api/pdf/reorder")
async def api_pdf_reorder(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    order: str = Form(...),
):
    _guard_rate(request)
    try:
        parsed_order = json.loads(order) if order.strip().startswith("[") else [int(x.strip()) for x in order.split(",") if x.strip()]
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid page order list.")

    job = create_job("reorder-pdf")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_reordered.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "reorder-pdf", pdf_reorder, paths[0], out_path, parsed_order, out_name=f"{stem}_reordered.pdf")
    return _job_response(job)


@router.post("/api/pdf/compress")
async def api_pdf_compress(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    level: str = Form("recommended"),
):
    _guard_rate(request)
    job = create_job("compress-pdf")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_compressed.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "compress-pdf", pdf_compress, paths[0], out_path, level, out_name=f"{stem}_compressed.pdf")
    return _job_response(job)


@router.post("/api/pdf/edit")
async def api_pdf_edit(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    operations: str = Form(...),
):
    _guard_rate(request)
    try:
        ops = json.loads(operations)
        if not isinstance(ops, list):
            raise ValueError()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid operations JSON array.")

    job = create_job("edit-pdf")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_edited.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "edit-pdf", pdf_edit, paths[0], out_path, ops, out_name=f"{stem}_edited.pdf")
    return _job_response(job)


@router.post("/api/pdf/page-numbers")
async def api_pdf_page_numbers(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    position: str = Form("bottom"),
    align: str = Form("center"),
    start_number: int = Form(1),
    font_size: float = Form(11.0),
    fmt: str = Form("{n}"),
    pages: str = Form("all"),
):
    _guard_rate(request)
    job = create_job("add-page-numbers")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_numbered.pdf")
    background_tasks.add_task(
        _run_pdf_job, job["job_id"], "page-numbers", pdf_page_numbers,
        paths[0], out_path, position, align, start_number, font_size, fmt, pages,
        out_name=f"{stem}_numbered.pdf",
    )
    return _job_response(job)


@router.post("/api/pdf/add-text")
async def api_pdf_add_text(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    text: str = Form(...),
    pages: str = Form("1"),
    x: float = Form(72.0),
    y: float = Form(96.0),
    font_size: float = Form(18.0),
    color: str = Form("#111827"),
):
    _guard_rate(request)
    job = create_job("add-text")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_text.pdf")
    background_tasks.add_task(
        _run_pdf_job, job["job_id"], "add-text", pdf_add_text,
        paths[0], out_path, text, pages, x, y, font_size, color,
        out_name=f"{stem}_text.pdf",
    )
    return _job_response(job)


@router.post("/api/pdf/add-images")
async def api_pdf_add_images(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    image: UploadFile = File(...),
    pages: str = Form("1"),
    x: float = Form(72.0),
    y: float = Form(72.0),
    width: float = Form(200.0),
    height: float = Form(150.0),
):
    _guard_rate(request)
    job = create_job("add-images")
    try:
        pdf_paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
        img_paths, _ = await _save_uploads([image], job["job_dir"], ALLOWED_IMAGE_EXTS)
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_with_image.pdf")
    background_tasks.add_task(
        _run_pdf_job, job["job_id"], "add-images", pdf_add_images,
        pdf_paths[0], img_paths[0], out_path, pages, x, y, width, height,
        out_name=f"{stem}_with_image.pdf",
    )
    return _job_response(job)


@router.post("/api/pdf/crop")
async def api_pdf_crop(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    left: float = Form(5.0),
    top: float = Form(5.0),
    right: float = Form(5.0),
    bottom: float = Form(5.0),
    unit: str = Form("percent"),
    pages: str = Form("all"),
):
    _guard_rate(request)
    job = create_job("crop-pdf")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_cropped.pdf")
    background_tasks.add_task(
        _run_pdf_job, job["job_id"], "crop-pdf", pdf_crop,
        paths[0], out_path, left, top, right, bottom, unit, pages,
        out_name=f"{stem}_cropped.pdf",
    )
    return _job_response(job)


@router.post("/api/pdf/highlight")
async def api_pdf_highlight(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    regions: str = Form(...),
):
    _guard_rate(request)
    try:
        parsed = json.loads(regions)
        if not isinstance(parsed, list):
            raise ValueError()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid regions JSON array.")

    job = create_job("highlight-pdf")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_highlighted.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "highlight-pdf", pdf_highlight, paths[0], out_path, parsed, out_name=f"{stem}_highlighted.pdf")
    return _job_response(job)


@router.post("/api/pdf/annotate")
async def api_pdf_annotate(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    annotations: str = Form(...),
):
    _guard_rate(request)
    try:
        parsed = json.loads(annotations)
        if not isinstance(parsed, list):
            raise ValueError()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid annotations JSON array.")

    job = create_job("annotate-pdf")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_annotated.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "annotate-pdf", pdf_annotate, paths[0], out_path, parsed, out_name=f"{stem}_annotated.pdf")
    return _job_response(job)


@router.post("/api/pdf/sign")
async def api_pdf_sign(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    signature: UploadFile = File(...),
    pages: str = Form("1"),
    x: float = Form(72.0),
    y: float = Form(620.0),
    width: float = Form(180.0),
    height: float = Form(70.0),
):
    _guard_rate(request)
    job = create_job("sign-pdf")
    try:
        pdf_paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
        sig_paths, _ = await _save_uploads([signature], job["job_dir"], ALLOWED_IMAGE_EXTS)
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_signed.pdf")
    background_tasks.add_task(
        _run_pdf_job, job["job_id"], "sign-pdf", pdf_sign,
        pdf_paths[0], sig_paths[0], out_path, pages, x, y, width, height,
        out_name=f"{stem}_signed.pdf",
    )
    return _job_response(job)


@router.post("/api/pdf/protect")
async def api_pdf_protect(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    password: str = Form(...),
):
    _guard_rate(request)
    job = create_job("protect-pdf")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_protected.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "protect-pdf", pdf_protect, paths[0], out_path, password, out_name=f"{stem}_protected.pdf")
    return _job_response(job)


@router.post("/api/pdf/ocr")
async def api_pdf_ocr(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    language: str = Form("eng"),
):
    _guard_rate(request)
    job = create_job("ocr-pdf")
    try:
        paths, stem = await _save_uploads([file], job["job_dir"], {".pdf"})
    except HTTPException:
        delete_job(job["job_id"])
        raise
    out_path = os.path.join(job["job_dir"], f"{stem}_ocr.pdf")
    background_tasks.add_task(_run_pdf_job, job["job_id"], "ocr-pdf", pdf_ocr, paths[0], out_path, language, out_name=f"{stem}_ocr.pdf")
    return _job_response(job)


@router.get("/api/pdf/jobs/{job_id}")
async def api_pdf_job_status(job_id: str):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="PDF job not found or expired.")
    return {
        "job_id": job["job_id"],
        "operation": job["conversion_type"],
        "status": job["status"],
        "progress": job["progress"],
        "stage": job["stage"],
        "output_filename": job["output_filename"],
        "output_size": job["output_size"],
        "stats": job.get("stats"),
        "error": job["error"],
    }


@router.get("/api/pdf/download/{job_id}")
async def api_pdf_download(job_id: str, background_tasks: BackgroundTasks):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="PDF job not found or expired.")
    if job["status"] != "completed" or not job.get("output_path") or not os.path.exists(job["output_path"]):
        raise HTTPException(status_code=409, detail="Output file is not ready yet.")

    out_path = job["output_path"]
    out_name = job["output_filename"] or "clipown_output.pdf"
    media_type = job["media_type"]

    background_tasks.add_task(delete_job, job_id)
    return FileResponse(
        path=out_path,
        media_type=media_type,
        filename=out_name,
        headers={"Content-Disposition": f'attachment; filename="{out_name}"'},
    )


@router.delete("/api/pdf/jobs/{job_id}")
async def api_pdf_delete_job(job_id: str):
    if not delete_job(job_id):
        raise HTTPException(status_code=404, detail="Job not found.")
    return {"deleted": True, "job_id": job_id}
