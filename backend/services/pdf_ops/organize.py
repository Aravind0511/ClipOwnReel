"""Organize PDF operations: Merge, Split, Remove Pages, Extract Pages, Organize, Rotate, Reorder."""

import os
import zipfile
from typing import Any, Dict, List, Tuple
from pypdf import PdfReader, PdfWriter

from .common import PdfOpError, parse_page_selection


def pdf_merge(input_paths: List[str], output_path: str) -> Tuple[str, str]:
    if len(input_paths) < 2:
        raise PdfOpError("Select at least 2 PDF files to merge.")
    writer = PdfWriter()
    for p in input_paths:
        reader = PdfReader(p)
        if reader.is_encrypted:
            raise PdfOpError(f"Encrypted PDF cannot be merged without unlocking: {os.path.basename(p)}")
        for page in reader.pages:
            writer.add_page(page)
    with open(output_path, "wb") as f:
        writer.write(f)
    return output_path, "application/pdf"


def pdf_split(
    input_path: str,
    output_dir: str,
    mode: str = "every",
    ranges: str = "",
) -> Tuple[str, str, str]:
    reader = PdfReader(input_path)
    total = len(reader.pages)
    if total == 0:
        raise PdfOpError("PDF has no pages.")

    mode_clean = (mode or "every").strip().lower()
    groups: List[Tuple[str, List[int]]] = []

    if mode_clean == "ranges" and ranges.strip():
        for idx, part in enumerate(ranges.split(","), start=1):
            part = part.strip()
            if not part:
                continue
            indices = parse_page_selection(part, total)
            groups.append((f"split_part_{idx}.pdf", indices))
    else:
        for i in range(total):
            groups.append((f"page_{i + 1}.pdf", [i]))

    if not groups:
        raise PdfOpError("No valid page ranges provided for splitting.")

    generated: List[str] = []
    for fname, indices in groups:
        writer = PdfWriter()
        for idx in indices:
            writer.add_page(reader.pages[idx])
        out_p = os.path.join(output_dir, fname)
        with open(out_p, "wb") as f:
            writer.write(f)
        generated.append(out_p)

    if len(generated) == 1:
        return generated[0], "application/pdf", os.path.basename(generated[0])

    zip_path = os.path.join(output_dir, "split_pages.zip")
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for p in generated:
            zf.write(p, arcname=os.path.basename(p))
    return zip_path, "application/zip", "split_pages.zip"


def pdf_remove_pages(input_path: str, output_path: str, pages: str) -> Tuple[str, str]:
    reader = PdfReader(input_path)
    total = len(reader.pages)
    to_remove = set(parse_page_selection(pages, total))
    if len(to_remove) >= total:
        raise PdfOpError("Cannot remove all pages from the PDF.")

    writer = PdfWriter()
    for i in range(total):
        if i not in to_remove:
            writer.add_page(reader.pages[i])
    with open(output_path, "wb") as f:
        writer.write(f)
    return output_path, "application/pdf"


def pdf_extract_pages(input_path: str, output_path: str, pages: str) -> Tuple[str, str]:
    reader = PdfReader(input_path)
    total = len(reader.pages)
    selected = parse_page_selection(pages, total)

    writer = PdfWriter()
    for i in selected:
        writer.add_page(reader.pages[i])
    with open(output_path, "wb") as f:
        writer.write(f)
    return output_path, "application/pdf"


def pdf_organize(
    input_path: str,
    output_path: str,
    page_ops: List[Dict[str, Any]],
) -> Tuple[str, str]:
    reader = PdfReader(input_path)
    total = len(reader.pages)
    if not page_ops:
        raise PdfOpError("No pages remaining in organized output.")

    writer = PdfWriter()
    for item in page_ops:
        p_num = int(item.get("page", 0))
        if p_num < 1 or p_num > total:
            raise PdfOpError(f"Invalid page number: {p_num}")
        rot = int(item.get("rotate", 0)) % 360
        page = reader.pages[p_num - 1]
        if rot:
            page.rotate(rot)
        writer.add_page(page)

    with open(output_path, "wb") as f:
        writer.write(f)
    return output_path, "application/pdf"


def pdf_rotate(
    input_path: str,
    output_path: str,
    angle: int = 90,
    pages: str = "all",
) -> Tuple[str, str]:
    rot = int(angle) % 360
    if rot not in (90, 180, 270):
        raise PdfOpError("Rotation angle must be 90, 180, or 270 degrees.")

    reader = PdfReader(input_path)
    total = len(reader.pages)
    selected = set(parse_page_selection(pages, total))

    writer = PdfWriter()
    for i in range(total):
        page = reader.pages[i]
        if i in selected:
            page.rotate(rot)
        writer.add_page(page)
    with open(output_path, "wb") as f:
        writer.write(f)
    return output_path, "application/pdf"


def pdf_reorder(input_path: str, output_path: str, order: List[int]) -> Tuple[str, str]:
    reader = PdfReader(input_path)
    total = len(reader.pages)
    if not order:
        raise PdfOpError("Page order list cannot be empty.")

    writer = PdfWriter()
    for p_num in order:
        idx = int(p_num) - 1
        if idx < 0 or idx >= total:
            raise PdfOpError(f"Invalid page number in order: {p_num}")
        writer.add_page(reader.pages[idx])
    with open(output_path, "wb") as f:
        writer.write(f)
    return output_path, "application/pdf"
