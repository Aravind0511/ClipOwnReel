"""
ClipOwn - FFmpeg Utilities
Ensures FFmpeg executable is located, added to PATH, and provides muxing/conversion helpers.
"""

import ipaddress
import logging
import math
import os
import re
import shutil
import socket
import subprocess
import tempfile
import urllib.parse
import uuid
import requests
import imageio_ffmpeg

logger = logging.getLogger("clipown")

CHROME_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

_BLOCKED_HOSTNAMES = {
    "localhost",
    "ip6-localhost",
    "ip6-loopback",
    "metadata.google.internal",
    "metadata",
    "169.254.169.254",
    "0.0.0.0",
}
_NON_CANONICAL_IP_LABEL_RE = re.compile(r"^(?:0x[0-9a-f]+|0[0-7]*|[0-9]+)$", re.IGNORECASE)


def _is_unsafe_ip(ip_obj) -> bool:
    """Returns True if an IPv4/IPv6 address is non-public or unsafe for outbound fetches."""
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped:
        ip_obj = ip_obj.ipv4_mapped
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
        or not ip_obj.is_global
    )


def is_safe_remote_url(url: str) -> bool:
    """
    Validates that a URL is a safe remote HTTP or HTTPS endpoint.
    Blocks embedded credentials, local/internal hostnames, non-canonical IP literals,
    and any DNS-resolved private, loopback, link-local, multicast, reserved, or
    unspecified IPv4/IPv6 addresses (including IPv4-mapped IPv6) to prevent SSRF.
    """
    if not url or not isinstance(url, str):
        return False
    clean = url.strip()
    if len(clean) > 2048 or len(clean) < 10:
        return False
    if any(ch in clean for ch in ("\r", "\n", "\x00")):
        return False

    try:
        parsed = urllib.parse.urlparse(clean)
        if parsed.scheme.lower() not in ("http", "https"):
            return False
        if parsed.username is not None or parsed.password is not None:
            return False
        hostname = parsed.hostname
        if not hostname:
            return False
        hostname = hostname.lower().rstrip(".")
        if not hostname or "%" in hostname:
            return False
        if hostname in _BLOCKED_HOSTNAMES or hostname.endswith(
            (".local", ".internal", ".localhost", ".localdomain")
        ):
            return False

        try:
            ip = ipaddress.ip_address(hostname)
            return not _is_unsafe_ip(ip)
        except ValueError:
            pass

        labels = hostname.split(".")
        if all(_NON_CANONICAL_IP_LABEL_RE.fullmatch(lbl) for lbl in labels):
            return False
        try:
            socket.inet_aton(hostname)
            return False
        except OSError:
            pass

        addr_infos = socket.getaddrinfo(hostname, None)
        if not addr_infos:
            return False
        for info in addr_infos:
            addr_str = str(info[4][0]).split("%", 1)[0]
            resolved_ip = ipaddress.ip_address(addr_str)
            if _is_unsafe_ip(resolved_ip):
                return False
        return True
    except Exception:
        return False


def safe_http_get(
    url: str,
    headers: dict = None,
    timeout: int = 25,
    stream: bool = False,
    max_redirects: int = 5,
) -> requests.Response:
    """
    Performs an HTTP GET request while validating the initial URL and every
    HTTP redirect Location hop against is_safe_remote_url() to prevent redirect SSRF.
    """
    current_url = (url or "").strip()
    for _ in range(max_redirects + 1):
        if not is_safe_remote_url(current_url):
            raise ValueError("Invalid or unsafe remote URL.")
        resp = requests.get(
            current_url,
            headers=headers,
            timeout=timeout,
            stream=stream,
            allow_redirects=False,
        )
        if resp.status_code in (301, 302, 303, 307, 308):
            location = resp.headers.get("Location")
            resp.close()
            if not location:
                raise ValueError("Redirect response missing Location header.")
            current_url = urllib.parse.urljoin(current_url, location.strip())
            continue
        return resp
    raise ValueError("Too many redirects while fetching remote media.")


def _sanitize_ffmpeg_headers(headers: str) -> str:
    """Strips CR/LF characters from header strings before passing to FFmpeg."""
    if not headers or not isinstance(headers, str):
        return ""
    return re.sub(r"[\r\n]+", " ", headers).strip()


def _safe_remove(path: str):
    """Best-effort temporary file deletion without raising OSError."""
    if path and os.path.exists(path):
        try:
            os.remove(path)
        except OSError:
            pass


