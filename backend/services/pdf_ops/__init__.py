"""ClipOwn Modular PDF Operations Package."""

from .common import parse_page_selection, hex_to_rgb_norm, PdfOpError
from .organize import (
    pdf_merge,
    pdf_split,
    pdf_remove_pages,
    pdf_extract_pages,
    pdf_organize,
    pdf_rotate,
    pdf_reorder,
)
from .optimize import pdf_compress
from .edit import (
    pdf_edit,
    pdf_page_numbers,
    pdf_add_text,
    pdf_add_images,
    pdf_crop,
    pdf_highlight,
    pdf_annotate,
    pdf_sign,
)
from .security_ocr import pdf_protect, pdf_ocr

__all__ = [
    "PdfOpError",
    "parse_page_selection",
    "hex_to_rgb_norm",
    "pdf_merge",
    "pdf_split",
    "pdf_remove_pages",
    "pdf_extract_pages",
    "pdf_organize",
    "pdf_rotate",
    "pdf_reorder",
    "pdf_compress",
    "pdf_edit",
    "pdf_page_numbers",
    "pdf_add_text",
    "pdf_add_images",
    "pdf_crop",
    "pdf_highlight",
    "pdf_annotate",
    "pdf_sign",
    "pdf_protect",
    "pdf_ocr",
]
