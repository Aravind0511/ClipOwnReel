"""
ClipOwn Automated Backend Test Suite
Covers: health/root, URL validation, extraction pipeline, stateless X-IG-Cookie isolation,
real FFmpeg mux/MP3/trim/ZIP/stream/proxy-image operations, >30 MiB streaming helper,
and security controls (SSRF, system-diag gating, CORS, CRLF sanitization, body/cookie limits).

Compatible with both:
  py -3.11 -m unittest discover -s backend/tests -p "test_*.py" -v
  pytest backend/tests/
"""

import asyncio
import http.server
import io
import json
import os
import shutil
import socket
import socketserver
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.parse
import zipfile
from unittest.mock import MagicMock, patch

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

# Set deterministic test environment before importing app
os.environ.setdefault("CLIPOWN_ENV", "development")
os.environ.setdefault("CLIPOWN_ENABLE_DIAG", "false")

import app as app_module
import extractor as extractor_module
import ffmpeg_utils as ffmpeg_module
import trimmer as trimmer_module

try:
    from fastapi.testclient import TestClient as _FastApiTestClient
except RuntimeError:
    _FastApiTestClient = None


class _CaseInsensitiveHeaders(dict):
    """Minimal case-insensitive HTTP header container matching httpx/Starlette semantics."""

    def __init__(self, pairs):
        super().__init__()
        self._raw = []
        for k, v in pairs:
            lk = k.lower()
            self._raw.append((lk, v))
            super().__setitem__(lk, v)

    def get(self, key, default=None):
        return super().get(key.lower(), default)

    def __contains__(self, key):
        return super().__contains__(key.lower())

    def __getitem__(self, key):
        return super().__getitem__(key.lower())


class _ASGIResponse:
    def __init__(self, status_code: int, headers: list, body: bytes):
        self.status_code = status_code
        self.headers = _CaseInsensitiveHeaders(headers)
        self.content = body

    @property
    def text(self) -> str:
        return self.content.decode("utf-8", errors="replace")

    def json(self):
        return json.loads(self.content.decode("utf-8"))


class _ASGITestClient:
    """
    Genuine ASGI 3.0 client fallback used only when httpx is not installed
    in the test environment. Executes the real FastAPI app, middlewares,
    StreamingResponse generators, and BackgroundTasks.
    """

    def __init__(self, asgi_app):
        self.app = asgi_app

    def request(self, method: str, url: str, params=None, headers=None, json_body=None, data=None):
        parsed = urllib.parse.urlsplit(url)
        path = parsed.path or "/"
        query_items = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
        if params:
            for k, v in params.items():
                if v is not None:
                    query_items.append((str(k), str(v)))
        query_string = urllib.parse.urlencode(query_items).encode("ascii")

        req_headers = [(b"host", b"testserver")]
        has_ct = False
        if headers:
            for k, v in headers.items():
                lk = k.lower()
                if lk == "content-type":
                    has_ct = True
                req_headers.append((lk.encode("latin-1"), str(v).encode("latin-1")))

        if json_body is not None:
            body_bytes = json.dumps(json_body).encode("utf-8")
            if not has_ct:
                req_headers.append((b"content-type", b"application/json"))
        elif data is not None:
            body_bytes = data.encode("utf-8") if isinstance(data, str) else bytes(data)
        else:
            body_bytes = b""

        if body_bytes and not any(k == b"content-length" for k, _ in req_headers):
            req_headers.append((b"content-length", str(len(body_bytes)).encode("ascii")))

        scope = {
            "type": "http",
            "asgi": {"version": "3.0", "spec_version": "2.3"},
            "http_version": "1.1",
            "method": method.upper(),
            "scheme": "http",
            "path": path,
            "raw_path": path.encode("ascii"),
            "query_string": query_string,
            "root_path": "",
            "headers": req_headers,
            "client": ("127.0.0.1", 50000),
            "server": ("testserver", 80),
        }

        sent_events = []
        body_sent = False
        done_event = asyncio.Event()

        async def receive():
            nonlocal body_sent
            if not body_sent:
                body_sent = True
                return {"type": "http.request", "body": body_bytes, "more_body": False}
            await done_event.wait()
            return {"type": "http.disconnect"}

        async def send(message):
            sent_events.append(message)
            if message["type"] == "http.response.body" and not message.get("more_body", False):
                done_event.set()

        async def _run():
            try:
                await self.app(scope, receive, send)
            finally:
                done_event.set()

        asyncio.run(_run())

        status_code = 500
        resp_headers = []
        body_chunks = []
        for ev in sent_events:
            if ev["type"] == "http.response.start":
                status_code = ev["status"]
                resp_headers = [
                    (k.decode("latin-1"), v.decode("latin-1"))
                    for k, v in ev.get("headers", [])
                ]
            elif ev["type"] == "http.response.body":
                body_chunks.append(ev.get("body", b""))

        return _ASGIResponse(status_code, resp_headers, b"".join(body_chunks))

    def get(self, url: str, params=None, headers=None):
        return self.request("GET", url, params=params, headers=headers)

    def head(self, url: str, params=None, headers=None):
        return self.request("HEAD", url, params=params, headers=headers)

    def options(self, url: str, params=None, headers=None):
        return self.request("OPTIONS", url, params=params, headers=headers)

    def post(self, url: str, params=None, headers=None, json=None, data=None):
        return self.request("POST", url, params=params, headers=headers, json_body=json, data=data)


def make_client():
    if _FastApiTestClient is not None:
        return _FastApiTestClient(app_module.app)
    return _ASGITestClient(app_module.app)


