"""Security & Intelligence PDF operations: Protect PDF (AES-256) and OCR PDF (OCRmyPDF + Tesseract)."""

import shutil
import subprocess
from typing import Any, Dict, List, Tuple
from pypdf import PdfReader, PdfWriter

from .common import PdfOpError


def pdf_protect(input_path: str, output_path: str, password: str) -> Tuple[str, str]:
    pwd = (password or "").strip()
    if len(pwd) < 3:
        raise PdfOpError("Password must be at least 3 characters long.")

    reader = PdfReader(input_path)
    if reader.is_encrypted:
        raise PdfOpError("This PDF is already password-protected.")

    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.encrypt(user_password=pwd, owner_password=pwd, algorithm="AES-256")
    with open(output_path, "wb") as f:
        writer.write(f)
    return output_path, "application/pdf"


def get_installed_ocr_languages() -> List[str]:
    tess = shutil.which("tesseract")
    if not tess:
        return []
    try:
        res = subprocess.run([tess, "--list-langs"], capture_output=True, text=True, timeout=10)
        lines = [ln.strip() for ln in (res.stdout or "").splitlines() if ln.strip()]
        return [ln for ln in lines if not ln.lower().startswith("list of available")]
    except Exception:
        return []


def pdf_ocr(
    input_path: str,
    output_path: str,
    language: str = "eng",
) -> Tuple[str, str, Dict[str, Any]]:
    lang = (language or "eng").strip().lower()
    if not shutil.which("tesseract"):
        raise PdfOpError(
            "Tesseract OCR engine is not installed in this environment. Deploy on Cloud Run with the updated Dockerfile to run OCR.",
            status_code=503,
        )

    installed = get_installed_ocr_languages()
    if installed and lang not in installed:
        raise PdfOpError(
            f"OCR language '{lang}' is not installed. Available: {', '.join(installed)}",
            status_code=400,
        )

    import ocrmypdf

    try:
        ocrmypdf.ocr(
            input_path,
            output_path,
            language=lang,
            skip_text=True,
            optimize=1,
            progress_bar=False,
        )
    except Exception as exc:
        raise PdfOpError(f"OCR processing failed: {type(exc).__name__}", status_code=422)

    return output_path, "application/pdf", {"language": lang}
