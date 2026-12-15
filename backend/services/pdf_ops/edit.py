"""Edit PDF operations: Edit, Page Numbers, Add Text, Add Images, Crop, Highlight, Annotate, Sign."""

from typing import Any, Dict, List, Tuple
import fitz  # PyMuPDF

from .common import PdfOpError, hex_to_rgb_norm, parse_page_selection


def _apply_ops_to_doc(doc: fitz.Document, operations: List[Dict[str, Any]]) -> None:
    total = len(doc)
    for op in operations:
        kind = (op.get("type") or "").strip().lower()
        p_num = int(op.get("page", 1))
        if p_num < 1 or p_num > total:
            continue
        page = doc[p_num - 1]
        color = hex_to_rgb_norm(op.get("color", "#111827"))

        if kind == "text":
            text = str(op.get("text") or "").strip()
            if not text:
                continue
            x = float(op.get("x", 72))
            y = float(op.get("y", 72))
            fsize = max(6.0, min(96.0, float(op.get("font_size", 16))))
            page.insert_text((x, y), text, fontsize=fsize, fontname="helv", color=color)

        elif kind == "replace_text":
            rect = fitz.Rect(
                float(op.get("x1", 50)),
                float(op.get("y1", 50)),
                float(op.get("x2", 220)),
                float(op.get("y2", 75)),
            )
            rect.normalize()
            bg_rgb = hex_to_rgb_norm(op.get("bg_color", "#ffffff"))
            try:
                page.add_redact_annot(rect, fill=bg_rgb)
                page.apply_redactions(images=0)
            except Exception:
                page.draw_rect(rect, color=bg_rgb, fill=bg_rgb)
            new_text = str(op.get("text") or "").strip()
            if new_text:
                x = float(op.get("x", rect.x0))
                y = float(op.get("y", rect.y1 - 2))
                fsize = max(6.0, min(96.0, float(op.get("font_size", 12))))
                page.insert_text((x, y), new_text, fontsize=fsize, fontname="helv", color=color)

        elif kind in ("highlight", "underline", "strikeout", "strikethrough"):
            rect = fitz.Rect(
                float(op.get("x1", 50)),
                float(op.get("y1", 50)),
                float(op.get("x2", 220)),
                float(op.get("y2", 75)),
            )
            rect.normalize()
            if kind == "highlight":
                annot = page.add_highlight_annot(rect)
                annot.set_colors(stroke=hex_to_rgb_norm(op.get("color", "#fde047")))
            elif kind == "underline":
                annot = page.add_underline_annot(rect)
                annot.set_colors(stroke=color)
            else:
                annot = page.add_strikeout_annot(rect)
                annot.set_colors(stroke=color)
            annot.update()

        elif kind == "note":
            x = float(op.get("x", 72))
            y = float(op.get("y", 72))
            text = str(op.get("text") or "Note")
            annot = page.add_text_annot((x, y), text)
            annot.update()

        elif kind == "rect":
            rect = fitz.Rect(
                float(op.get("x1", 50)),
                float(op.get("y1", 50)),
                float(op.get("x2", 180)),
                float(op.get("y2", 140)),
            )
            rect.normalize()
            width = max(0.5, min(20.0, float(op.get("stroke_width", 2))))
            page.draw_rect(rect, color=color, width=width)

        elif kind == "circle":
            rect = fitz.Rect(
                float(op.get("x1", 50)),
                float(op.get("y1", 50)),
                float(op.get("x2", 160)),
                float(op.get("y2", 160)),
            )
            rect.normalize()
            width = max(0.5, min(20.0, float(op.get("stroke_width", 2))))
            page.draw_oval(rect, color=color, width=width)

        elif kind == "arrow":
            p1 = fitz.Point(float(op.get("x1", 50)), float(op.get("y1", 50)))
            p2 = fitz.Point(float(op.get("x2", 180)), float(op.get("y2", 120)))
            width = max(0.5, min(20.0, float(op.get("stroke_width", 2))))
            page.draw_line(p1, p2, color=color, width=width)
            # Arrowhead
            vec = p1 - p2
            length = max(1.0, (vec.x ** 2 + vec.y ** 2) ** 0.5)
            ux, uy = vec.x / length, vec.y / length
            ah = 10.0
            left = fitz.Point(p2.x + ah * (ux * 0.866 - uy * 0.5), p2.y + ah * (ux * 0.5 + uy * 0.866))
            right = fitz.Point(p2.x + ah * (ux * 0.866 + uy * 0.5), p2.y + ah * (-ux * 0.5 + uy * 0.866))
            page.draw_line(p2, left, color=color, width=width)
            page.draw_line(p2, right, color=color, width=width)

        elif kind == "draw":
            pts = op.get("points") or []
            if len(pts) >= 2:
                width = max(0.5, min(20.0, float(op.get("stroke_width", 2.5))))
                shape = page.new_shape()
                shape.draw_polyline([fitz.Point(float(p[0]), float(p[1])) for p in pts])
                shape.finish(color=color, width=width)
                shape.commit()


def pdf_edit(input_path: str, output_path: str, operations: List[Dict[str, Any]]) -> Tuple[str, str]:
    if not operations:
        raise PdfOpError("Add at least one annotation, text, or drawing before saving.")
    doc = fitz.open(input_path)
    try:
        _apply_ops_to_doc(doc, operations)
        doc.save(output_path, deflate=True)
    finally:
        doc.close()
    return output_path, "application/pdf"


