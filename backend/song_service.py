"""
ClipOwn Instagram Song & Authorized Audio Downloader Services.

Provides modular services for:
- InstagramUrlClassifier: Distinguishes Reel/Post/Story URLs, Song/Audio attribution URLs, and unsupported URLs.
- AudioFilenameService: Sanitizes song titles and builds `Song_Name_ClipOwn.mp3` / `Song_Name_Trimmed_ClipOwn.mp3`.
- TemporaryFileCleanupService: Tracks and cleans up temporary uploaded/processed audio files.
- AudioProcessingService & AudioTrimmingService: Probes, validates, trims, and encodes authorized audio to MP3 via FFmpeg.
- AuthorizedAudioSourceService: Handles user-uploaded authorized audio/video files with strict MIME, size, and content validation.
- InstagramSongMetadataService: Safely inspects Instagram song/audio attribution links without bypassing DRM or access controls.
"""

import json
import logging
import os
import re
import subprocess
import tempfile
import threading
import time
import uuid
from typing import Dict, Optional, Tuple
from urllib.parse import urlparse, urlunparse

from ffmpeg_utils import ensure_ffmpeg, is_safe_remote_url

logger = logging.getLogger("clipown.song")

# Allowed Instagram hostnames
_INSTAGRAM_HOSTS = {
    "instagram.com",
    "www.instagram.com",
    "m.instagram.com",
    "instagr.am",
    "www.instagr.am",
}

# Reel / Post / Story / TV path prefixes
_REEL_MEDIA_PATTERN = re.compile(
    r"^/(?:reel|reels|p|tv|stories)(?:/[^/]+)?/?", re.IGNORECASE
)

# Instagram song / audio attribution URL patterns
# e.g. /reels/audio/123456789/, /audio/123456789/, /music/123456789/
_SONG_AUDIO_PATTERN = re.compile(
    r"^/(?:reels/audio|audio|music)/([A-Za-z0-9_.-]+)/?", re.IGNORECASE
)

# Max upload size: 100 MB
MAX_AUDIO_UPLOAD_BYTES = 100 * 1024 * 1024
# Processing timeout for FFmpeg operations (seconds)
FFMPEG_AUDIO_TIMEOUT = 120
# Session TTL for uploaded authorized audio files (30 minutes)
SONG_SESSION_TTL_SECONDS = 1800

ALLOWED_AUDIO_EXTENSIONS = {
    ".mp3", ".m4a", ".aac", ".wav", ".ogg", ".opus", ".flac", ".webm", ".mp4", ".mov"
}

ALLOWED_AUDIO_MIME_PREFIXES = (
    "audio/",
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "application/ogg",
)

# In-memory session store for uploaded/authorized audio
_SONG_SESSIONS: Dict[str, dict] = {}
_SESSION_LOCK = threading.Lock()


