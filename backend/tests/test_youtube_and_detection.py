"""
ClipOwn Multi-Product Platform Tests
Covers URL detection, lookalike-domain rejection, YouTube Data API v3 service,
FFmpeg local authorized media trimming, and Music compliance.
"""

import os
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
if TESTS_DIR not in sys.path:
    sys.path.insert(0, TESTS_DIR)
import app as app_module
from ffmpeg_utils import ensure_ffmpeg
from services.youtube_service import _metadata_cache
from test_clipown_backend import _ASGITestClient as TestClient


def _build_multipart(fields: dict, file_field: str, filename: str, content: bytes, content_type: str):
    boundary = "----ClipOwnTestBoundary7d9f2a"
    parts = []
    for k, v in fields.items():
        parts.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{k}"\r\n\r\n'
            f"{v}\r\n".encode("utf-8")
        )
    parts.append(
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'
            f"Content-Type: {content_type}\r\n\r\n"
        ).encode("utf-8")
        + content
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(parts)
    headers = {"Content-Type": f"multipart/form-data; boundary={boundary}"}
    return body, headers


class TestPlatformDetection(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app_module.app)

    def test_detect_instagram_urls(self):
        cases = [
            ("https://www.instagram.com/reel/C8xSample12/", "instagram", "instagram_reel", "/reels"),
            ("https://instagram.com/p/C8xPost1234/", "instagram", "instagram_post", "/reels"),
            ("instagram.com/tv/C8xTv12345/", "instagram", "instagram_igtv", "/reels"),
        ]
        for url, plat, ctype, route in cases:
            res = self.client.get("/api/detect-url", params={"url": url})
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertTrue(data["valid"], msg=f"Expected valid for {url}: {data}")
            self.assertEqual(data["platform"], plat)
            self.assertEqual(data["content_type"], ctype)
            self.assertEqual(data["route"], route)

    def test_detect_youtube_urls(self):
        vid = "dQw4w9WgXcQ"
        cases = [
            (f"https://www.youtube.com/watch?v={vid}", "youtube_video"),
            (f"https://youtu.be/{vid}", "youtube_video"),
            (f"https://www.youtube.com/shorts/{vid}", "youtube_shorts"),
            (f"https://www.youtube.com/live/{vid}", "youtube_live"),
            (f"https://www.youtube.com/embed/{vid}", "youtube_embed"),
        ]
        for url, ctype in cases:
            res = self.client.get("/api/detect-url", params={"url": url})
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertTrue(data["valid"], msg=f"Expected valid for {url}: {data}")
            self.assertEqual(data["platform"], "youtube")
            self.assertEqual(data["content_type"], ctype)
            self.assertEqual(data["route"], "/youtube")
            self.assertEqual(data["video_id"], vid)

    def test_reject_lookalike_and_malicious_urls(self):
        bad_urls = [
            "https://instagram.com.evil.example/reel/abc/",
            "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
            "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ",
            "javascript:alert(1)",
            "https://example.com/some-random-page",
        ]
        for url in bad_urls:
            res = self.client.get("/api/detect-url", params={"url": url})
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertFalse(data["valid"], msg=f"Expected invalid for {url}: {data}")

    def test_detect_search_phrase(self):
        res = self.client.post("/api/detect-url", json={"input": "Anirudh Tamil hits"})
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["valid"])
        self.assertTrue(data["is_search"])
        self.assertEqual(data["route"], "/music")


