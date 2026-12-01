"""
ClipOwn - FFmpeg Utilities
Ensures FFmpeg executable is located, added to PATH, and provides muxing/conversion helpers.
"""

import os
import shutil
import subprocess
import tempfile
import uuid
import requests
import imageio_ffmpeg

CHROME_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)


def _safe_remove(path: str):
    """Best-effort temporary file deletion without raising OSError."""
    if path and os.path.exists(path):
        try:
            os.remove(path)
        except OSError:
            pass


def probe_url_has_audio(media_url: str, timeout: int = 8) -> bool:
    """Probes a remote media URL header with FFmpeg to check whether an audio stream is present."""
    if not media_url or not isinstance(media_url, str) or not media_url.startswith(("http://", "https://")):
        return False
    try:
        ffmpeg_bin = ensure_ffmpeg()
        headers = f"User-Agent: {CHROME_USER_AGENT}\r\nReferer: https://www.instagram.com/\r\n"
        res = subprocess.run(
            [ffmpeg_bin, "-headers", headers, "-i", media_url],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=timeout,
        )
        return "Audio:" in (res.stderr or "")
    except Exception:
        return False


def ensure_ffmpeg() -> str:
    """
    Locates FFmpeg executable for yt-dlp and subprocesses.
    Prefers system FFmpeg (e.g. /usr/bin/ffmpeg in Linux containers) for fast startup,
    then checks local bin/ directories, falling back to imageio-ffmpeg.
    """
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg and os.access(system_ffmpeg, os.X_OK):
        os.environ["FFMPEG_BINARY"] = system_ffmpeg
        return system_ffmpeg

    base_dir = os.path.dirname(os.path.abspath(__file__))
    parent_bin_dir = os.path.join(os.path.dirname(base_dir), "bin")
    bin_dir = os.path.join(base_dir, "bin")
    target_name = "ffmpeg.exe" if os.name == "nt" else "ffmpeg"

    for candidate_dir in (bin_dir, parent_bin_dir):
        candidate_path = os.path.join(candidate_dir, target_name)
        if os.path.exists(candidate_path) and os.access(candidate_path, os.X_OK):
            current_path = os.environ.get("PATH", "")
            if candidate_dir not in current_path:
                os.environ["PATH"] = candidate_dir + os.pathsep + current_path
            os.environ["FFMPEG_BINARY"] = candidate_path
            return candidate_path

    try:
        raw_exe = imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        raw_exe = "ffmpeg"

    writable_bin_dir = bin_dir if os.access(base_dir, os.W_OK) else os.path.join(tempfile.gettempdir(), "clipown_bin")
    target_path = os.path.join(writable_bin_dir, target_name)
    if os.path.exists(raw_exe):
        try:
            os.makedirs(writable_bin_dir, exist_ok=True)
            if not os.path.exists(target_path):
                # Prefer symlink on POSIX to avoid duplicating ~75 MB on ephemeral AppSail disk
                if os.name != "nt" and hasattr(os, "symlink"):
                    try:
                        os.symlink(raw_exe, target_path)
                    except OSError:
                        shutil.copy2(raw_exe, target_path)
                else:
                    shutil.copy2(raw_exe, target_path)
        except OSError:
            pass

    if os.name != "nt":
        for p in (raw_exe, target_path):
            if p and os.path.exists(p):
                try:
                    os.chmod(p, 0o755)
                except OSError:
                    pass

    active_dir = writable_bin_dir if os.path.exists(target_path) else os.path.dirname(raw_exe)
    current_path = os.environ.get("PATH", "")
    if active_dir and active_dir not in current_path:
        os.environ["PATH"] = active_dir + os.pathsep + current_path

    final_bin = target_path if (os.path.exists(target_path) and os.access(target_path, os.X_OK)) else raw_exe
    os.environ["FFMPEG_BINARY"] = final_bin
    return final_bin


def download_stream_chunked(url: str, ext: str = "mp4", timeout: int = 35) -> str:
    """
    Downloads media from URL into a temporary file using Instagram-compatible headers.
    """
    if os.path.exists(url):
        return url

    headers = {
        "User-Agent": CHROME_USER_AGENT,
        "Accept": "*/*",
        "Referer": "https://www.instagram.com/",
    }

    temp_file = os.path.join(tempfile.gettempdir(), f"clipown_dl_{uuid.uuid4().hex[:10]}.{ext}")
    try:
        with requests.get(url, stream=True, timeout=timeout, headers=headers) as resp:
            resp.raise_for_status()
            with open(temp_file, "wb") as f:
                for chunk in resp.iter_content(chunk_size=1024 * 128):
                    if chunk:
                        f.write(chunk)
        return temp_file
    except Exception:
        _safe_remove(temp_file)
        raise


class NoAudioStreamError(RuntimeError):
    """Raised when source media does not contain any audio stream to extract."""
    pass


def _append_seek_duration(cmd: list, start_time: float = 0.0, duration: float = None):
    """Appends FFmpeg input seek and duration flags when positive values are supplied."""
    if start_time and float(start_time) > 0:
        cmd.extend(["-ss", f"{float(start_time):.3f}"])
    if duration and float(duration) > 0:
        cmd.extend(["-t", f"{float(duration):.3f}"])