class InstagramUrlClassifier:
    """Classifies Instagram URLs into reel_media, song_audio, or unsupported."""

    @staticmethod
    def normalize_url(raw_url: str) -> str:
        if not raw_url or not isinstance(raw_url, str):
            return ""
        url = raw_url.strip()
        if not url:
            return ""
        if not url.startswith(("http://", "https://")):
            if url.startswith(("instagram.com", "www.instagram.com", "m.instagram.com", "instagr.am")):
                url = "https://" + url
        try:
            parsed = urlparse(url)
        except Exception:
            return ""
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            return ""
        # Strip tracking query params like igsh, igshid, utm_*
        clean_path = parsed.path or "/"
        normalized = urlunparse((
            "https",
            parsed.netloc.lower(),
            clean_path,
            "",
            "",
            "",
        ))
        return normalized

    @classmethod
    def classify(cls, raw_url: str) -> dict:
        """
        Returns:
            {
                "valid": bool,
                "url_type": "reel_media" | "song_audio" | "unsupported" | "invalid",
                "normalized_url": str,
                "audio_id": str | None,
                "reason": str | None,
            }
        """
        normalized = cls.normalize_url(raw_url)
        if not normalized:
            return {
                "valid": False,
                "url_type": "invalid",
                "normalized_url": "",
                "audio_id": None,
                "reason": "Please enter a valid Instagram URL.",
            }

        if not is_safe_remote_url(normalized):
            return {
                "valid": False,
                "url_type": "invalid",
                "normalized_url": normalized,
                "audio_id": None,
                "reason": "URL is not permitted or points to a restricted network address.",
            }

        parsed = urlparse(normalized)
        host = parsed.netloc.lower().split(":")[0]
        if host not in _INSTAGRAM_HOSTS:
            return {
                "valid": False,
                "url_type": "unsupported",
                "normalized_url": normalized,
                "audio_id": None,
                "reason": "Only Instagram URLs (instagram.com) are supported.",
            }

        path = parsed.path or "/"

        # Check song/audio attribution URLs first (because /reels/audio/... starts with /reels)
        song_match = _SONG_AUDIO_PATTERN.match(path)
        if song_match:
            audio_id = song_match.group(1)
            return {
                "valid": True,
                "url_type": "song_audio",
                "normalized_url": normalized,
                "audio_id": audio_id,
                "reason": None,
            }

        # Check standard Reel / Post / TV / Stories URLs
        if _REEL_MEDIA_PATTERN.match(path):
            return {
                "valid": True,
                "url_type": "reel_media",
                "normalized_url": normalized,
                "audio_id": None,
                "reason": None,
            }

        return {
            "valid": False,
            "url_type": "unsupported",
            "normalized_url": normalized,
            "audio_id": None,
            "reason": "This Instagram URL does not point to a supported Reel, Post, or Song/Audio page.",
        }


class AudioFilenameService:
    """Generates clean, safe, predictable MP3 filenames for ClipOwn Song Downloader."""

    _INVALID_CHARS_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
    _WHITESPACE_RE = re.compile(r"[\s]+")
    _MULTI_UNDERSCORE_RE = re.compile(r"_+")

    @classmethod
    def sanitize_title(cls, title: Optional[str], fallback: str = "ClipOwn_Song") -> str:
        if not title or not isinstance(title, str):
            return fallback
        # Strip path separators and control/invalid filesystem characters
        cleaned = cls._INVALID_CHARS_RE.sub("", title.strip())
        cleaned = cleaned.replace("..", "")
        cleaned = cls._WHITESPACE_RE.sub("_", cleaned)
        cleaned = cls._MULTI_UNDERSCORE_RE.sub("_", cleaned).strip("_.")
        if not cleaned:
            return fallback
        # Keep filename length reasonable across OSes
        if len(cleaned) > 120:
            cleaned = cleaned[:120].rstrip("_.")
        return cleaned or fallback

    @classmethod
    def build_filename(cls, title: Optional[str], trimmed: bool = False) -> str:
        safe_title = cls.sanitize_title(title, fallback="ClipOwn_Song")
        if safe_title == "ClipOwn_Song":
            return "ClipOwn_Song_Trimmed.mp3" if trimmed else "ClipOwn_Song.mp3"
        suffix = "_Trimmed_ClipOwn.mp3" if trimmed else "_ClipOwn.mp3"
        return f"{safe_title}{suffix}"


class TemporaryFileCleanupService:
    """Manages temporary audio files and expired song sessions."""

    @staticmethod
    def safe_remove(path: Optional[str]):
        if path and isinstance(path, str):
            try:
                if os.path.exists(path):
                    os.remove(path)
            except OSError:
                pass

    @classmethod
    def cleanup_expired_sessions(cls):
        now = time.time()
        expired_tokens = []
        with _SESSION_LOCK:
            for token, sess in _SONG_SESSIONS.items():
                if now - sess.get("created_at", 0) > SONG_SESSION_TTL_SECONDS:
                    expired_tokens.append(token)
            for token in expired_tokens:
                sess = _SONG_SESSIONS.pop(token, None)
                if sess:
                    cls.safe_remove(sess.get("file_path"))
                    cls.safe_remove(sess.get("artwork_path"))


