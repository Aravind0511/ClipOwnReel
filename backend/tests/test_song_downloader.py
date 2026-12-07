import asyncio
import io
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi import HTTPException, UploadFile
from starlette.requests import Request
from fastapi import BackgroundTasks

import app as app_module
from ffmpeg_utils import ensure_ffmpeg
from song_service import (
    InstagramUrlClassifier,
    AudioFilenameService,
    AudioProcessingService,
)


def _generate_test_wav(duration_sec: float = 3.0) -> str:
    ffmpeg_exe = ensure_ffmpeg()
    out_path = os.path.join(tempfile.gettempdir(), f"clipown_test_sine_{os.getpid()}.wav")
    cmd = [
        ffmpeg_exe, "-y", "-f", "lavfi",
        "-i", f"sine=frequency=440:duration={duration_sec}",
        out_path,
    ]
    subprocess.run(cmd, check=True, capture_output=True, timeout=15)
    return out_path


def _make_request(headers=None) -> Request:
    raw_headers = []
    if headers:
        for k, v in headers.items():
            raw_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": raw_headers,
        "client": ("127.0.0.1", 12345),
    }
    return Request(scope)


class TestSongDownloader(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.test_wav = _generate_test_wav(3.0)

    @classmethod
    def tearDownClass(cls):
        if os.path.exists(cls.test_wav):
            os.remove(cls.test_wav)

    def test_url_classifier_distinguishes_reel_song_and_invalid(self):
        reel = InstagramUrlClassifier.classify("https://www.instagram.com/reel/DbUlcPTTb-l/?igsh=abc")
        self.assertTrue(reel["valid"])
        self.assertEqual(reel["url_type"], "reel_media")

        song = InstagramUrlClassifier.classify("https://www.instagram.com/reels/audio/1234567890/")
        self.assertTrue(song["valid"])
        self.assertEqual(song["url_type"], "song_audio")
        self.assertEqual(song["audio_id"], "1234567890")

        music = InstagramUrlClassifier.classify("instagram.com/music/987654321")
        self.assertTrue(music["valid"])
        self.assertEqual(music["url_type"], "song_audio")

        unsupported = InstagramUrlClassifier.classify("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        self.assertFalse(unsupported["valid"])
        self.assertEqual(unsupported["url_type"], "unsupported")

        ssrf = InstagramUrlClassifier.classify("http://127.0.0.1:8080/reels/audio/123")
        self.assertFalse(ssrf["valid"])
        self.assertEqual(ssrf["url_type"], "invalid")

    def test_filename_service_patterns_and_sanitization(self):
        self.assertEqual(AudioFilenameService.build_filename("Perfect", trimmed=False), "Perfect_ClipOwn.mp3")
        self.assertEqual(
            AudioFilenameService.build_filename("Until I Found You", trimmed=False),
            "Until_I_Found_You_ClipOwn.mp3",
        )
        self.assertEqual(
            AudioFilenameService.build_filename("Perfect", trimmed=True),
            "Perfect_Trimmed_ClipOwn.mp3",
        )
        self.assertEqual(
            AudioFilenameService.build_filename("Until I Found You", trimmed=True),
            "Until_I_Found_You_Trimmed_ClipOwn.mp3",
        )
        self.assertEqual(AudioFilenameService.build_filename("", trimmed=False), "ClipOwn_Song.mp3")
        self.assertEqual(AudioFilenameService.build_filename("../../../etc/passwd", trimmed=False), "etcpasswd_ClipOwn.mp3")

    def test_song_info_endpoint_returns_restricted_notice(self):
        req = _make_request()
        data = asyncio.run(
            app_module.get_song_info(req, url="https://www.instagram.com/reels/audio/555123456/")
        )
        self.assertEqual(data["status"], "restricted_or_unavailable")
        self.assertTrue(data["can_upload_authorized_file"])
        self.assertEqual(data["audio_id"], "555123456")

    def test_upload_stream_trim_and_download_real_audio(self):
        with open(self.test_wav, "rb") as f:
            raw = f.read()
        upload = UploadFile(file=io.BytesIO(raw), filename="Until I Found You.wav")
        up_data = asyncio.run(app_module.upload_authorized_song(_make_request(), file=upload))
        self.assertEqual(up_data["status"], "ready")
        token = up_data["token"]
        self.assertGreaterEqual(up_data["duration"], 2.8)

        # Stream with Range
        stream_res = asyncio.run(
            app_module.stream_authorized_song(token, _make_request({"Range": "bytes=0-1023"}))
        )
        self.assertEqual(stream_res.status_code, 206)

        # Full download
        bg_full = BackgroundTasks()
        full_res = asyncio.run(
            app_module.download_authorized_song(
                token=token,
                background_tasks=bg_full,
                request=_make_request(),
                start=None,
                end=None,
                title="Until I Found You",
            )
        )
        self.assertEqual(full_res.media_type, "audio/mpeg")
        self.assertIn("Until_I_Found_You_ClipOwn.mp3", full_res.headers["content-disposition"])
        self.assertTrue(os.path.exists(full_res.path))
        self.assertGreater(os.path.getsize(full_res.path), 1000)

        # Trimmed download (0.5s to 2.0s -> ~1.5s)
        bg_trim = BackgroundTasks()
        trim_res = asyncio.run(
            app_module.download_authorized_song(
                token=token,
                background_tasks=bg_trim,
                request=_make_request(),
                start=0.5,
                end=2.0,
                title="Until I Found You",
            )
        )
        self.assertEqual(trim_res.media_type, "audio/mpeg")
        self.assertIn("Until_I_Found_You_Trimmed_ClipOwn.mp3", trim_res.headers["content-disposition"])
        probed = AudioProcessingService.probe_audio_file(trim_res.path)
        self.assertTrue(probed["has_audio"])
        self.assertAlmostEqual(probed["duration"], 1.5, delta=0.25)

        # Cleanup generated temp files
        for p in (full_res.path, trim_res.path):
            if os.path.exists(p):
                os.remove(p)

        # Invalid trim range
        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(
                app_module.download_authorized_song(
                    token=token,
                    background_tasks=BackgroundTasks(),
                    request=_make_request(),
                    start=2.5,
                    end=1.0,
                    title="Until I Found You",
                )
            )
        self.assertEqual(ctx.exception.status_code, 400)

    def test_upload_rejects_unsupported_extension(self):
        upload = UploadFile(file=io.BytesIO(b"MZ12345"), filename="malware.exe")
        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(app_module.upload_authorized_song(_make_request(), file=upload))
        self.assertEqual(ctx.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
