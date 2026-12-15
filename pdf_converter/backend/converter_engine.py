"""
ClipOwn PDF Converter — Core Conversion Engine
Implements real document and image conversions using PyMuPDF, Pillow, img2pdf,
pdf2docx, openpyxl, python-pptx, and LibreOffice headless.
"""

import io
import os
import re
import shutil
import subprocess
import zipfile
from typing import Any, Dict, List, Optional, Tuple

import fitz  # PyMuPDF
from PIL import Image

PAGE_SIZES_PT = {
    "a4": (595.28, 841.89),
    "a3": (841.89, 1190.55),
    "letter": (612.0, 792.0),
}

MARGINS_PT = {
    "none": 0.0,
    "small": 24.0,
    "large": 54.0,
}


class ConversionError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _find_libreoffice() -> Optional[str]:
    for name in ("soffice", "libreoffice"):
        path = shutil.which(name)
        if path:
            return path
    return None


def _parse_page_selection(pages_str: str, total_pages: int) -> List[int]:
    """Parses 'all' or '1-3,5' into 0-based sorted page indices."""
    raw = (pages_str or "all").strip().lower()
    if not raw or raw == "all":
        return list(range(total_pages))

    indices = set()
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            bounds = part.split("-", 1)
            try:
                start = max(1, int(bounds[0]))
                end = min(total_pages, int(bounds[1]))
            except ValueError:
                raise ConversionError(f"Invalid page range: '{part}'")
            for p in range(start, end + 1):
                indices.add(p - 1)
        else:
            try:
                p = int(part)
            except ValueError:
                raise ConversionError(f"Invalid page number: '{part}'")
            if 1 <= p <= total_pages:
                indices.add(p - 1)

    if not indices:
        raise ConversionError("No valid pages selected for conversion.")
    return sorted(indices)


def convert_images_to_pdf(
    input_paths: List[str],
    output_path: str,
    page_size: str = "a4",
    orientation: str = "portrait",
    margin: str = "small",
    fit_to_page: bool = True,
) -> Tuple[str, str]:
    if not input_paths:
        raise ConversionError("At least one image file is required.")

    ps_key = (page_size or "a4").strip().lower()
    orient = (orientation or "portrait").strip().lower()
    margin_pt = MARGINS_PT.get((margin or "small").strip().lower(), 24.0)

    doc = fitz.open()
    try:
        for img_path in input_paths:
            with Image.open(img_path) as im:
                if im.mode in ("RGBA", "LA", "P"):
                    bg = Image.new("RGB", im.size, (255, 255, 255))
                    if im.mode == "P":
                        im = im.convert("RGBA")
                    bg.paste(im, mask=im.split()[-1] if im.mode in ("RGBA", "LA") else None)
                    rgb_im = bg
                elif im.mode != "RGB":
                    rgb_im = im.convert("RGB")
                else:
                    rgb_im = im

                buf = io.BytesIO()
                rgb_im.save(buf, format="JPEG", quality=92)
                img_bytes = buf.getvalue()
                w_px, h_px = rgb_im.size

            if ps_key == "original":
                pw, ph = float(w_px) * 0.75, float(h_px) * 0.75
            else:
                pw, ph = PAGE_SIZES_PT.get(ps_key, PAGE_SIZES_PT["a4"])
                if orient == "landscape" and pw < ph:
                    pw, ph = ph, pw
                elif orient == "portrait" and pw > ph:
                    pw, ph = ph, pw

            page = doc.new_page(width=pw, height=ph)
            rect = fitz.Rect(margin_pt, margin_pt, max(margin_pt + 10, pw - margin_pt), max(margin_pt + 10, ph - margin_pt))
            page.insert_image(rect, stream=img_bytes, keep_proportion=bool(fit_to_page))

        doc.save(output_path, deflate=True)
    finally:
        doc.close()

    return output_path, "application/pdf"