class AudioProcessingService:
    """Probes, validates, trims, and converts authorized audio files using FFmpeg."""

    @staticmethod
    def _ffprobe_path() -> Optional[str]:
        ffmpeg_exe = ensure_ffmpeg()
        if not ffmpeg_exe:
            return None
        base_dir = os.path.dirname(ffmpeg_exe)
        for candidate in ("ffprobe.exe", "ffprobe"):
            p = os.path.join(base_dir, candidate)
            if os.path.exists(p):
                return p
        return None

    @classmethod
    def probe_audio_file(cls, file_path: str) -> dict:
        """
        Inspects an audio/video file using ffprobe (or ffmpeg fallback) to verify
        it contains a valid audio stream and extract real metadata.
        """
        if not os.path.exists(file_path):
            raise ValueError("Audio file not found.")

        ffmpeg_exe = ensure_ffmpeg()
        ffprobe_exe = cls._ffprobe_path()

        duration = 0.0
        codec = None
        bitrate = None
        sample_rate = None
        channels = None
        title = None
        artist = None
        album = None
        has_audio = False
        has_artwork = False

        if ffprobe_exe:
            cmd = [
                ffprobe_exe,
                "-v", "quiet",
                "-print_format", "json",
                "-show_format",
                "-show_streams",
                file_path,
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=20)
            if proc.returncode == 0 and proc.stdout:
                data = json.loads(proc.stdout)
                fmt = data.get("format", {})
                tags = fmt.get("tags", {}) or {}
                # Case-insensitive tag lookup
                tag_map = {str(k).lower(): str(v).strip() for k, v in tags.items() if v}
                title = tag_map.get("title") or None
                artist = tag_map.get("artist") or tag_map.get("album_artist") or None
                album = tag_map.get("album") or None

                try:
                    duration = float(fmt.get("duration") or 0.0)
                except (TypeError, ValueError):
                    duration = 0.0

                try:
                    br = int(fmt.get("bit_rate") or 0)
                    if br > 0:
                        bitrate = round(br / 1000)
                except (TypeError, ValueError):
                    bitrate = None

                for stream in data.get("streams", []):
                    stype = stream.get("codec_type")
                    if stype == "audio" and not has_audio:
                        has_audio = True
                        codec = stream.get("codec_name")
                        if not bitrate and stream.get("bit_rate"):
                            try:
                                bitrate = round(int(stream["bit_rate"]) / 1000)
                            except (TypeError, ValueError):
                                pass
                        if stream.get("sample_rate"):
                            try:
                                sample_rate = int(stream["sample_rate"])
                            except (TypeError, ValueError):
                                pass
                        channels = stream.get("channels")
                    elif stype == "video":
                        disp = stream.get("disposition", {})
                        if disp.get("attached_pic") == 1:
                            has_artwork = True
        else:
            # Fallback using ffmpeg -i
            cmd = [ffmpeg_exe, "-hide_banner", "-i", file_path]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=20)
            stderr = proc.stderr or ""
            if "Audio:" in stderr:
                has_audio = True
                m_codec = re.search(r"Audio:\s*([a-zA-Z0-9_]+)", stderr)
                if m_codec:
                    codec = m_codec.group(1)
            m_dur = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", stderr)
            if m_dur:
                h, m, s = float(m_dur.group(1)), float(m_dur.group(2)), float(m_dur.group(3))
                duration = h * 3600 + m * 60 + s
            m_br = re.search(r"bitrate:\s*(\d+)\s*kb/s", stderr)
            if m_br:
                bitrate = int(m_br.group(1))

        if not has_audio:
            raise ValueError("The supplied file does not contain a valid audio stream.")

        return {
            "has_audio": True,
            "duration": round(duration, 3) if duration > 0 else 0.0,
            "codec": codec,
            "bitrate_kbps": bitrate,
            "sample_rate": sample_rate,
            "channels": channels,
            "title": title,
            "artist": artist,
            "album": album,
            "has_artwork": has_artwork,
        }

    @staticmethod
    def extract_embedded_artwork(file_path: str) -> Optional[str]:
        """Extracts embedded cover art to a temporary JPEG file if present."""
        ffmpeg_exe = ensure_ffmpeg()
        out_art = os.path.join(tempfile.gettempdir(), f"clipown_art_{uuid.uuid4().hex[:10]}.jpg")
        cmd = [
            ffmpeg_exe,
            "-y",
            "-i", file_path,
            "-an",
            "-vcodec", "mjpeg",
            "-frames:v", "1",
            out_art,
        ]
        try:
            proc = subprocess.run(cmd, capture_output=True, timeout=15)
            if proc.returncode == 0 and os.path.exists(out_art) and os.path.getsize(out_art) > 100:
                return out_art
        except Exception:
            pass
        TemporaryFileCleanupService.safe_remove(out_art)
        return None

    @staticmethod
    def process_song_to_mp3(
        source_path: str,
        start_time: Optional[float] = None,
        end_time: Optional[float] = None,
        source_codec: Optional[str] = None,
        source_bitrate_kbps: Optional[int] = None,
    ) -> str:
        """
        Produces an MP3 file from an authorized source audio file.
        - If untrimmed and already MP3, copies stream without unnecessary transcoding.
        - Otherwise encodes to MP3 preserving quality (up to 320 kbps, without inflating claims).
        """
        if not os.path.exists(source_path):
            raise FileNotFoundError("Source audio file no longer exists.")

        ffmpeg_exe = ensure_ffmpeg()
        out_path = os.path.join(tempfile.gettempdir(), f"clipown_song_{uuid.uuid4().hex[:10]}.mp3")

        is_trimmed = (start_time is not None and start_time > 0) or (end_time is not None)
        cmd = [ffmpeg_exe, "-y", "-hide_banner", "-loglevel", "error"]

        if start_time is not None and start_time > 0:
            cmd.extend(["-ss", f"{start_time:.3f}"])

        cmd.extend(["-i", source_path])

        if end_time is not None:
            start_val = start_time if (start_time is not None and start_time > 0) else 0.0
            dur = end_time - start_val
            if dur <= 0.1:
                raise ValueError("Trimmed duration must be greater than 0.1 seconds.")
            cmd.extend(["-t", f"{dur:.3f}"])

        cmd.append("-vn")

        # Avoid unnecessary transcoding if source is already MP3 and not trimmed
        if not is_trimmed and source_codec and source_codec.lower() == "mp3":
            cmd.extend(["-c:a", "copy"])
        else:
            # Preserve quality up to 320k without upscaling low-bitrate sources unnecessarily
            target_kbps = 192
            if source_bitrate_kbps and source_bitrate_kbps >= 256:
                target_kbps = 320
            elif source_bitrate_kbps and source_bitrate_kbps <= 128:
                target_kbps = 128
            cmd.extend(["-c:a", "libmp3lame", "-b:a", f"{target_kbps}k"])

        cmd.append(out_path)

        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=FFMPEG_AUDIO_TIMEOUT)
        if proc.returncode != 0 or not os.path.exists(out_path) or os.path.getsize(out_path) < 128:
            TemporaryFileCleanupService.safe_remove(out_path)
            raise RuntimeError("Failed to process audio file into MP3.")

        return out_path


