"""Shared helpers for ClipOwn PDF operations."""

from typing import List, Tuple


class PdfOpError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def parse_page_selection(pages_str: str, total_pages: int) -> List[int]:
    """Parses 'all' or '1-3,5' into sorted 0-based page indices."""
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
                raise PdfOpError(f"Invalid page range: '{part}'")
            if start > end:
                raise PdfOpError(f"Invalid page range: '{part}'")
            for p in range(start, end + 1):
                indices.add(p - 1)
        else:
            try:
                p = int(part)
            except ValueError:
                raise PdfOpError(f"Invalid page number: '{part}'")
            if 1 <= p <= total_pages:
                indices.add(p - 1)

    if not indices:
        raise PdfOpError("No valid pages selected.")
    return sorted(indices)


def hex_to_rgb_norm(hex_color: str, default: Tuple[float, float, float] = (0.1, 0.1, 0.1)) -> Tuple[float, float, float]:
    """Converts '#rrggbb' to normalized (r, g, b) floats in [0.0, 1.0]."""
    raw = (hex_color or "").strip().lstrip("#")
    if len(raw) == 3:
        raw = "".join(c * 2 for c in raw)
    if len(raw) != 6:
        return default
    try:
        r = int(raw[0:2], 16) / 255.0
        g = int(raw[2:4], 16) / 255.0
        b = int(raw[4:6], 16) / 255.0
        return (r, g, b)
    except ValueError:
        return default
