"""Optimize PDF operations: Compress PDF with Low, Recommended, and High levels."""

import io
import os
from typing import Any, Dict, Tuple
import fitz  # PyMuPDF
from PIL import Image

from .common import PdfOpError


def pdf_compress(
    input_path: str,
    output_path: str,
    level: str = "recommended",
) -> Tuple[str, str, Dict[str, Any]]:
    lvl = (level or "recommended").strip().lower()
    if lvl not in ("low", "recommended", "high"):
        raise PdfOpError("Compression level must be 'low', 'recommended', or 'high'.")

    original_size = os.path.getsize(input_path)
    doc = fitz.open(input_path)

    try:
        if lvl in ("recommended", "high"):
            max_dim = 1400 if lvl == "recommended" else 950
            jpeg_quality = 75 if lvl == "recommended" else 48
            seen_xrefs = set()

            for page in doc:
                for img_info in page.get_images(full=True):
                    xref = img_info[0]
                    if xref in seen_xrefs:
                        continue
                    seen_xrefs.add(xref)
                    try:
                        base_img = doc.extract_image(xref)
                        img_bytes = base_img.get("image")
                        if not img_bytes:
                            continue
                        with Image.open(io.BytesIO(img_bytes)) as im:
                            if im.mode in ("RGBA", "LA", "P"):
                                im = im.convert("RGB")
                            elif im.mode != "RGB":
                                im = im.convert("RGB")
                            w, h = im.size
                            if max(w, h) > max_dim:
                                scale = max_dim / float(max(w, h))
                                im = im.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.LANCZOS)
                            buf = io.BytesIO()
                            im.save(buf, format="JPEG", quality=jpeg_quality, optimize=True)
                            new_bytes = buf.getvalue()
                            if len(new_bytes) < len(img_bytes):
                                page.replace_image(xref, stream=new_bytes)
                    except Exception:
                        continue

        garbage_lvl = 3 if lvl == "low" else 4
        doc.save(output_path, garbage=garbage_lvl, deflate=True, clean=True)
    finally:
        doc.close()

    compressed_size = os.path.getsize(output_path)
    bytes_saved = max(0, original_size - compressed_size)
    percent_saved = round((bytes_saved / original_size) * 100.0, 2) if original_size > 0 else 0.0

    stats = {
        "level": lvl,
        "original_size": original_size,
        "compressed_size": compressed_size,
        "bytes_saved": bytes_saved,
        "percent_saved": percent_saved,
    }
    return output_path, "application/pdf", stats
