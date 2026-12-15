"""
ClipOwn PDF Tools — Comprehensive Automated Test Suite for All 18 PDF Operations
Programmatically validates generated PDFs, encryption, compression stats, cleanup, and errors.
"""

import io
import json
import os
import sys
import unittest
import zipfile

import fitz
from PIL import Image
from pypdf import PdfReader

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
for p in (BACKEND_DIR, TESTS_DIR):
    if p not in sys.path:
        sys.path.insert(0, p)

import app as app_module
from test_clipown_backend import _ASGITestClient as TestClient


def _build_multipart(fields: dict, files: list):
    boundary = "----ClipOwnPdfToolsBoundary8f7e6d"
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


def _make_pdf(pages: int = 3, with_image: bool = False) -> bytes:
    doc = fitz.open()
    for i in range(pages):
        page = doc.new_page(width=400, height=500)
        page.insert_text((40, 60), f"ClipOwn Page {i + 1}", fontsize=16)
        if with_image and i == 0:
            im = Image.new("RGB", (800, 600), color=(40, 120, 220))
            buf = io.BytesIO()
            im.save(buf, format="PNG")
            page.insert_image(fitz.Rect(40, 100, 340, 325), stream=buf.getvalue())
    data = doc.tobytes()
    doc.close()
    return data


def _make_png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (160, 80), color=(229, 50, 45)).save(buf, format="PNG")
    return buf.getvalue()