class AuthorizedAudioSourceService:
    """Manages user-uploaded authorized audio/video files for ClipOwn Song Downloader."""

    @classmethod
    def store_uploaded_audio(
        cls,
        raw_bytes: bytes,
        original_filename: str,
        content_type: Optional[str] = None,
    ) -> dict:
        TemporaryFileCleanupService.cleanup_expired_sessions()

        if not raw_bytes:
            raise ValueError("Uploaded file is empty.")
        if len(raw_bytes) > MAX_AUDIO_UPLOAD_BYTES:
            raise ValueError("File exceeds the 100 MB maximum size limit.")

        ext = os.path.splitext(original_filename or "")[1].lower()
        if ext not in ALLOWED_AUDIO_EXTENSIONS:
            raise ValueError(
                "Unsupported file format. Please upload MP3, M4A, WAV, OGG, AAC, FLAC, MP4, or WebM."
            )

        if content_type and not any(content_type.lower().startswith(p) for p in ALLOWED_AUDIO_MIME_PREFIXES):
            # Allow application/octet-stream only if extension is valid, reject obvious non-media types
            if content_type.lower() != "application/octet-stream":
                raise ValueError(f"Unsupported MIME type: {content_type}")

        token = uuid.uuid4().hex
        temp_path = os.path.join(tempfile.gettempdir(), f"clipown_src_{token}{ext}")
        with open(temp_path, "wb") as f:
            f.write(raw_bytes)

        try:
            meta = AudioProcessingService.probe_audio_file(temp_path)
        except Exception:
            TemporaryFileCleanupService.safe_remove(temp_path)
            raise

        artwork_path = None
        if meta.get("has_artwork"):
            artwork_path = AudioProcessingService.extract_embedded_artwork(temp_path)

        base_name = os.path.splitext(os.path.basename(original_filename or "Authorized_Audio"))[0]
        title = meta.get("title") or base_name or "Authorized Audio"

        session_data = {
            "token": token,
            "file_path": temp_path,
            "artwork_path": artwork_path,
            "original_filename": original_filename,
            "title": title,
            "artist": meta.get("artist"),
            "album": meta.get("album"),
            "duration": meta.get("duration", 0.0),
            "codec": meta.get("codec"),
            "bitrate_kbps": meta.get("bitrate_kbps"),
            "sample_rate": meta.get("sample_rate"),
            "channels": meta.get("channels"),
            "source_platform": "Authorized User File",
            "created_at": time.time(),
        }

        with _SESSION_LOCK:
            _SONG_SESSIONS[token] = session_data

        return {
            "status": "ready",
            "token": token,
            "title": session_data["title"],
            "artist": session_data["artist"],
            "album": session_data["album"],
            "duration": session_data["duration"],
            "format": (session_data["codec"] or ext.lstrip(".")).upper(),
            "bitrate_kbps": session_data["bitrate_kbps"],
            "source_platform": session_data["source_platform"],
            "has_artwork": bool(artwork_path),
            "artwork_url": f"/api/song/artwork/{token}" if artwork_path else None,
            "stream_url": f"/api/song/stream/{token}",
        }

    @staticmethod
    def get_session(token: str) -> Optional[dict]:
        if not token or not re.match(r"^[a-f0-9]{32}$", token):
            return None
        with _SESSION_LOCK:
            return _SONG_SESSIONS.get(token)