def pdf_annotate(input_path: str, output_path: str, annotations: List[Dict[str, Any]]) -> Tuple[str, str]:
    return pdf_edit(input_path, output_path, annotations)


def pdf_page_numbers(
    input_path: str,
    output_path: str,
    position: str = "bottom",
    align: str = "center",
    start_number: int = 1,
    font_size: float = 11.0,
    fmt: str = "{n}",
    pages: str = "all",
) -> Tuple[str, str]:
    doc = fitz.open(input_path)
    try:
        total = len(doc)
        selected = set(parse_page_selection(pages, total))
        fsize = max(6.0, min(48.0, float(font_size)))
        pos_clean = (position or "bottom").strip().lower()
        align_clean = (align or "center").strip().lower()
        align_code = {"left": 0, "center": 1, "right": 2}.get(align_clean, 1)

        counter = int(start_number)
        for idx in range(total):
            if idx not in selected:
                continue
            page = doc[idx]
            rect = page.rect
            label = (fmt or "{n}").replace("{n}", str(counter)).replace("{total}", str(total))
            y_top = 18.0 if pos_clean == "top" else rect.height - fsize - 26.0
            box = fitz.Rect(36.0, y_top, rect.width - 36.0, y_top + fsize + 14.0)
            page.insert_textbox(box, label, fontsize=fsize, fontname="helv", align=align_code, color=(0.15, 0.15, 0.15))
            counter += 1
        doc.save(output_path, deflate=True)
    finally:
        doc.close()
    return output_path, "application/pdf"


def pdf_add_text(
    input_path: str,
    output_path: str,
    text: str,
    pages: str = "1",
    x: float = 72.0,
    y: float = 96.0,
    font_size: float = 18.0,
    color: str = "#111827",
) -> Tuple[str, str]:
    clean = (text or "").strip()
    if not clean:
        raise PdfOpError("Text content cannot be empty.")
    doc = fitz.open(input_path)
    try:
        selected = parse_page_selection(pages, len(doc))
        rgb = hex_to_rgb_norm(color)
        fsize = max(6.0, min(96.0, float(font_size)))
        for idx in selected:
            doc[idx].insert_text((float(x), float(y)), clean, fontsize=fsize, fontname="helv", color=rgb)
        doc.save(output_path, deflate=True)
    finally:
        doc.close()
    return output_path, "application/pdf"


def pdf_add_images(
    input_path: str,
    image_path: str,
    output_path: str,
    pages: str = "1",
    x: float = 72.0,
    y: float = 72.0,
    width: float = 200.0,
    height: float = 150.0,
) -> Tuple[str, str]:
    doc = fitz.open(input_path)
    try:
        selected = parse_page_selection(pages, len(doc))
        rect = fitz.Rect(float(x), float(y), float(x) + max(10.0, float(width)), float(y) + max(10.0, float(height)))
        for idx in selected:
            doc[idx].insert_image(rect, filename=image_path, keep_proportion=True)
        doc.save(output_path, deflate=True)
    finally:
        doc.close()
    return output_path, "application/pdf"


def pdf_crop(
    input_path: str,
    output_path: str,
    left: float = 0.0,
    top: float = 0.0,
    right: float = 0.0,
    bottom: float = 0.0,
    unit: str = "percent",
    pages: str = "all",
) -> Tuple[str, str]:
    doc = fitz.open(input_path)
    try:
        selected = parse_page_selection(pages, len(doc))
        is_pct = (unit or "percent").strip().lower() == "percent"
        for idx in selected:
            page = doc[idx]
            mb = page.mediabox
            if is_pct:
                dx_l = mb.width * max(0.0, min(45.0, float(left))) / 100.0
                dx_r = mb.width * max(0.0, min(45.0, float(right))) / 100.0
                dy_t = mb.height * max(0.0, min(45.0, float(top))) / 100.0
                dy_b = mb.height * max(0.0, min(45.0, float(bottom))) / 100.0
            else:
                dx_l = max(0.0, float(left))
                dx_r = max(0.0, float(right))
                dy_t = max(0.0, float(top))
                dy_b = max(0.0, float(bottom))

            crop_rect = fitz.Rect(
                mb.x0 + dx_l,
                mb.y0 + dy_t,
                max(mb.x0 + dx_l + 20.0, mb.x1 - dx_r),
                max(mb.y0 + dy_t + 20.0, mb.y1 - dy_b),
            )
            page.set_cropbox(crop_rect)
        doc.save(output_path, deflate=True)
    finally:
        doc.close()
    return output_path, "application/pdf"


def pdf_highlight(
    input_path: str,
    output_path: str,
    regions: List[Dict[str, Any]],
) -> Tuple[str, str]:
    if not regions:
        raise PdfOpError("Select at least one region to highlight.")
    ops = [{**r, "type": "highlight"} for r in regions]
    return pdf_edit(input_path, output_path, ops)


def pdf_sign(
    input_path: str,
    signature_image_path: str,
    output_path: str,
    pages: str = "1",
    x: float = 72.0,
    y: float = 620.0,
    width: float = 180.0,
    height: float = 70.0,
) -> Tuple[str, str]:
    return pdf_add_images(
        input_path=input_path,
        image_path=signature_image_path,
        output_path=output_path,
        pages=pages,
        x=x,
        y=y,
        width=width,
        height=height,
    )