def probe_url_has_audio(media_url: str, timeout: int = 8) -> bool:
    """
    Probes a remote media URL header with FFmpeg to check whether an audio stream is present.
    Downloads via safe_http_get() (blocking unsafe HTTP 302 redirects) into a local temp file
    before invoking FFmpeg, and cleans up all temp files in finally.
    """
    if not is_safe_remote_url(media_url):
        return False

    temp_probe = None
    temp_full = None
    max_probe_bytes = 2 * 1024 * 1024
    headers = {
        "User-Agent": CHROME_USER_AGENT,
        "Accept": "*/*",
        "Referer": "https://www.instagram.com/",
        "Range": "bytes=0-1048575",
    }
    try:
        ffmpeg_bin = ensure_ffmpeg()
        temp_probe = os.path.join(tempfile.gettempdir(), f"clipown_probe_{uuid.uuid4().hex[:10]}.mp4")
        need_full_fallback = False
        written = 0

        with safe_http_get(media_url, headers=headers, timeout=timeout, stream=True) as resp:
            if resp.status_code == 416:
                need_full_fallback = True
            else:
                resp.raise_for_status()
                with open(temp_probe, "wb") as f:
                    for chunk in resp.iter_content(chunk_size=1024 * 64):
                        if chunk:
                            remaining = max_probe_bytes - written
                            if remaining <= 0:
                                break
                            to_write = chunk[:remaining]
                            f.write(to_write)
                            written += len(to_write)
                            if written >= max_probe_bytes:
                                break

        if not need_full_fallback and os.path.exists(temp_probe) and os.path.getsize(temp_probe) > 0:
            res = subprocess.run(
                [ffmpeg_bin, "-i", temp_probe],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=timeout,
            )
            stderr_text = res.stderr or ""
            if "Audio:" in stderr_text:
                return True
            lower_err = stderr_text.lower()
            if (
                "moov atom not found" in lower_err
                or "truncated" in lower_err
                or (written >= max_probe_bytes and "stream #0" not in lower_err)
            ):
                need_full_fallback = True
            else:
                return False

        if need_full_fallback:
            temp_full = download_stream_chunked(
                media_url,
                ext="mp4",
                timeout=max(timeout, 25),
                max_bytes=25 * 1024 * 1024,
            )
            res_full = subprocess.run(
                [ffmpeg_bin, "-i", temp_full],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=timeout,
            )
            return "Audio:" in (res_full.stderr or "")

        return False
    except Exception:
        return False
    finally:
        _safe_remove(temp_probe)
        _safe_remove(temp_full)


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
                # Prefer symlink on POSIX to avoid duplicating ~75 MB on ephemeral container disk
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


def download_stream_chunked(url: str, ext: str = "mp4", timeout: int = 35, max_bytes: int = None) -> str:
    """
    Downloads media from a validated remote URL into a temporary file using Instagram-compatible headers.
    """
    if not is_safe_remote_url(url):
        raise ValueError("Invalid or unsafe remote media URL.")

    headers = {
        "User-Agent": CHROME_USER_AGENT,
        "Accept": "*/*",
        "Referer": "https://www.instagram.com/",
    }

    safe_ext = re.sub(r"[^a-zA-Z0-9]", "", ext or "mp4") or "mp4"
    temp_file = os.path.join(tempfile.gettempdir(), f"clipown_dl_{uuid.uuid4().hex[:10]}.{safe_ext}")
    try:
        with safe_http_get(url, stream=True, timeout=timeout, headers=headers) as resp:
            resp.raise_for_status()
            written = 0
            with open(temp_file, "wb") as f:
                for chunk in resp.iter_content(chunk_size=1024 * 128):
                    if chunk:
                        written += len(chunk)
                        if max_bytes is not None and written > max_bytes:
                            raise ValueError("Remote media exceeds maximum allowed download size.")
                        f.write(chunk)
        return temp_file
    except Exception:
        _safe_remove(temp_file)
        raise


class NoAudioStreamError(RuntimeError):
    """Raised when source media does not contain any audio stream to extract."""
    pass


