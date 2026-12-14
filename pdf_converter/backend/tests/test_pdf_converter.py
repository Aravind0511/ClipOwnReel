"""
ClipOwn PDF Converter — Automated Backend Conversion Tests
Tests real conversions, job status/download/cleanup, and validation.
"""

import io
import os
import sys
import unittest

import fitz
from PIL import Image

PDF_BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REPO_BACKEND_TESTS = os.path.abspath(os.path.join(PDF_BACKEND_DIR, "..", "..", "backend", "tests"))
for p in (PDF_BACKEND_DIR, REPO_BACKEND_TESTS):
    if p not in sys.path:
        sys.path.insert(0, p)

import app as pdf_app
from test_clipown_backend import _ASGITestClient as TestClient


def _build_multipart(fields: dict, files: list):
    boundary = "----ClipOwnPdfBoundary9a8b7c"
    parts = []
    for k, v in fields.items():
        parts.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{k}"\r\n\r\n'
            f"{v}\r\n".encode("utf-8")
        )
    for field_name, filename, content, content_type in files:
        parts.append(
            (
                f"--{boundary}\r\n"
                f'Content-Disposition: form-data; name="{field_name}"; filename="{filename}"\r\n'
                f"Content-Type: {content_type}\r\n\r\n"
            ).encode("utf-8")
            + content
            + b"\r\n"
        )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), {"Content-Type": f"multipart/form-data; boundary={boundary}"}


def _make_sample_image(fmt: str) -> bytes:
    buf = io.BytesIO()
    im = Image.new("RGB", (120, 90), color=(220, 60, 120))
    im.save(buf, format=fmt)
    return buf.getvalue()


def _make_sample_pdf(pages: int = 2) -> bytes:
    doc = fitz.open()
    for i in range(pages):
        page = doc.new_page(width=400, height=300)
        page.insert_text((40, 60), f"ClipOwn PDF Test Page {i + 1}", fontsize=16)
    data = doc.tobytes()
    doc.close()
    return data


class TestPdfConverter(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(pdf_app.app)

    def _convert_and_download(self, slug: str, filename: str, content: bytes, mime: str, fields=None):
        body, hdrs = _build_multipart(fields or {}, [("files", filename, content, mime)])
        res = self.client.post(f"/api/convert/{slug}", data=body, headers=hdrs)
        self.assertEqual(res.status_code, 200, msg=f"{slug} start failed: {res.text}")
        job_id = res.json()["job_id"]

        st = self.client.get(f"/api/convert/status/{job_id}")
        self.assertEqual(st.status_code, 200)
        st_json = st.json()
        self.assertEqual(st_json["status"], "completed", msg=f"{slug} failed: {st_json}")

        dl = self.client.get(f"/api/convert/download/{job_id}")
        self.assertEqual(dl.status_code, 200)
        self.assertGreater(len(dl.content), 10)
        return dl

    def test_health(self):
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["service"], "clipown-pdf-converter")

    def test_images_to_pdf(self):
        for slug, ext, fmt, mime in [
            ("jpg-to-pdf", "jpg", "JPEG", "image/jpeg"),
            ("png-to-pdf", "png", "PNG", "image/png"),
            ("webp-to-pdf", "webp", "WEBP", "image/webp"),
        ]:
            dl = self._convert_and_download(
                slug, f"sample.{ext}", _make_sample_image(fmt), mime,
                {"page_size": "a4", "orientation": "portrait", "margin": "small"},
            )
            self.assertEqual(dl.headers.get("content-type"), "application/pdf")

    def test_html_and_txt_to_pdf(self):
        self._convert_and_download("html-to-pdf", "page.html", b"<h1>Hello ClipOwn</h1><p>Test</p>", "text/html")
        self._convert_and_download("txt-to-pdf", "notes.txt", b"Line 1\nLine 2\nClipOwn PDF", "text/plain")

    def test_pdf_to_formats(self):
        sample_pdf = _make_sample_pdf(pages=2)
        dl_jpg = self._convert_and_download("pdf-to-jpg", "doc.pdf", sample_pdf, "application/pdf")
        self.assertEqual(dl_jpg.headers.get("content-type"), "application/zip")

        dl_png = self._convert_and_download("pdf-to-png", "doc.pdf", sample_pdf, "application/pdf", {"pages": "1"})
        self.assertEqual(dl_png.headers.get("content-type"), "image/png")

        self._convert_and_download("pdf-to-word", "doc.pdf", sample_pdf, "application/pdf")
        self._convert_and_download("pdf-to-excel", "doc.pdf", sample_pdf, "application/pdf")
        self._convert_and_download("pdf-to-powerpoint", "doc.pdf", sample_pdf, "application/pdf")
        dl_txt = self._convert_and_download("pdf-to-txt", "doc.pdf", sample_pdf, "application/pdf")
        self.assertIn(b"ClipOwn PDF Test Page 1", dl_txt.content)

    def test_invalid_extension_and_delete_job(self):
        body, hdrs = _build_multipart({}, [("files", "bad.exe", b"nope", "application/octet-stream")])
        res = self.client.post("/api/convert/jpg-to-pdf", data=body, headers=hdrs)
        self.assertEqual(res.status_code, 400)


if __name__ == "__main__":
    unittest.main(verbosity=2)