class TestAll18PdfTools(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app_module.app)

    def _run_job(self, endpoint: str, fields: dict, files: list, expect_fail: bool = False):
        body, hdrs = _build_multipart(fields, files)
        res = self.client.post(endpoint, data=body, headers=hdrs)
        self.assertEqual(res.status_code, 200, msg=f"{endpoint} start failed: {res.text}")
        job_id = res.json()["job_id"]

        st = self.client.get(f"/api/pdf/jobs/{job_id}")
        self.assertEqual(st.status_code, 200)
        st_json = st.json()
        if expect_fail:
            self.assertEqual(st_json["status"], "failed")
            return st_json, None

        self.assertEqual(st_json["status"], "completed", msg=f"{endpoint} job failed: {st_json}")
        dl = self.client.get(f"/api/pdf/download/{job_id}")
        self.assertEqual(dl.status_code, 200)
        self.assertGreater(len(dl.content), 100)
        return st_json, dl

    def test_health_endpoint(self):
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["status"], "ok")
        self.assertTrue(data["dependencies"]["pymupdf"])
        self.assertTrue(data["dependencies"]["pypdf"])

    def test_01_to_07_organize_operations(self):
        p2 = _make_pdf(2)
        p3 = _make_pdf(3)

        # 1. Merge PDF
        _, dl_merge = self._run_job("/api/pdf/merge", {}, [
            ("files", "a.pdf", p2, "application/pdf"),
            ("files", "b.pdf", p3, "application/pdf"),
        ])
        self.assertEqual(len(PdfReader(io.BytesIO(dl_merge.content)).pages), 5)

        # 2. Split PDF (every) -> ZIP with 3 PDFs
        _, dl_split = self._run_job("/api/pdf/split", {"mode": "every", "ranges": ""}, [
            ("file", "doc.pdf", p3, "application/pdf"),
        ])
        with zipfile.ZipFile(io.BytesIO(dl_split.content)) as zf:
            self.assertEqual(len(zf.namelist()), 3)

        # 3. Remove PDF Pages
        _, dl_rem = self._run_job("/api/pdf/remove-pages", {"pages": "2"}, [
            ("file", "doc.pdf", p3, "application/pdf"),
        ])
        rem_doc = fitz.open(stream=dl_rem.content, filetype="pdf")
        self.assertEqual(len(rem_doc), 2)
        self.assertIn("ClipOwn Page 3", rem_doc[1].get_text())
        rem_doc.close()

        # 4. Extract PDF Pages
        _, dl_ext = self._run_job("/api/pdf/extract-pages", {"pages": "1,3"}, [
            ("file", "doc.pdf", p3, "application/pdf"),
        ])
        self.assertEqual(len(PdfReader(io.BytesIO(dl_ext.content)).pages), 2)

        # 5. Organize PDF (reorder + rotate)
        ops = json.dumps([{"page": 3, "rotate": 90}, {"page": 1, "rotate": 0}])
        _, dl_org = self._run_job("/api/pdf/organize", {"page_ops": ops}, [
            ("file", "doc.pdf", p3, "application/pdf"),
        ])
        org_reader = PdfReader(io.BytesIO(dl_org.content))
        self.assertEqual(len(org_reader.pages), 2)
        self.assertEqual(org_reader.pages[0].rotation, 90)

        # 6. Rotate PDF
        _, dl_rot = self._run_job("/api/pdf/rotate", {"angle": "180", "pages": "1,2"}, [
            ("file", "doc.pdf", p3, "application/pdf"),
        ])
        rot_reader = PdfReader(io.BytesIO(dl_rot.content))
        self.assertEqual(rot_reader.pages[0].rotation, 180)
        self.assertEqual(rot_reader.pages[2].rotation, 0)

        # 7. Reorder PDF Pages
        _, dl_reord = self._run_job("/api/pdf/reorder", {"order": "[3, 2, 1]"}, [
            ("file", "doc.pdf", p3, "application/pdf"),
        ])
        reord_doc = fitz.open(stream=dl_reord.content, filetype="pdf")
        self.assertIn("ClipOwn Page 3", reord_doc[0].get_text())
        reord_doc.close()

    def test_08_compress_pdf(self):
        heavy = _make_pdf(2, with_image=True)
        for lvl in ("low", "recommended", "high"):
            st, dl = self._run_job("/api/pdf/compress", {"level": lvl}, [
                ("file", "heavy.pdf", heavy, "application/pdf"),
            ])
            self.assertIsNotNone(st["stats"])
            self.assertEqual(st["stats"]["level"], lvl)
            self.assertGreater(st["stats"]["original_size"], 0)
            self.assertGreater(len(PdfReader(io.BytesIO(dl.content)).pages), 0)

    def test_09_to_16_edit_operations(self):
        p2 = _make_pdf(2)
        png = _make_png()

        # 9. Edit PDF
        ops = json.dumps([
            {"type": "text", "page": 1, "x": 50, "y": 120, "text": "EditedText", "font_size": 14, "color": "#e5322d"},
            {"type": "rect", "page": 1, "x1": 40, "y1": 140, "x2": 180, "y2": 200, "color": "#2563eb"},
            {"type": "note", "page": 1, "x": 80, "y": 220, "text": "Review note"},
        ])
        _, dl_edit = self._run_job("/api/pdf/edit", {"operations": ops}, [("file", "doc.pdf", p2, "application/pdf")])
        ed_doc = fitz.open(stream=dl_edit.content, filetype="pdf")
        self.assertIn("EditedText", ed_doc[0].get_text())
        ed_doc.close()

        # 10. Add Page Numbers
        _, dl_num = self._run_job("/api/pdf/page-numbers", {"position": "bottom", "align": "center", "start_number": "1", "fmt": "Page {n}", "pages": "all"}, [("file", "doc.pdf", p2, "application/pdf")])
        num_doc = fitz.open(stream=dl_num.content, filetype="pdf")
        self.assertIn("Page 1", num_doc[0].get_text())
        num_doc.close()

        # 11. Add Text
        _, dl_txt = self._run_job("/api/pdf/add-text", {"text": "ClipOwnStamp", "pages": "1", "x": "60", "y": "150", "font_size": "18", "color": "#111827"}, [("file", "doc.pdf", p2, "application/pdf")])
        txt_doc = fitz.open(stream=dl_txt.content, filetype="pdf")
        self.assertIn("ClipOwnStamp", txt_doc[0].get_text())
        txt_doc.close()

        # 12. Add Images
        _, dl_img = self._run_job("/api/pdf/add-images", {"pages": "1", "x": "50", "y": "180", "width": "120", "height": "60"}, [
            ("file", "doc.pdf", p2, "application/pdf"),
            ("image", "logo.png", png, "image/png"),
        ])
        img_doc = fitz.open(stream=dl_img.content, filetype="pdf")
        self.assertGreaterEqual(len(img_doc[0].get_images()), 1)
        img_doc.close()

        # 13. Crop PDF
        _, dl_crop = self._run_job("/api/pdf/crop", {"left": "10", "top": "10", "right": "10", "bottom": "10", "unit": "percent", "pages": "all"}, [("file", "doc.pdf", p2, "application/pdf")])
        crop_doc = fitz.open(stream=dl_crop.content, filetype="pdf")
        self.assertLess(crop_doc[0].cropbox.width, 400)
        crop_doc.close()

        # 14. Highlight PDF
        regs = json.dumps([{"page": 1, "x1": 40, "y1": 45, "x2": 180, "y2": 70, "color": "#fde047"}])
        _, dl_hl = self._run_job("/api/pdf/highlight", {"regions": regs}, [("file", "doc.pdf", p2, "application/pdf")])
        hl_doc = fitz.open(stream=dl_hl.content, filetype="pdf")
        self.assertGreaterEqual(len(list(hl_doc[0].annots())), 1)
        hl_doc.close()

        # 15. Annotate PDF
        annots = json.dumps([
            {"type": "arrow", "page": 1, "x1": 40, "y1": 200, "x2": 180, "y2": 260, "color": "#16a34a"},
            {"type": "circle", "page": 1, "x1": 60, "y1": 280, "x2": 140, "y2": 360, "color": "#e5322d"},
        ])
        self._run_job("/api/pdf/annotate", {"annotations": annots}, [("file", "doc.pdf", p2, "application/pdf")])

        # 16. Sign PDF
        _, dl_sign = self._run_job("/api/pdf/sign", {"pages": "1", "x": "72", "y": "350", "width": "160", "height": "70"}, [
            ("file", "doc.pdf", p2, "application/pdf"),
            ("signature", "sig.png", png, "image/png"),
        ])
        sign_doc = fitz.open(stream=dl_sign.content, filetype="pdf")
        self.assertGreaterEqual(len(sign_doc[0].get_images()), 1)
        sign_doc.close()

    def test_17_protect_pdf(self):
        p1 = _make_pdf(1)
        _, dl_prot = self._run_job("/api/pdf/protect", {"password": "Secret123"}, [
            ("file", "doc.pdf", p1, "application/pdf"),
        ])
        reader = PdfReader(io.BytesIO(dl_prot.content))
        self.assertTrue(reader.is_encrypted)
        self.assertEqual(reader.decrypt("WrongPass"), 0)
        self.assertGreater(reader.decrypt("Secret123"), 0)

    def test_18_ocr_pdf_graceful_handling(self):
        p1 = _make_pdf(1)
        # On Windows without tesseract installed, expects clean failed status with meaningful message;
        # On Linux/Cloud Run with tesseract installed, expects completed searchable PDF.
        body, hdrs = _build_multipart({"language": "eng"}, [("file", "scan.pdf", p1, "application/pdf")])
        res = self.client.post("/api/pdf/ocr", data=body, headers=hdrs)
        self.assertEqual(res.status_code, 200)
        job_id = res.json()["job_id"]
        st = self.client.get(f"/api/pdf/jobs/{job_id}").json()
        self.assertIn(st["status"], ("completed", "failed"))
        if st["status"] == "failed":
            self.assertIn("Tesseract", st["error"])

    def test_invalid_and_empty_uploads_rejected(self):
        body, hdrs = _build_multipart({}, [("file", "bad.txt", b"not a pdf", "text/plain")])
        self.assertEqual(self.client.post("/api/pdf/rotate", data=body, headers=hdrs).status_code, 400)

        body_e, hdrs_e = _build_multipart({}, [("file", "empty.pdf", b"", "application/pdf")])
        self.assertEqual(self.client.post("/api/pdf/rotate", data=body_e, headers=hdrs_e).status_code, 400)


if __name__ == "__main__":
    unittest.main(verbosity=2)
