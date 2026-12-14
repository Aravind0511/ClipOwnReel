"""
ClipOwn Platform Detection & Music Compliance Tests
"""

import os
import sys
import unittest

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
for p in (BACKEND_DIR, TESTS_DIR):
    if p not in sys.path:
        sys.path.insert(0, p)

import app as app_module
from test_clipown_backend import _ASGITestClient as TestClient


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

    def test_reject_unsupported_and_youtube_urls(self):
        bad_urls = [
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtu.be/dQw4w9WgXcQ",
            "https://instagram.com.evil.example/reel/abc/",
            "https://user:pass@www.instagram.com/reel/abc/",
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

    def test_youtube_endpoints_removed_and_music_stream_disabled(self):
        self.assertEqual(self.client.get("/api/youtube/status").status_code, 404)
        self.assertEqual(self.client.get("/api/music/stream", params={"video_id": "dQw4w9WgXcQ"}).status_code, 410)


if __name__ == "__main__":
    unittest.main(verbosity=2)