class InstagramSongMetadataService:
    """
    Safely inspects Instagram song/audio attribution links.
    Does NOT bypass Instagram authentication, DRM, or access controls.
    """

    @staticmethod
    def resolve_song_link(raw_url: str) -> dict:
        classification = InstagramUrlClassifier.classify(raw_url)
        if not classification["valid"] or classification["url_type"] != "song_audio":
            raise ValueError(classification.get("reason") or "Invalid Instagram song/audio URL.")

        audio_id = classification["audio_id"]
        normalized_url = classification["normalized_url"]

        # Instagram music/audio attribution pages do not expose an officially authorized,
        # unauthenticated downloadable audio stream. We report this transparently and
        # offer the authorized file-upload workflow.
        return {
            "status": "restricted_or_unavailable",
            "url_type": "song_audio",
            "audio_id": audio_id,
            "normalized_url": normalized_url,
            "source_platform": "Instagram Audio",
            "can_upload_authorized_file": True,
            "title": f"Instagram Audio ({audio_id})",
            "artist": None,
            "album": None,
            "duration": None,
            "format": "MP3 (via Authorized Source)",
            "message": (
                "This Instagram audio attribution link identifies a track on Instagram, "
                "but Instagram does not provide an authorized direct audio download stream. "
                "To respect platform access controls and copyright, ClipOwn cannot bypass "
                "Instagram restrictions. You can upload an authorized audio or video file "
                "below to preview, trim, and export it as MP3."
            ),
        }