def _append_seek_duration(cmd: list, start_time: float = 0.0, duration: float = None):
    """Appends FFmpeg input seek and duration flags when positive finite values are supplied."""
    if start_time is not None:
        st = float(start_time)
        if math.isfinite(st) and st > 0:
            cmd.extend(["-ss", f"{st:.3f}"])
    if duration is not None:
        dur = float(duration)
        if math.isfinite(dur) and dur > 0:
            cmd.extend(["-t", f"{dur:.3f}"])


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
    clean_headers = _sanitize_ffmpeg_headers(headers)
    cmd = [ffmpeg_bin, "-y"]
    if clean_headers:
        cmd.extend(["-headers", clean_headers])
    cmd.extend(["-i", video_src])
    if clean_headers:
        cmd.extend(["-headers", clean_headers])
    # Only seek audio to align start offset; do not force -t truncation on the full video stream.
    # -shortest keeps the output matched to the full real length of the video track.
    _append_seek_duration(cmd, audio_start, None)
    cmd.extend([
        "-i", audio_src,
        "-map", "0:v:0",
        "-map", "1:a:0",
        "-c:v", "copy",
        "-c:a", "aac",
        "-shortest",
        "-movflags", "+faststart",
    ])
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
    clean_headers = _sanitize_ffmpeg_headers(headers)
    cmd = [ffmpeg_bin, "-y"]
    if clean_headers:
        cmd.extend(["-headers", clean_headers])
    _append_seek_duration(cmd, start_time, duration)
    cmd.extend([
        "-i", source_src,
        "-vn",
        "-c:a", "libmp3lame",
        "-b:a", "192k",
    ])
    if duration is not None:
        dur = float(duration)
        if math.isfinite(dur) and dur > 0:
            cmd.extend(["-t", f"{dur:.3f}"])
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
    Muxes a video stream and audio stream into a single MP4 with stream copy.
    Downloads remote media exclusively via safe_http_get() into local temp files
    (preventing FFmpeg HTTP 302 redirect SSRF) and cleans up temp inputs in finally.
    """
    if not is_safe_remote_url(video_url) or not is_safe_remote_url(audio_url):
        raise ValueError("Invalid or unsafe remote media URL.")

    ffmpeg_bin = ensure_ffmpeg()
    out_file = os.path.join(tempfile.gettempdir(), f"clipown_mux_{uuid.uuid4().hex[:10]}.mp4")
    temp_v = None
    temp_a = None
    try:
        temp_v = download_stream_chunked(video_url, "mp4")
        temp_a = download_stream_chunked(audio_url, "m4a")
        cmd = _build_mux_cmd(ffmpeg_bin, temp_v, temp_a, out_file, audio_start, duration)
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60)
        if (
            (res.returncode != 0 or not _mux_output_valid(out_file, res.stderr))
            and audio_start is not None
            and math.isfinite(float(audio_start))
            and float(audio_start) > 0
        ):
            # Retry from start if audio_start exceeded the audio track's duration
            _safe_remove(out_file)
            retry_cmd = _build_mux_cmd(ffmpeg_bin, temp_v, temp_a, out_file, 0.0, duration)
            res = subprocess.run(retry_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60)
        if res.returncode != 0 or not _mux_output_valid(out_file, res.stderr):
            _safe_remove(out_file)
            err = res.stderr or "Mux error"
            logger.error("FFmpeg muxing failed: %s", err[-400:])
            raise RuntimeError("FFmpeg muxing failed.")
        return out_file
    except Exception:
        _safe_remove(out_file)
        raise
    finally:
        if temp_v and temp_v != video_url:
            _safe_remove(temp_v)
        if temp_a and temp_a != audio_url:
            _safe_remove(temp_a)


def extract_mp3_audio(source_url: str, start_time: float = 0.0, duration: float = None) -> str:
    """
    Extracts audio from video or audio stream and encodes it to authentic high-bitrate MP3.
    Downloads remote media exclusively via safe_http_get() into a local temp file
    (preventing FFmpeg HTTP 302 redirect SSRF) and cleans up temp inputs in finally.
    """
    if not is_safe_remote_url(source_url):
        raise ValueError("Invalid or unsafe remote media URL.")

    ffmpeg_bin = ensure_ffmpeg()
    out_file = os.path.join(tempfile.gettempdir(), f"clipown_audio_{uuid.uuid4().hex[:10]}.mp3")
    temp_src = None
    try:
        temp_src = download_stream_chunked(source_url, "mp4")
        cmd = _build_mp3_cmd(ffmpeg_bin, temp_src, out_file, start_time, duration)
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60)
        if res.returncode != 0 or not os.path.exists(out_file) or os.path.getsize(out_file) == 0:
            _safe_remove(out_file)
            err = res.stderr or "Extract error"
            logger.error("FFmpeg MP3 extraction failed: %s", err[-400:])
            if "does not contain any stream" in err.lower():
                raise NoAudioStreamError("The source media does not contain an audio stream.")
            raise RuntimeError("FFmpeg MP3 extraction failed.")
        return out_file
    except Exception:
        _safe_remove(out_file)
        raise
    finally:
        if temp_src and temp_src != source_url:
            _safe_remove(temp_src)