def _build_mux_cmd(
    ffmpeg_bin: str,
    video_src: str,
    audio_src: str,
    out_file: str,
    audio_start: float = 0.0,
    duration: float = None,
    headers: str = None,
) -> list:
    """Builds the FFmpeg command to mux separate video and audio inputs into an MP4."""
    cmd = [ffmpeg_bin, "-y"]
    if headers:
        cmd.extend(["-headers", headers])
    cmd.extend(["-i", video_src])
    if headers:
        cmd.extend(["-headers", headers])
    _append_seek_duration(cmd, audio_start, duration)
    cmd.extend([
        "-i", audio_src,
        "-map", "0:v:0",
        "-map", "1:a:0",
        "-c:v", "copy",
        "-c:a", "aac",
        "-shortest",
        "-movflags", "+faststart",
    ])
    if duration and float(duration) > 0:
        cmd.extend(["-t", f"{float(duration):.3f}"])
    cmd.append(out_file)
    return cmd


def _build_mp3_cmd(
    ffmpeg_bin: str,
    source_src: str,
    out_file: str,
    start_time: float = 0.0,
    duration: float = None,
    headers: str = None,
) -> list:
    """Builds the FFmpeg command to extract and encode an MP3 audio stream."""
    cmd = [ffmpeg_bin, "-y"]
    if headers:
        cmd.extend(["-headers", headers])
    _append_seek_duration(cmd, start_time, duration)
    cmd.extend([
        "-i", source_src,
        "-vn",
        "-c:a", "libmp3lame",
        "-b:a", "192k",
    ])
    if duration and float(duration) > 0:
        cmd.extend(["-t", f"{float(duration):.3f}"])
    cmd.append(out_file)
    return cmd


def _mux_output_valid(out_file: str, stderr_text: str = "") -> bool:
    """Checks that muxed MP4 exists, is non-trivial, and did not produce 0KiB audio."""
    if not os.path.exists(out_file) or os.path.getsize(out_file) <= 2048:
        return False
    lower_err = (stderr_text or "").lower()
    if "audio:0kib" in lower_err or "audio:0kb" in lower_err:
        return False
    return True


def mux_video_audio(video_url: str, audio_url: str, audio_start: float = 0.0, duration: float = None) -> str:
    """
    Muxes a video stream and audio stream into a single MP4 with stream copy in ~1-2 seconds.
    Supports audio_start offset and duration to perfectly synchronize licensed music clips.
    """
    ffmpeg_bin = ensure_ffmpeg()
    out_file = os.path.join(tempfile.gettempdir(), f"clipown_mux_{uuid.uuid4().hex[:10]}.mp4")
    headers = f"User-Agent: {CHROME_USER_AGENT}\r\n"

    # Try direct URL mux first (fastest, stream copy)
    cmd = _build_mux_cmd(ffmpeg_bin, video_url, audio_url, out_file, audio_start, duration, headers=headers)
    try:
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60)
        if res.returncode == 0 and _mux_output_valid(out_file, res.stderr):
            return out_file
    except Exception:
        pass

    _safe_remove(out_file)

    # Fallback: Download both streams and mux locally
    temp_v = None
    temp_a = None
    try:
        temp_v = download_stream_chunked(video_url, "mp4")
        temp_a = download_stream_chunked(audio_url, "m4a")
        fallback_cmd = _build_mux_cmd(ffmpeg_bin, temp_v, temp_a, out_file, audio_start, duration)
        res_fb = subprocess.run(fallback_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60)
        if (res_fb.returncode != 0 or not _mux_output_valid(out_file, res_fb.stderr)) and audio_start and float(audio_start) > 0:
            # Retry from start if audio_start exceeded the audio track's duration
            _safe_remove(out_file)
            retry_cmd = _build_mux_cmd(ffmpeg_bin, temp_v, temp_a, out_file, 0.0, duration)
            res_fb = subprocess.run(retry_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60)
        if res_fb.returncode != 0 or not _mux_output_valid(out_file, res_fb.stderr):
            _safe_remove(out_file)
            err = res_fb.stderr or "Mux error"
            raise RuntimeError(f"FFmpeg muxing failed: {err[-400:]}")
        return out_file
    finally:
        if temp_v and temp_v != video_url:
            _safe_remove(temp_v)
        if temp_a and temp_a != audio_url:
            _safe_remove(temp_a)


def extract_mp3_audio(source_url: str, start_time: float = 0.0, duration: float = None) -> str:
    """
    Extracts audio from video or audio stream and encodes it to authentic high-bitrate MP3.
    Supports start_time offset and duration to extract the exact clip audio length.
    """
    ffmpeg_bin = ensure_ffmpeg()
    out_file = os.path.join(tempfile.gettempdir(), f"clipown_audio_{uuid.uuid4().hex[:10]}.mp3")
    headers = f"User-Agent: {CHROME_USER_AGENT}\r\n"

    # Try direct URL conversion first
    cmd = _build_mp3_cmd(ffmpeg_bin, source_url, out_file, start_time, duration, headers=headers)
    try:
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60)
        if res.returncode == 0 and os.path.exists(out_file) and os.path.getsize(out_file) > 1000:
            return out_file
    except Exception:
        pass

    _safe_remove(out_file)

    # Fallback: download source to temp file and extract MP3
    temp_src = None
    try:
        temp_src = download_stream_chunked(source_url, "mp4")
        fallback_cmd = _build_mp3_cmd(ffmpeg_bin, temp_src, out_file, start_time, duration)
        res_fb = subprocess.run(fallback_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60)
        if res_fb.returncode != 0 or not os.path.exists(out_file) or os.path.getsize(out_file) == 0:
            _safe_remove(out_file)
            err = res_fb.stderr or "Extract error"
            if "does not contain any stream" in err.lower():
                raise NoAudioStreamError("The source media does not contain an audio stream.")
            raise RuntimeError(f"FFmpeg MP3 extraction failed: {err[-400:]}")
        return out_file
    finally:
        if temp_src and temp_src != source_url:
            _safe_remove(temp_src)