class TestYouTubeEndpoints(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app_module.app)
        _metadata_cache.clear()

    def test_youtube_status_and_unconfigured_fallback(self):
        with patch.dict(os.environ, {"YOUTUBE_API_KEY": ""}, clear=False):
            st = self.client.get("/api/youtube/status")
            self.assertEqual(st.status_code, 200)
            self.assertFalse(st.json()["api_configured"])
            self.assertFalse(st.json()["youtube_download_supported"])

            info = self.client.get("/api/youtube/info", params={"url": "https://youtu.be/dQw4w9WgXcQ"})
            self.assertEqual(info.status_code, 200)
            body = info.json()
            self.assertEqual(body["video_id"], "dQw4w9WgXcQ")
            self.assertFalse(body["api_configured"])
            self.assertFalse(body["download_allowed"])
            self.assertEqual(body["embed_url"], "https://www.youtube.com/embed/dQw4w9WgXcQ")

    def test_youtube_info_with_mocked_api_and_cache(self):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "items": [{
                "snippet": {
                    "title": "Sample Official Video",
                    "channelTitle": "Official Channel",
                    "description": "Test description",
                    "publishedAt": "2026-01-01T00:00:00Z",
                    "thumbnails": {"high": {"url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"}},
                },
                "contentDetails": {"duration": "PT3M33S"},
                "status": {"embeddable": True, "privacyStatus": "public"},
            }]
        }

        with patch.dict(os.environ, {"YOUTUBE_API_KEY": "test_key_only"}, clear=False), \
             patch("services.youtube_service.requests.get", return_value=mock_resp) as mock_get:
            r1 = self.client.get("/api/youtube/info", params={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"})
            self.assertEqual(r1.status_code, 200)
            d1 = r1.json()
            self.assertTrue(d1["api_configured"])
            self.assertEqual(d1["title"], "Sample Official Video")
            self.assertEqual(d1["duration_formatted"], "3:33")
            self.assertFalse(d1["cached"])

            # Second call hits cache
            r2 = self.client.get("/api/youtube/info", params={"url": "https://youtu.be/dQw4w9WgXcQ"})
            self.assertEqual(r2.status_code, 200)
            self.assertTrue(r2.json()["cached"])
            self.assertEqual(mock_get.call_count, 1)

    def test_youtube_info_quota_and_not_found(self):
        quota_resp = MagicMock()
        quota_resp.status_code = 429
        quota_resp.json.return_value = {"error": {"errors": [{"reason": "quotaExceeded"}]}}

        with patch.dict(os.environ, {"YOUTUBE_API_KEY": "test_key_only"}, clear=False), \
             patch("services.youtube_service.requests.get", return_value=quota_resp):
            r = self.client.get("/api/youtube/info", params={"url": "dQw4w9WgXcQ"})
            self.assertEqual(r.status_code, 429)

        empty_resp = MagicMock()
        empty_resp.status_code = 200
        empty_resp.json.return_value = {"items": []}
        with patch.dict(os.environ, {"YOUTUBE_API_KEY": "test_key_only"}, clear=False), \
             patch("services.youtube_service.requests.get", return_value=empty_resp):
            r = self.client.get("/api/youtube/info", params={"url": "dQw4w9WgXcQ"})
            self.assertEqual(r.status_code, 404)

    def test_local_authorized_media_trim_upload(self):
        ffmpeg_bin = ensure_ffmpeg()
        self.assertTrue(os.path.exists(ffmpeg_bin))

        with tempfile.TemporaryDirectory() as tmpdir:
            sample_mp4 = os.path.join(tmpdir, "sample.mp4")
            cmd = [
                ffmpeg_bin, "-y",
                "-f", "lavfi", "-i", "testsrc=duration=3:size=160x120:rate=15",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
                "-c:v", "libx264", "-c:a", "aac", "-shortest", sample_mp4,
            ]
            subprocess.run(cmd, check=True, capture_output=True)

            with open(sample_mp4, "rb") as f:
                raw_mp4 = f.read()

            body, hdrs = _build_multipart(
                {"start_time": "0.5", "end_time": "2.0", "output_format": "mp4"},
                "file", "sample.mp4", raw_mp4, "video/mp4",
            )
            res = self.client.post("/api/youtube/trim-upload", data=body, headers=hdrs)
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.headers.get("content-type"), "video/mp4")
            self.assertGreater(len(res.content), 1000)

            body_mp3, hdrs_mp3 = _build_multipart(
                {"start_time": "0", "end_time": "1.5", "output_format": "mp3"},
                "file", "sample.mp4", raw_mp4, "video/mp4",
            )
            res_mp3 = self.client.post("/api/youtube/trim-upload", data=body_mp3, headers=hdrs_mp3)
            self.assertEqual(res_mp3.status_code, 200)
            self.assertEqual(res_mp3.headers.get("content-type"), "audio/mpeg")
            self.assertGreater(len(res_mp3.content), 500)

            # Unsupported extension rejected
            bad_body, bad_hdrs = _build_multipart(
                {"start_time": "0", "end_time": "1", "output_format": "mp4"},
                "file", "evil.exe", b"notmedia", "application/octet-stream",
            )
            bad_res = self.client.post("/api/youtube/trim-upload", data=bad_body, headers=bad_hdrs)
            self.assertEqual(bad_res.status_code, 400)

    def test_music_stream_extraction_disabled(self):
        res = self.client.get("/api/music/stream", params={"video_id": "dQw4w9WgXcQ"})
        self.assertEqual(res.status_code, 410)


if __name__ == "__main__":
    unittest.main(verbosity=2)