def convert_office_to_pdf(input_path: str, output_dir: str, output_path: str) -> Tuple[str, str]:
    soffice = _find_libreoffice()
    if not soffice:
        raise ConversionError(
            "LibreOffice headless is not installed in this environment. Deploy on Cloud Run with the provided Dockerfile to convert Office documents.",
            status_code=503,
        )

    lo_profile = os.path.join(output_dir, "lo_profile").replace("\\", "/")
    cmd = [
        soffice,
        "--headless",
        "--nofirststartwizard",
        "--norestore",
        f"-env:UserInstallation=file://{lo_profile}",
        "--convert-to", "pdf",
        "--outdir", output_dir,
        input_path,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if res.returncode != 0:
        raise ConversionError("Office document conversion failed.", status_code=500)

    stem = os.path.splitext(os.path.basename(input_path))[0]
    generated = os.path.join(output_dir, f"{stem}.pdf")
    if not os.path.exists(generated):
        raise ConversionError("Converted PDF was not produced.", status_code=500)
    if generated != output_path:
        shutil.move(generated, output_path)
    return output_path, "application/pdf"


def convert_html_to_pdf(input_path: str, output_path: str) -> Tuple[str, str]:
    with open(input_path, "r", encoding="utf-8", errors="replace") as f:
        html_text = f.read()

    story = fitz.Story(html=html_text)
    writer = fitz.DocumentWriter(output_path)
    mediabox = fitz.paper_rect("a4")
    where = mediabox + (36, 36, -36, -36)
    more = True
    while more:
        dev = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(dev, None)
        writer.end_page()
    writer.close()
    return output_path, "application/pdf"


def convert_txt_to_pdf(input_path: str, output_path: str) -> Tuple[str, str]:
    with open(input_path, "r", encoding="utf-8", errors="replace") as f:
        text = f.read()

    doc = fitz.open()
    try:
        pw, ph = PAGE_SIZES_PT["a4"]
        margin = 44.0
        font_size = 10.5
        line_height = 14.5
        max_chars = 92
        lines: List[str] = []
        for raw_line in text.splitlines() or [""]:
            if len(raw_line) <= max_chars:
                lines.append(raw_line)
            else:
                for i in range(0, len(raw_line), max_chars):
                    lines.append(raw_line[i:i + max_chars])

        lines_per_page = max(1, int((ph - 2 * margin) / line_height))
        for start in range(0, len(lines), lines_per_page):
            page = doc.new_page(width=pw, height=ph)
            y = margin + font_size
            for line in lines[start:start + lines_per_page]:
                page.insert_text((margin, y), line, fontsize=font_size, fontname="helv", color=(0.1, 0.1, 0.1))
                y += line_height
        doc.save(output_path, deflate=True)
    finally:
        doc.close()
    return output_path, "application/pdf"


def convert_pdf_to_images(
    input_path: str,
    output_dir: str,
    fmt: str = "jpg",
    dpi: int = 150,
    quality: int = 85,
    pages: str = "all",
) -> Tuple[str, str, str]:
    ext = "png" if fmt.lower() == "png" else "jpg"
    dpi_val = max(72, min(300, int(dpi)))
    qual_val = max(20, min(100, int(quality)))
    zoom = dpi_val / 72.0
    mat = fitz.Matrix(zoom, zoom)

    doc = fitz.open(input_path)
    generated_files: List[str] = []
    try:
        selected = _parse_page_selection(pages, len(doc))
        for idx in selected:
            page = doc[idx]
            pix = page.get_pixmap(matrix=mat, alpha=False)
            out_img = os.path.join(output_dir, f"page_{idx + 1}.{ext}")
            if ext == "png":
                pix.save(out_img)
            else:
                img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                img.save(out_img, format="JPEG", quality=qual_val)
            generated_files.append(out_img)
    finally:
        doc.close()

    if len(generated_files) == 1:
        mime = "image/png" if ext == "png" else "image/jpeg"
        return generated_files[0], mime, f"converted_page.{ext}"

    zip_path = os.path.join(output_dir, f"converted_pages_{ext}.zip")
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for fpath in generated_files:
            zf.write(fpath, arcname=os.path.basename(fpath))
    return zip_path, "application/zip", f"converted_pages_{ext}.zip"


def convert_pdf_to_word(input_path: str, output_path: str) -> Tuple[str, str]:
    from pdf2docx import Converter

    cv = Converter(input_path)
    try:
        cv.convert(output_path, start=0, end=None)
    finally:
        cv.close()
    return output_path, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def convert_pdf_to_excel(input_path: str, output_path: str) -> Tuple[str, str]:
    import openpyxl

    wb = openpyxl.Workbook()
    # Remove default sheet after adding pages
    default_ws = wb.active
    doc = fitz.open(input_path)
    try:
        for idx, page in enumerate(doc):
            ws = wb.create_sheet(title=f"Page_{idx + 1}")
            tables_written = False
            try:
                finder = page.find_tables()
                for tbl in finder.tables:
                    for row in tbl.extract():
                        ws.append([cell if cell is not None else "" for cell in row])
                        tables_written = True
                    ws.append([])
            except Exception:
                pass

            if not tables_written:
                for line in (page.get_text("text") or "").splitlines():
                    if line.strip():
                        ws.append([line])
        if len(wb.sheetnames) > 1:
            wb.remove(default_ws)
        wb.save(output_path)
    finally:
        doc.close()
    return output_path, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def convert_pdf_to_powerpoint(input_path: str, output_dir: str, output_path: str) -> Tuple[str, str]:
    from pptx import Presentation
    from pptx.util import Inches

    prs = Presentation()
    blank_layout = prs.slide_layouts[6]
    doc = fitz.open(input_path)
    try:
        mat = fitz.Matrix(2.0, 2.0)
        for idx, page in enumerate(doc):
            pix = page.get_pixmap(matrix=mat, alpha=False)
            slide_img = os.path.join(output_dir, f"slide_{idx + 1}.png")
            pix.save(slide_img)
            slide = prs.slides.add_slide(blank_layout)
            slide.shapes.add_picture(slide_img, Inches(0), Inches(0), width=prs.slide_width, height=prs.slide_height)
        prs.save(output_path)
    finally:
        doc.close()
    return output_path, "application/vnd.openxmlformats-officedocument.presentationml.presentation"


def convert_pdf_to_txt(input_path: str, output_path: str) -> Tuple[str, str]:
    doc = fitz.open(input_path)
    try:
        parts = []
        for idx, page in enumerate(doc):
            parts.append(f"--- Page {idx + 1} ---\n{page.get_text('text')}")
        with open(output_path, "w", encoding="utf-8") as f:
            f.write("\n\n".join(parts))
    finally:
        doc.close()
    return output_path, "text/plain; charset=utf-8"