class _FixtureHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def _make_fixture_handler(fixture_dir: str):
    content_types = {
        ".mp4": "video/mp4",
        ".m4a": "audio/mp4",
        ".jpg": "image/jpeg",
    }

    class FixtureHandler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            pass

        def do_GET(self):
            parsed = urllib.parse.urlsplit(self.path)
            if parsed.path == "/redirect-loopback":
                self.send_response(302)
                self.send_header("Location", "http://127.0.0.1:80/secret")
                self.end_headers()
                return
            if parsed.path == "/redirect-metadata":
                self.send_response(302)
                self.send_header("Location", "http://169.254.169.254/latest/meta-data/")
                self.end_headers()
                return
            if parsed.path == "/redir-to-internal":
                port = self.server.server_address[1]
                self.send_response(302)
                self.send_header("Location", f"http://127.0.0.1:{port}/internal-secret")
                self.end_headers()
                return
            if parsed.path == "/internal-secret":
                self.server.internal_secret_hits = getattr(self.server, "internal_secret_hits", 0) + 1
                body = b"SECRET_INTERNAL_PAYLOAD"
                self.send_response(200)
                self.send_header("Content-Type", "text/plain")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if parsed.path == "/html-page.html":
                body = b"<html><body><h1>Not an image</h1>" + (b"x" * 150) + b"</body></html>"
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if parsed.path == "/evil.svg":
                body = (
                    b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script>'
                    + (b"<!-- pad -->" * 12)
                    + b"</svg>"
                )
                self.send_response(200)
                self.send_header("Content-Type", "image/svg+xml")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if parsed.path == "/not-found.jpg":
                self.send_response(404)
                self.end_headers()
                return

            rel = os.path.basename(parsed.path.lstrip("/"))
            target = os.path.join(fixture_dir, rel)
            if not rel or not os.path.isfile(target):
                self.send_response(404)
                self.end_headers()
                return

            ext = os.path.splitext(target)[1].lower()
            ctype = content_types.get(ext, "application/octet-stream")
            total = os.path.getsize(target)
            range_hdr = self.headers.get("Range")

            if range_hdr and range_hdr.startswith("bytes="):
                spec = range_hdr[len("bytes="):].split(",")[0].strip()
                start_s, end_s = spec.split("-", 1)
                start = int(start_s) if start_s else 0
                end = int(end_s) if end_s else total - 1
                end = min(end, total - 1)
                if start > end or start >= total:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{total}")
                    self.end_headers()
                    return
                length = end - start + 1
                self.send_response(206)
                self.send_header("Content-Type", ctype)
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
                self.send_header("Content-Length", str(length))
                self.end_headers()
                with open(target, "rb") as f:
                    f.seek(start)
                    self.wfile.write(f.read(length))
                return

            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(total))
            self.end_headers()
            with open(target, "rb") as f:
                shutil.copyfileobj(f, self.wfile)

    return FixtureHandler


class ClipOwnBackendTestBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ffmpeg_bin = ffmpeg_module.ensure_ffmpeg()
        cls.temp_dir_obj = tempfile.TemporaryDirectory(prefix="clipown_test_fixtures_")
        cls.fixture_dir = cls.temp_dir_obj.name

        cls.video_with_audio_path = os.path.join(cls.fixture_dir, "video_with_audio.mp4")
        cls.video_faststart_path = os.path.join(cls.fixture_dir, "video_faststart.mp4")
        cls.video_silent_path = os.path.join(cls.fixture_dir, "video_silent.mp4")
        cls.audio_only_path = os.path.join(cls.fixture_dir, "audio_only.m4a")
        cls.photo_path = os.path.join(cls.fixture_dir, "photo.jpg")

        # Generate real synthetic MP4 (video + audio), faststart MP4, silent MP4, M4A audio, and JPG via FFmpeg
        subprocess.run(
            [
                cls.ffmpeg_bin, "-y",
                "-f", "lavfi", "-i", "testsrc=duration=3:size=320x240:rate=24",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "128k",
                cls.video_with_audio_path,
            ],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        subprocess.run(
            [
                cls.ffmpeg_bin, "-y",
                "-f", "lavfi", "-i", "testsrc=duration=3:size=320x240:rate=24",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "128k",
                "-movflags", "+faststart",
                cls.video_faststart_path,
            ],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        subprocess.run(
            [
                cls.ffmpeg_bin, "-y",
                "-f", "lavfi", "-i", "testsrc=duration=3:size=320x240:rate=24",
                "-an",
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                cls.video_silent_path,
            ],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        subprocess.run(
            [
                cls.ffmpeg_bin, "-y",
                "-f", "lavfi", "-i", "sine=frequency=880:duration=4",
                "-c:a", "aac", "-b:a", "128k",
                cls.audio_only_path,
            ],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        subprocess.run(
            [
                cls.ffmpeg_bin, "-y",
                "-f", "lavfi", "-i", "color=c=magenta:s=128x128:d=1",
                "-frames:v", "1",
                cls.photo_path,
            ],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )

        cls.server = _FixtureHTTPServer(("127.0.0.1", 0), _make_fixture_handler(cls.fixture_dir))
        cls.server_port = cls.server.server_address[1]
        cls.server_thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.server_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.server_port}"
        cls.client = make_client()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.temp_dir_obj.cleanup()

    def _allow_local_fixture_url(self, real_fn):
        base = self.base_url

        def _checker(url: str) -> bool:
            if isinstance(url, str) and url.strip().startswith(base + "/"):
                return True
            return real_fn(url)

        return _checker

    def _patch_safe_urls(self):
        return (
            patch.object(app_module, "is_safe_remote_url", side_effect=self._allow_local_fixture_url(app_module.is_safe_remote_url)),
            patch.object(ffmpeg_module, "is_safe_remote_url", side_effect=self._allow_local_fixture_url(ffmpeg_module.is_safe_remote_url)),
            patch.object(trimmer_module, "is_safe_remote_url", side_effect=self._allow_local_fixture_url(trimmer_module.is_safe_remote_url)),
        )


class TestHealthAndRoot(ClipOwnBackendTestBase):
    def test_health_endpoint(self):
        resp = self.client.get("/api/health")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(
            resp.json(),
            {"status": "ok", "service": "ClipOwn Downloader", "version": "1.2.4"},
        )

    def test_root_endpoint_status_json(self):
        resp = self.client.get("/")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["health"], "/api/health")
        self.assertIn("version", data)


class TestUrlValidationAndNormalization(ClipOwnBackendTestBase):
    def test_instagram_hostnames_and_normalization(self):
        self.assertTrue(app_module._is_instagram_hostname("https://www.instagram.com/reel/Dcp3JkzJTA6/"))
        self.assertTrue(app_module._is_instagram_hostname("https://instagr.am/p/ABC123/"))
        self.assertFalse(app_module._is_instagram_hostname("https://notinstagram.com/reel/ABC/"))
        self.assertFalse(app_module._is_instagram_hostname("https://evil.com/?instagram.com"))

        for raw, expected_type, expected_sc in [
            ("https://www.instagram.com/reel/Dcp3JkzJTA6/?utm_source=ig_web_copy_link", "reel", "Dcp3JkzJTA6"),
            ("https://www.instagram.com/reels/XYZ987_ab/?igsh=123", "reel", "XYZ987_ab"),
            ("https://www.instagram.com/p/PostCode1/?img_index=2", "p", "PostCode1"),
            ("https://www.instagram.com/tv/TvCode99/", "tv", "TvCode99"),
            ("https://www.instagram.com/stories/user123/34567890/", "stories", "user123"),
            ("https://www.instagram.com/share/reel/Share123/", "reel", "Share123"),
            ("https://instagr.am/p/ShortInst1/", "p", "ShortInst1"),
        ]:
            norm, sc = extractor_module.clean_instagram_url(raw)
            self.assertEqual(norm, f"https://www.instagram.com/{expected_type}/{expected_sc}/")
            self.assertEqual(sc, expected_sc)

    def test_fetch_info_rejects_invalid_and_oversized_urls(self):
        bad_resp = self.client.get("/api/fetch-info", params={"url": "https://youtube.com/watch?v=dQw4w9WgXcQ"})
        self.assertEqual(bad_resp.status_code, 400)
        self.assertFalse(bad_resp.json()["success"])

        evil_path_resp = self.client.get("/api/fetch-info", params={"url": "https://evil.com/instagram.com/reel/ABC123"})
        self.assertEqual(evil_path_resp.status_code, 400)
        self.assertFalse(evil_path_resp.json()["success"])

        evil_cred_resp = self.client.get("/api/fetch-info", params={"url": "https://instagram.com@evil.com/reel/ABC123"})
        self.assertEqual(evil_cred_resp.status_code, 400)
        self.assertFalse(evil_cred_resp.json()["success"])

        long_url = "https://www.instagram.com/reel/Dcp3JkzJTA6/?" + ("a=1&" * 600)
        self.assertGreater(len(long_url), 2048)
        long_resp = self.client.get("/api/fetch-info", params={"url": long_url})
        self.assertEqual(long_resp.status_code, 400)
        self.assertIn("2048", long_resp.json()["message"])

        # Valid Instagram URL variants must continue to pass hostname validation cleanly
        valid_urls = [
            "https://www.instagram.com/reel/Dcp3JkzJTA6/",
            "https://www.instagram.com/reels/XYZ987_ab/",
            "https://www.instagram.com/p/PostCode1/",
            "https://www.instagram.com/tv/TvCode99/",
            "https://www.instagram.com/stories/user123/34567890/",
            "https://www.instagram.com/share/reel/Share123/",
            "https://instagr.am/p/ShortInst1/",
        ]
        with patch.object(app_module, "extract_instagram_media", return_value={"success": True, "media_type": "reel"}):
            for valid_u in valid_urls:
                r_ok = self.client.get("/api/fetch-info", params={"url": valid_u})
                self.assertEqual(r_ok.status_code, 200, f"Expected 200 for {valid_u}")


class TestExtractionPipeline(ClipOwnBackendTestBase):
    def test_extract_reel_hd_sd_and_audio_offset(self):
        dash_xml = (
            '<MPD><Period>'
            '<AdaptationSet mimeType="video/mp4">'
            '<Representation id="101v" width="1080" height="1920" bandwidth="2500000" codecs="avc1">'
            '<BaseURL>https://scontent.cdninstagram.com/hd_1080.mp4</BaseURL>'
            '</Representation>'
            '</AdaptationSet>'
            '<AdaptationSet mimeType="audio/mp4">'
            '<Representation id="201a" bandwidth="128000" codecs="mp4a.40.5">'
            '<BaseURL>https://scontent.cdninstagram.com/master_audio.m4a</BaseURL>'
            '</Representation>'
            '</AdaptationSet>'
            '</Period></MPD>'
        )
        fake_api_json = {
            "items": [
                {
                    "media_type": 2,
                    "user": {"username": "reel_creator", "profile_pic_url": "https://scontent.cdninstagram.com/avatar.jpg"},
                    "caption": {"text": "Test Reel Title"},
                    "image_versions2": {"candidates": [{"url": "https://scontent.cdninstagram.com/thumb.jpg", "width": 1080, "height": 1920}]},
                    "video_versions": [{"url": "https://scontent.cdninstagram.com/sd_720.mp4", "width": 720, "height": 1280}],
                    "video_duration": 18.5,
                    "clips_metadata": {
                        "music_info": {
                            "music_asset_info": {
                                "title": "Track",
                                "display_artist": "Artist",
                                "progressive_download_url": "https://scontent.cdninstagram.com/bgm.m4a",
                            },
                            "music_consumption_info": {"audio_asset_start_time_in_ms": 4500},
                        }
                    },
                    "video_dash_manifest": "",
                    "has_audio": True,
                }
            ]
        }

        # 1) Direct API path with clips_metadata audio offset
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.headers = {}
        mock_resp.json.return_value = fake_api_json
        mock_resp.__enter__ = lambda s: s
        mock_resp.__exit__ = lambda s, *a: False

        with patch.object(extractor_module.requests, "get", return_value=mock_resp), \
             patch.object(extractor_module, "extract_via_ytdlp", return_value={"success": False}):
            res = extractor_module.extract_instagram_media(
                "https://www.instagram.com/reel/Dcp3JkzJTA6/",
                cookie_override="sessionid=12345678%3Avalidtoken99",
            )

        self.assertTrue(res["success"])
        self.assertEqual(res["media_type"], "reel")
        self.assertEqual(res["shortcode"], "Dcp3JkzJTA6")
        self.assertEqual(res["download_url_sd"], "https://scontent.cdninstagram.com/sd_720.mp4")
        self.assertEqual(res["download_url_audio"], "https://scontent.cdninstagram.com/bgm.m4a")
        self.assertEqual(res["audio_start_offset"], 4.5)

        # 2) Direct API path with DASH manifest HD+audio
        fake_api_json_dash = {
            "items": [
                {
                    "media_type": 2,
                    "user": {"username": "dash_creator"},
                    "caption": {"text": "DASH Reel"},
                    "image_versions2": {"candidates": [{"url": "https://scontent.cdninstagram.com/thumb.jpg", "width": 1080, "height": 1920}]},
                    "video_versions": [{"url": "https://scontent.cdninstagram.com/sd_720.mp4", "width": 720, "height": 1280}],
                    "video_dash_manifest": dash_xml,
                    "video_duration": 22.0,
                }
            ]
        }
        mock_resp.json.return_value = fake_api_json_dash
        with patch.object(extractor_module.requests, "get", return_value=mock_resp):
            dash_res = extractor_module.extract_instagram_media(
                "https://www.instagram.com/reel/Dcp3JkzJTA6/",
                cookie_override="sessionid=12345678%3Avalidtoken99",
            )
        self.assertTrue(dash_res["success"])
        self.assertEqual(dash_res["download_url_hd"], "https://scontent.cdninstagram.com/hd_1080.mp4")
        self.assertEqual(dash_res["separate_audio_url"], "https://scontent.cdninstagram.com/master_audio.m4a")

    def test_extract_single_video_single_photo_and_carousel(self):
        class FakeYDL:
            def __init__(self, opts):
                self.opts = opts

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def extract_info(self, url, download=False):
                if "/p/SingleVid1/" in url:
                    return {
                        "title": "Single Video Post",
                        "uploader": "vid_author",
                        "duration": 12.0,
                        "formats": [
                            {"format_id": "0", "url": "https://cdn.instagram.com/vid_sd.mp4", "vcodec": "avc1", "acodec": "mp4a", "width": 720, "height": 1280},
                            {"format_id": "100v", "url": "https://cdn.instagram.com/vid_hd.mp4", "vcodec": "avc1", "acodec": "none", "width": 1080, "height": 1920, "format_note": "DASH video"},
                            {"format_id": "100a", "url": "https://cdn.instagram.com/vid_audio.m4a", "vcodec": "none", "acodec": "mp4a.40.5", "tbr": 128},
                        ],
                    }
                if "/p/SinglePhoto1/" in url:
                    return {
                        "title": "Single Photo Post",
                        "uploader": "photo_author",
                        "formats": [],
                        "thumbnails": [
                            {"url": "https://cdn.instagram.com/small.jpg"},
                            {"url": "https://cdn.instagram.com/full_hd.jpg"},
                        ],
                    }
                return {
                    "_type": "playlist",
                    "title": "Carousel Post",
                    "uploader": "carousel_author",
                    "entries": [
                        {
                            "duration": 10.0,
                            "thumbnail": "https://cdn.instagram.com/c1_thumb.jpg",
                            "formats": [
                                {"format_id": "1v", "url": "https://cdn.instagram.com/c1.mp4", "vcodec": "avc1", "acodec": "none", "width": 1080, "height": 1350},
                                {"format_id": "1a", "url": "https://cdn.instagram.com/c1.m4a", "vcodec": "none", "acodec": "mp4a", "tbr": 128},
                            ],
                        },
                        {
                            "thumbnails": [{"url": "https://cdn.instagram.com/c2.jpg"}],
                            "formats": [],
                        },
                    ],
                }

        with patch.object(extractor_module.yt_dlp, "YoutubeDL", FakeYDL):
            vid_res = extractor_module.extract_instagram_media("https://www.instagram.com/p/SingleVid1/")
            self.assertTrue(vid_res["success"])
            self.assertEqual(vid_res["media_type"], "video")
            self.assertEqual(vid_res["download_url_hd"], "https://cdn.instagram.com/vid_hd.mp4")

            img_res = extractor_module.extract_instagram_media("https://www.instagram.com/p/SinglePhoto1/")
            self.assertTrue(img_res["success"])
            self.assertEqual(img_res["media_type"], "image")
            self.assertEqual(img_res["download_url_hd"], "https://cdn.instagram.com/full_hd.jpg")

            car_res = extractor_module.extract_instagram_media("https://www.instagram.com/p/Carousel1/")
            self.assertTrue(car_res["success"])
            self.assertEqual(car_res["media_type"], "carousel")
            self.assertEqual(car_res["total_items"], 2)
            self.assertTrue(car_res["has_audio"])
            self.assertEqual(car_res["download_url_audio"], "https://cdn.instagram.com/c1.m4a")
            self.assertEqual(car_res["items"][0]["media_type"], "video")
            self.assertEqual(car_res["items"][1]["media_type"], "image")

    def test_session_expired_401_does_not_wipe_active_cookie(self):
        original_cookie = app_module.ACTIVE_COOKIE
        app_module.ACTIVE_COOKIE = "sessionid=99999999%3Aserver_cookie_keep"
        try:
            expired_resp = MagicMock()
            expired_resp.status_code = 401
            expired_resp.headers = {}
            expired_resp.__enter__ = lambda s: s
            expired_resp.__exit__ = lambda s, *a: False

            with patch.object(extractor_module.requests, "get", return_value=expired_resp):
                r = self.client.get(
                    "/api/fetch-info",
                    params={"url": "https://www.instagram.com/reel/Dcp3JkzJTA6/"},
                    headers={"X-IG-Cookie": "sessionid=11111111%3Aexpired_client_cookie"},
                )
            self.assertEqual(r.status_code, 401)
            self.assertTrue(r.json()["session_expired"])
            self.assertEqual(app_module.ACTIVE_COOKIE, "sessionid=99999999%3Aserver_cookie_keep")
        finally:
            app_module.ACTIVE_COOKIE = original_cookie


class TestCookieIsolation(ClipOwnBackendTestBase):
    def test_stateless_x_ig_cookie_isolation_and_settings_endpoints(self):
        original_active = app_module.ACTIVE_COOKIE
        app_module.ACTIVE_COOKIE = ""
        captured_cookies = []
        cookie_file = extractor_module.COOKIE_FILE_PATH
        existed_before = os.path.exists(cookie_file)

        def fake_extract(url, cookie_override=None):
            captured_cookies.append(cookie_override)
            return {
                "success": True,
                "media_type": "reel",
                "shortcode": "Dcp3JkzJTA6",
                "title": "Ok",
                "author": "user",
                "has_audio": True,
            }

        try:
            with patch.object(app_module, "extract_instagram_media", side_effect=fake_extract):
                r1 = self.client.get(
                    "/api/fetch-info",
                    params={"url": "https://www.instagram.com/reel/Dcp3JkzJTA6/"},
                    headers={"X-IG-Cookie": "sessionid=123456%3Auser_alpha_token"},
                )
                r2 = self.client.get(
                    "/api/fetch-info",
                    params={"url": "https://www.instagram.com/reel/Dcp3JkzJTA6/"},
                    headers={"X-IG-Cookie": "sessionid=789012%3Auser_beta_token"},
                )
                r3 = self.client.get(
                    "/api/fetch-info",
                    params={"url": "https://www.instagram.com/reel/Dcp3JkzJTA6/"},
                )

            self.assertEqual(r1.status_code, 200)
            self.assertEqual(r2.status_code, 200)
            self.assertEqual(r3.status_code, 200)
            self.assertEqual(
                captured_cookies,
                [
                    "sessionid=123456%3Auser_alpha_token",
                    "sessionid=789012%3Auser_beta_token",
                    None,
                ],
            )
            self.assertEqual(app_module.ACTIVE_COOKIE, "")
            self.assertEqual(os.path.exists(cookie_file), existed_before)

            # Settings GET & POST preserve schema without mutating ACTIVE_COOKIE or disk
            get_set = self.client.get("/api/settings/cookie")
            self.assertEqual(get_set.status_code, 200)
            self.assertEqual(get_set.json(), {"has_cookie": False, "masked": ""})

            post_valid = self.client.post(
                "/api/settings/cookie",
                headers={"Content-Type": "text/plain;charset=UTF-8"},
                data=json.dumps({"cookie": "sessionid=555555%3Aclient_only_cookie"}),
            )
            self.assertEqual(post_valid.status_code, 200)
            self.assertTrue(post_valid.json()["success"])
            self.assertEqual(app_module.ACTIVE_COOKIE, "")
            self.assertEqual(os.path.exists(cookie_file), existed_before)

            post_invalid = self.client.post(
                "/api/settings/cookie",
                json={"cookie": "bad_cookie_without_session"},
            )
            self.assertEqual(post_invalid.status_code, 200)
            self.assertFalse(post_invalid.json()["success"])

            post_clear = self.client.post("/api/settings/cookie", json={"cookie": ""})
            self.assertEqual(post_clear.status_code, 200)
            self.assertTrue(post_clear.json()["success"])
        finally:
            app_module.ACTIVE_COOKIE = original_active


class TestFfmpegAndMediaEndpoints(ClipOwnBackendTestBase):
    def test_mux_video_audio_and_extract_mp3_and_silent_error(self):
        p1, p2, p3 = self._patch_safe_urls()
        with p1, p2, p3:
            muxed = ffmpeg_module.mux_video_audio(
                f"{self.base_url}/video_silent.mp4",
                f"{self.base_url}/audio_only.m4a",
                audio_start=0.5,
                duration=2.0,
            )
            try:
                self.assertTrue(os.path.isfile(muxed))
                self.assertGreater(os.path.getsize(muxed), 2048)
                probe = subprocess.run(
                    [self.ffmpeg_bin, "-i", muxed],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                )
                self.assertIn("Video:", probe.stderr)
                self.assertIn("Audio:", probe.stderr)
            finally:
                app_module.safe_remove_file(muxed)

            mp3 = ffmpeg_module.extract_mp3_audio(f"{self.base_url}/video_with_audio.mp4")
            try:
                self.assertTrue(os.path.isfile(mp3))
                self.assertGreater(os.path.getsize(mp3), 1000)
                with open(mp3, "rb") as f:
                    header = f.read(3)
                self.assertTrue(header == b"ID3" or header[:1] == b"\xff")
            finally:
                app_module.safe_remove_file(mp3)

            with self.assertRaises(ffmpeg_module.NoAudioStreamError):
                ffmpeg_module.extract_mp3_audio(f"{self.base_url}/video_silent.mp4")

    def test_trim_media_mp4_and_mp3(self):
        p1, p2, p3 = self._patch_safe_urls()
        with p1, p2, p3:
            trimmed_mp4 = trimmer_module.trim_media(
                source_url=f"{self.base_url}/video_silent.mp4",
                start_time=0.5,
                end_time=2.0,
                media_type="video",
                audio_url=f"{self.base_url}/audio_only.m4a",
                audio_start_offset=0.5,
            )
            try:
                self.assertTrue(trimmed_mp4.endswith(".mp4"))
                self.assertGreater(os.path.getsize(trimmed_mp4), 2048)
            finally:
                app_module.safe_remove_file(trimmed_mp4)

            trimmed_mp3 = trimmer_module.trim_media(
                source_url=f"{self.base_url}/audio_only.m4a",
                start_time=0.5,
                end_time=2.0,
                media_type="audio",
                audio_start_offset=0.5,
            )
            try:
                self.assertTrue(trimmed_mp3.endswith(".mp3"))
                self.assertGreater(os.path.getsize(trimmed_mp3), 1000)
            finally:
                app_module.safe_remove_file(trimmed_mp3)

    def test_api_download_stream_trim_zip_and_proxy_image(self):
        p1, p2, p3 = self._patch_safe_urls()
        with p1, p2, p3:
            # 1. /api/download muxed MP4
            dl_mp4 = self.client.get(
                "/api/download",
                params={
                    "url": f"{self.base_url}/video_silent.mp4",
                    "audio_url": f"{self.base_url}/audio_only.m4a",
                    "filename": "test_mux.mp4",
                    "media_type": "video",
                    "duration": 2.0,
                },
            )
            self.assertEqual(dl_mp4.status_code, 200)
            self.assertIn("video/mp4", dl_mp4.headers["content-type"])
            self.assertIn("test_mux.mp4", dl_mp4.headers["content-disposition"])
            self.assertGreater(len(dl_mp4.content), 2048)

            # 2. /api/download MP3
            dl_mp3 = self.client.get(
                "/api/download",
                params={
                    "url": f"{self.base_url}/video_with_audio.mp4",
                    "filename": "test_audio.mp3",
                    "media_type": "audio",
                },
            )
            self.assertEqual(dl_mp3.status_code, 200)
            self.assertIn("audio/mpeg", dl_mp3.headers["content-type"])
            self.assertGreater(len(dl_mp3.content), 1000)

            # 3. /api/download image proxy
            dl_img = self.client.get(
                "/api/download",
                params={
                    "url": f"{self.base_url}/photo.jpg",
                    "filename": "test_photo.jpg",
                    "media_type": "image",
                },
            )
            self.assertEqual(dl_img.status_code, 200)
            self.assertIn("image/jpeg", dl_img.headers["content-type"])
            self.assertTrue(dl_img.content.startswith(b"\xff\xd8"))

            # 4. /api/stream 200 and 206 Partial Content
            stream_200 = self.client.get("/api/stream", params={"url": f"{self.base_url}/video_with_audio.mp4"})
            self.assertEqual(stream_200.status_code, 200)
            self.assertGreater(len(stream_200.content), 2048)

            stream_206 = self.client.get(
                "/api/stream",
                params={"url": f"{self.base_url}/video_with_audio.mp4"},
                headers={"Range": "bytes=0-1023"},
            )
            self.assertEqual(stream_206.status_code, 206)
            self.assertEqual(len(stream_206.content), 1024)
            self.assertIn("bytes 0-1023/", stream_206.headers["content-range"])

            # 5. /api/trim-download MP4 + validation
            trim_ok = self.client.get(
                "/api/trim-download",
                params={
                    "url": f"{self.base_url}/video_with_audio.mp4",
                    "start": 0.5,
                    "end": 2.0,
                    "media_type": "video",
                    "filename": "trimmed_clip.mp4",
                },
            )
            self.assertEqual(trim_ok.status_code, 200)
            self.assertIn("video/mp4", trim_ok.headers["content-type"])
            self.assertGreater(len(trim_ok.content), 2048)

            trim_bad_range = self.client.get(
                "/api/trim-download",
                params={"url": f"{self.base_url}/video_with_audio.mp4", "start": 5, "end": 5},
            )
            self.assertEqual(trim_bad_range.status_code, 400)

            trim_over_600 = self.client.get(
                "/api/trim-download",
                params={"url": f"{self.base_url}/video_with_audio.mp4", "start": 0, "end": 601},
            )
            self.assertEqual(trim_over_600.status_code, 400)

            # 6. /api/download-zip multi-item (video + image + audio) + temp cleanup
            before_zips = set(os.listdir(tempfile.gettempdir()))
            zip_resp = self.client.post(
                "/api/download-zip",
                headers={"Content-Type": "text/plain;charset=UTF-8"},
                data=json.dumps({
                    "shortcode": "TestCarousel",
                    "zip_filename": "ClipOwn_Test.zip",
                    "items": [
                        {
                            "url": f"{self.base_url}/video_silent.mp4",
                            "filename": "item_01.mp4",
                            "media_type": "video",
                            "audio_url": f"{self.base_url}/audio_only.m4a",
                            "duration": 2.0,
                        },
                        {
                            "url": f"{self.base_url}/photo.jpg",
                            "filename": "item_02.jpg",
                            "media_type": "image",
                        },
                        {
                            "url": f"{self.base_url}/audio_only.m4a",
                            "filename": "item_03.mp3",
                            "media_type": "audio",
                            "duration": 2.0,
                        },
                    ],
                }),
            )
            self.assertEqual(zip_resp.status_code, 200)
            self.assertIn("application/zip", zip_resp.headers["content-type"])
            with zipfile.ZipFile(io.BytesIO(zip_resp.content), "r") as zf:
                names = zf.namelist()
                self.assertEqual(sorted(names), ["item_01.mp4", "item_02.jpg", "item_03.mp3"])
                for n in names:
                    self.assertGreater(zf.getinfo(n).file_size, 100)

            after_zips = {
                fn for fn in os.listdir(tempfile.gettempdir())
                if fn not in before_zips and fn.startswith(("clipown_carousel_", "clipown_mux_", "clipown_audio_", "clipown_zip_item_"))
            }
            self.assertEqual(after_zips, set())

            # 7. /api/proxy-image real JPG & SVG fallback
            px_ok = self.client.get("/api/proxy-image", params={"url": f"{self.base_url}/photo.jpg"})
            self.assertEqual(px_ok.status_code, 200)
            self.assertIn("image/jpeg", px_ok.headers["content-type"])
            self.assertTrue(px_ok.content.startswith(b"\xff\xd8"))

            px_svg = self.client.get("/api/proxy-image", params={"url": f"{self.base_url}/not-found.jpg"})
            self.assertEqual(px_svg.status_code, 200)
            self.assertIn("image/svg+xml", px_svg.headers["content-type"])
            self.assertIn("<svg", px_svg.text)


class TestLargeFileStreaming(ClipOwnBackendTestBase):
    def test_serve_temp_file_over_30_mib_streams_and_cleans_up(self):
        fd, big_path = tempfile.mkstemp(prefix="clipown_big_", suffix=".mp4")
        os.close(fd)
        target_size = 30 * 1024 * 1024 + 4096
        with open(big_path, "wb") as f:
            f.seek(target_size - 1)
            f.write(b"\x01")

        # Verify HEAD path first (delete_after=False so we reuse the same file for GET)
        bg_head = app_module.BackgroundTasks()
        head_resp = app_module._serve_temp_file(
            big_path,
            media_type="video/mp4",
            background_tasks=bg_head,
            filename="big_video.mp4",
            delete_after=False,
            is_head=True,
        )
        self.assertEqual(head_resp.status_code, 200)
        self.assertEqual(head_resp.headers.get("X-File-Size"), str(target_size))
        self.assertNotEqual(head_resp.headers.get("Content-Length"), str(target_size))

        # Now verify full StreamingResponse consumption + temp file deletion
        bg_get = app_module.BackgroundTasks()
        stream_resp = app_module._serve_temp_file(
            big_path,
            media_type="video/mp4",
            background_tasks=bg_get,
            filename="big_video.mp4",
            delete_after=True,
            is_head=False,
        )
        self.assertIsInstance(stream_resp, app_module.StreamingResponse)
        self.assertEqual(stream_resp.headers.get("X-File-Size"), str(target_size))
        self.assertNotIn("content-length", {k.lower() for k in stream_resp.headers.keys()})

        async def _consume():
            total = 0
            async for chunk in stream_resp.body_iterator:
                total += len(chunk)
            return total

        streamed_bytes = asyncio.run(_consume())
        self.assertEqual(streamed_bytes, target_size)
        self.assertFalse(os.path.exists(big_path))

    def test_download_endpoint_streams_over_30_mib_with_x_file_size(self):
        fd, big_path = tempfile.mkstemp(prefix="clipown_dl_big_", suffix=".mp4")
        os.close(fd)
        target_size = 30 * 1024 * 1024 + 8192
        with open(big_path, "wb") as f:
            f.seek(target_size - 1)
            f.write(b"\x02")

        with patch.object(app_module, "is_safe_remote_url", return_value=True), \
             patch.object(app_module, "mux_video_audio", return_value=big_path):
            resp = self.client.get(
                "/api/download",
                params={
                    "url": "https://scontent.cdninstagram.com/hd.mp4",
                    "audio_url": "https://scontent.cdninstagram.com/audio.m4a",
                    "filename": "large_reel.mp4",
                    "media_type": "video",
                },
            )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.headers.get("X-File-Size"), str(target_size))
        self.assertNotIn("content-length", {k.lower() for k in resp.headers.keys()})
        self.assertEqual(len(resp.content), target_size)
        self.assertFalse(os.path.exists(big_path))


class TestSecurityControls(ClipOwnBackendTestBase):
    def test_system_diag_gated_and_redacted(self):
        with patch.dict(os.environ, {"CLIPOWN_ENABLE_DIAG": "false"}):
            r_disabled = self.client.get("/api/system-diag")
            self.assertEqual(r_disabled.status_code, 404)

        mock_cffi_resp = MagicMock()
        mock_cffi_resp.status_code = 200
        mock_cffi_resp.text = "<html></html>"
        mock_cffi_mod = MagicMock()
        mock_cffi_mod.requests.get.return_value = mock_cffi_resp

        class MockYDL:
            def __init__(self, opts):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def extract_info(self, url, download=False):
                return {"formats": []}

        original_cookie = app_module.ACTIVE_COOKIE
        app_module.ACTIVE_COOKIE = "sessionid=123456%3ASUPER_SECRET_VALUE"
        try:
            with patch.dict(os.environ, {"CLIPOWN_ENABLE_DIAG": "true"}), \
                 patch.dict(sys.modules, {"curl_cffi": mock_cffi_mod}), \
                 patch("yt_dlp.YoutubeDL", MockYDL), \
                 patch.object(app_module, "extract_instagram_media", return_value={"success": True}):
                r_enabled = self.client.get("/api/system-diag")

            self.assertEqual(r_enabled.status_code, 200)
            body = r_enabled.json()
            self.assertEqual(body["ffmpeg_bin"], "[redacted]")
            self.assertEqual(body["raw_exe"], "[redacted]")
            self.assertNotIn("SUPER_SECRET_VALUE", r_enabled.text)
        finally:
            app_module.ACTIVE_COOKIE = original_cookie

    def test_ssrf_url_and_redirect_blocking(self):
        blocked_urls = [
            "http://127.0.0.1/admin",
            "http://localhost:8080/api/health",
            "http://[::1]/",
            "http://[::ffff:127.0.0.1]/",
            "http://10.0.0.1/secret",
            "http://172.16.0.5/secret",
            "http://192.168.1.1/router",
            "http://169.254.169.254/latest/meta-data/",
            "http://metadata.google.internal/computeMetadata/v1/",
            "http://service.local/api",
            "http://backend.internal/api",
            "http://2130706433/",
            "http://0x7f000001/",
            "http://0177.0.0.1/",
            "ftp://scontent.cdninstagram.com/file.mp4",
            "https://user:pass@scontent.cdninstagram.com/file.mp4",
        ]
        for bad in blocked_urls:
            self.assertFalse(ffmpeg_module.is_safe_remote_url(bad), f"Expected blocked: {bad}")

        # DNS resolving to private IP must also be blocked
        with patch.object(
            ffmpeg_module.socket,
            "getaddrinfo",
            return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.20.30.40", 0))],
        ):
            self.assertFalse(ffmpeg_module.is_safe_remote_url("https://rebind.example.com/video.mp4"))

        # Redirect SSRF via safe_http_get must be blocked
        with patch.object(ffmpeg_module, "is_safe_remote_url", side_effect=self._allow_local_fixture_url(ffmpeg_module.is_safe_remote_url)):
            with self.assertRaises(ValueError):
                ffmpeg_module.safe_http_get(f"{self.base_url}/redirect-loopback", timeout=5)
            with self.assertRaises(ValueError):
                ffmpeg_module.safe_http_get(f"{self.base_url}/redirect-metadata", timeout=5)

    def test_ffmpeg_crlf_sanitization(self):
        dirty = "User-Agent: Mozilla/5.0\r\nX-Injected: evil\nReferer: http://127.0.0.1"
        cleaned = ffmpeg_module._sanitize_ffmpeg_headers(dirty)
        self.assertNotIn("\r", cleaned)
        self.assertNotIn("\n", cleaned)

    def test_cors_parsing_and_preflight_headers(self):
        with patch.dict(os.environ, {"CLIPOWN_ENV": "production", "CORS_ORIGINS": ""}, clear=False):
            self.assertEqual(app_module._parse_cors_origins(), [])

        with patch.dict(os.environ, {"CLIPOWN_ENV": "development", "CORS_ORIGINS": ""}, clear=False):
            dev_origins = app_module._parse_cors_origins()
            self.assertIn("http://127.0.0.1:4173", dev_origins)

        with patch.dict(
            os.environ,
            {"CLIPOWN_ENV": "production", "CORS_ORIGINS": "https://clipown.web.app/, https://clipown.firebaseapp.com"},
            clear=False,
        ):
            prod_origins = app_module._parse_cors_origins()
            self.assertEqual(prod_origins, ["https://clipown.web.app", "https://clipown.firebaseapp.com"])

        preflight = self.client.options(
            "/api/fetch-info",
            headers={
                "Origin": "http://127.0.0.1:4173",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "X-IG-Cookie",
            },
        )
        self.assertEqual(preflight.status_code, 200)
        self.assertEqual(preflight.headers.get("access-control-allow-origin"), "http://127.0.0.1:4173")
        self.assertIn("x-ig-cookie", preflight.headers.get("access-control-allow-headers", "").lower())

    def test_sanitized_errors_and_size_limits(self):
        # 1. Unexpected exception must not leak traceback or FFmpeg stderr paths
        with patch.object(app_module, "is_safe_remote_url", return_value=True), \
             patch.object(app_module, "extract_mp3_audio", side_effect=RuntimeError("SECRET_INTERNAL_STDERR /tmp/secret/path")):
            err_resp = self.client.get(
                "/api/download",
                params={"url": "https://scontent.cdninstagram.com/v.mp4", "media_type": "audio"},
            )
            self.assertEqual(err_resp.status_code, 500)
            self.assertNotIn("SECRET_INTERNAL_STDERR", err_resp.text)
            self.assertNotIn("Traceback", err_resp.text)

        # 2. > 1 MiB JSON body limit -> 413
        oversized_payload = json.dumps({"cookie": "x" * (1_048_576 + 100)})
        r_413 = self.client.post(
            "/api/settings/cookie",
            headers={"Content-Type": "application/json"},
            data=oversized_payload,
        )
        self.assertEqual(r_413.status_code, 413)

        # 3. > 16 KiB cookie limit -> 400
        oversized_cookie = "sessionid=" + ("a" * 16385)
        r_400_header = self.client.get(
            "/api/fetch-info",
            params={"url": "https://www.instagram.com/reel/Dcp3JkzJTA6/"},
            headers={"X-IG-Cookie": oversized_cookie},
        )
        self.assertEqual(r_400_header.status_code, 400)

        r_400_post = self.client.post(
            "/api/settings/cookie",
            json={"cookie": oversized_cookie},
        )
        self.assertEqual(r_400_post.status_code, 400)

    def test_ffmpeg_302_redirect_ssrf_blocked_and_probe_accuracy(self):
        p1, p2, p3 = self._patch_safe_urls()
        with p1, p2, p3:
            # 1. probe_url_has_audio accuracy on faststart, regular, and silent MP4s
            self.assertTrue(ffmpeg_module.probe_url_has_audio(f"{self.base_url}/video_faststart.mp4"))
            self.assertTrue(ffmpeg_module.probe_url_has_audio(f"{self.base_url}/video_with_audio.mp4"))
            self.assertFalse(ffmpeg_module.probe_url_has_audio(f"{self.base_url}/video_silent.mp4"))

        # 2. Allow ONLY /redir-to-internal (not /internal-secret) and verify 0 hits on /internal-secret
        redir_url = f"{self.base_url}/redir-to-internal"
        real_safe_fn = ffmpeg_module.is_safe_remote_url

        def _allow_only_redir(u: str) -> bool:
            if isinstance(u, str) and u.strip() == redir_url:
                return True
            if isinstance(u, str) and u.strip() == f"{self.base_url}/audio_only.m4a":
                return True
            return real_safe_fn(u)

        self.server.internal_secret_hits = 0
        with patch.object(ffmpeg_module, "is_safe_remote_url", side_effect=_allow_only_redir):
            self.assertFalse(ffmpeg_module.probe_url_has_audio(redir_url))
            self.assertEqual(self.server.internal_secret_hits, 0)

            with self.assertRaises(ValueError):
                ffmpeg_module.mux_video_audio(redir_url, f"{self.base_url}/audio_only.m4a")
            self.assertEqual(self.server.internal_secret_hits, 0)

            with self.assertRaises(ValueError):
                ffmpeg_module.extract_mp3_audio(redir_url)
            self.assertEqual(self.server.internal_secret_hits, 0)

    def test_trim_download_nan_inf_negative_offset_and_case_insensitive_media_type(self):
        p1, p2, p3 = self._patch_safe_urls()
        with p1, p2, p3:
            for bad_params in [
                {"url": f"{self.base_url}/video_with_audio.mp4", "start": "0", "end": "nan"},
                {"url": f"{self.base_url}/video_with_audio.mp4", "start": "nan", "end": "2"},
                {"url": f"{self.base_url}/video_with_audio.mp4", "start": "inf", "end": "2"},
                {"url": f"{self.base_url}/video_with_audio.mp4", "start": "0", "end": "2", "audio_start_offset": "nan"},
                {"url": f"{self.base_url}/video_with_audio.mp4", "start": "1", "end": "2", "audio_start_offset": "-50"},
            ]:
                resp = self.client.get("/api/trim-download", params=bad_params)
                self.assertEqual(resp.status_code, 400, f"Expected 400 for {bad_params}, got {resp.status_code}")

            # Case-insensitive media_type=VIDEO must produce a valid MP4 matching Content-Type: video/mp4
            vid_upper = self.client.get(
                "/api/trim-download",
                params={
                    "url": f"{self.base_url}/video_with_audio.mp4",
                    "start": 0,
                    "end": 2,
                    "media_type": "VIDEO",
                    "filename": "upper_test.mp4",
                },
            )
            self.assertEqual(vid_upper.status_code, 200)
            self.assertIn("video/mp4", vid_upper.headers["content-type"])
            self.assertFalse(vid_upper.content.startswith(b"ID3"))
            self.assertIn(b"ftyp", vid_upper.content[:64])

            # Direct trimmer.trim_media defensive checks
            with self.assertRaises(ValueError):
                trimmer_module.trim_media(f"{self.base_url}/video_with_audio.mp4", float("nan"), 2.0)
            with self.assertRaises(ValueError):
                trimmer_module.trim_media(f"{self.base_url}/video_with_audio.mp4", 0.0, 2.0, audio_start_offset=-5.0)
            upper_out = trimmer_module.trim_media(
                f"{self.base_url}/video_with_audio.mp4",
                0.5,
                2.0,
                media_type="VIDEO",
            )
            try:
                self.assertTrue(upper_out.endswith(".mp4"))
                self.assertGreater(os.path.getsize(upper_out), 2048)
            finally:
                app_module.safe_remove_file(upper_out)

    def test_netscape_cookie_newline_injection_blocked(self):
        malicious_cookie = "sessionid=12345678:abc\n.evil.com\tTRUE\t/\tTRUE\t2147483647\tsessionid\tpwned"
        self.assertEqual(extractor_module._parse_cookie_dict(malicious_cookie), {})
        self.assertFalse(extractor_module.is_valid_instagram_cookie(malicious_cookie))
        netscape_out = extractor_module.convert_to_netscape_content(malicious_cookie)
        self.assertNotIn(".evil.com", netscape_out)

        # Also reject CR/TAB/NUL injection and non-Instagram Netscape lines
        for bad in (
            "sessionid=12345678:abc\r\n.evil.com\tTRUE\t/\tTRUE\t2147483647\tsessionid\tpwned",
            "sessionid=12345678:abc\tbad",
            "sessionid=12345678:abc\x00evil",
            "# Netscape HTTP Cookie File\n.evil.com\tTRUE\t/\tTRUE\t2147483647\tsessionid\t12345678:pwned",
        ):
            self.assertFalse(extractor_module.is_valid_instagram_cookie(bad))
            self.assertNotIn(".evil.com", extractor_module.convert_to_netscape_content(bad))

        # Valid cookie still produces proper .instagram.com Netscape lines
        valid_out = extractor_module.convert_to_netscape_content("sessionid=12345678%3Atoken99; csrftoken=csrf123")
        self.assertIn(".instagram.com\tTRUE\t/\tTRUE\t2147483647\tsessionid\t12345678%3Atoken99", valid_out)
        self.assertIn("ds_user_id\t12345678", valid_out)

    def test_proxy_image_content_type_filtering_and_nosniff(self):
        p1, p2, p3 = self._patch_safe_urls()
        with p1, p2, p3:
            ok_img = self.client.get("/api/proxy-image", params={"url": f"{self.base_url}/photo.jpg"})
            self.assertEqual(ok_img.status_code, 200)
            self.assertEqual(ok_img.headers.get("content-type"), "image/jpeg")
            self.assertEqual(ok_img.headers.get("x-content-type-options"), "nosniff")
            self.assertTrue(ok_img.content.startswith(b"\xff\xd8"))

            html_resp = self.client.get("/api/proxy-image", params={"url": f"{self.base_url}/html-page.html"})
            self.assertEqual(html_resp.status_code, 200)
            self.assertIn("image/svg+xml", html_resp.headers.get("content-type", ""))
            self.assertEqual(html_resp.headers.get("x-content-type-options"), "nosniff")
            self.assertNotIn("<html", html_resp.text.lower())
            self.assertIn("<svg", html_resp.text)

            svg_resp = self.client.get("/api/proxy-image", params={"url": f"{self.base_url}/evil.svg"})
            self.assertEqual(svg_resp.status_code, 200)
            self.assertIn("image/svg+xml", svg_resp.headers.get("content-type", ""))
            self.assertEqual(svg_resp.headers.get("x-content-type-options"), "nosniff")
            self.assertNotIn("<script", svg_resp.text.lower())
            self.assertIn("<svg", svg_resp.text)


if __name__ == "__main__":
    unittest.main(verbosity=2)
