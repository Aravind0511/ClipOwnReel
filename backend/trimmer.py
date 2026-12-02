"""
ClipOwn - Media Trimming Engine
Uses FFmpeg to cut and export Instagram video and audio clips with frame accuracy.
"""

import logging
import math
import os
import subprocess
import tempfile
import uuid
from ffmpeg_utils import ensure_ffmpeg, download_stream_chunked, _safe_remove, is_safe_remote_url

logger = logging.getLogger("clipown")


def get_ffmpeg_path() -> str:
    """Returns the absolute path to the configured FFmpeg executable."""
    return ensure_ffmpeg()


def download_source_to_temp(url: str) -> str:
    """Downloads media from URL into a temporary file using Instagram-compatible headers."""
    if not is_safe_remote_url(url):
        raise ValueError("Invalid or unsafe remote media URL.")
    return download_stream_chunked(url, ext="mp4", timeout=30)


def trim_media(
    source_url: str,
    start_time: float,
    end_time: float,
    media_type: str = "video",
    audio_url: str = None,
    audio_start_offset: float = 0.0,
) -> str:
    """
    Trims media between start_time and end_time (in seconds).

    Args:
        source_url: Direct remote stream URL
        start_time: Start timestamp in seconds
        end_time: End timestamp in seconds
        media_type: 'video' (outputs MP4 with audio) or 'audio' (outputs MP3)
        audio_url: Optional separate audio stream URL for DASH streams
        audio_start_offset: Optional audio start offset in seconds for music tracks

    Returns:
        Absolute filepath to the generated temporary file.
    """
    if not is_safe_remote_url(source_url):
        raise ValueError("Invalid or unsafe remote media URL.")
    if audio_url and audio_url.strip() and not is_safe_remote_url(audio_url.strip()):
        raise ValueError("Invalid or unsafe remote audio URL.")

    ffmpeg_bin = get_ffmpeg_path()
    if not os.path.exists(ffmpeg_bin):
        raise FileNotFoundError("FFmpeg binary is not available.")

    media_type = (media_type or "video").strip().lower()
    start_val = float(start_time)
    end_val = float(end_time)
    offset_val = float(audio_start_offset) if audio_start_offset is not None else 0.0
    if not (math.isfinite(start_val) and math.isfinite(end_val) and math.isfinite(offset_val)):
        raise ValueError("Trim timestamps and audio offset must be finite numbers.")
    if offset_val < 0:
        raise ValueError("Audio start offset must be non-negative.")

    start_time = max(0.0, start_val)
    end_time = end_val
    if end_time <= start_time:
        end_time = start_time + 1.0  # minimum 1 second

    duration = end_time - start_time
    offset = offset_val

    temp_input = None
    temp_audio = None
    primary_source_ref = source_url
    ext = "mp4" if media_type == "video" else "mp3"
    temp_output = os.path.join(tempfile.gettempdir(), f"clipown_trim_{uuid.uuid4().hex[:10]}.{ext}")

    try:
        if media_type == "video":
            temp_input = download_source_to_temp(source_url)
            if audio_url and audio_url.strip():
                clean_audio = audio_url.strip()
                temp_audio = download_source_to_temp(clean_audio)
                audio_seek = offset + start_time
                cmd = [
                    ffmpeg_bin, "-y",
                    "-ss", f"{start_time:.3f}",
                    "-t", f"{duration:.3f}",
                    "-i", temp_input,
                    "-ss", f"{audio_seek:.3f}",
                    "-t", f"{duration:.3f}",
                    "-i", temp_audio,
                    "-map", "0:v:0",
                    "-map", "1:a:0",
                    "-c:v", "libx264",
                    "-preset", "ultrafast",
                    "-crf", "22",
                    "-c:a", "aac",
                    "-b:a", "192k",
                    "-shortest",
                    "-t", f"{duration:.3f}",
                    "-movflags", "+faststart",
                    temp_output,
                ]
            else:
                # Video with embedded progressive audio (or video only if audio withheld)
                cmd = [
                    ffmpeg_bin, "-y",
                    "-ss", f"{start_time:.3f}",
                    "-t", f"{duration:.3f}",
                    "-i", temp_input,
                    "-map", "0:v:0",
                    "-map", "0:a?",
                    "-c:v", "libx264",
                    "-preset", "ultrafast",
                    "-crf", "22",
                    "-c:a", "aac",
                    "-b:a", "192k",
                    "-t", f"{duration:.3f}",
                    "-movflags", "+faststart",
                    temp_output,
                ]
        else:
            # Audio only
            target_audio_url = audio_url.strip() if (audio_url and audio_url.strip()) else source_url
            primary_source_ref = target_audio_url
            temp_input = download_source_to_temp(target_audio_url)
            audio_seek = offset + start_time
            cmd = [
                ffmpeg_bin, "-y",
                "-ss", f"{audio_seek:.3f}",
                "-t", f"{duration:.3f}",
                "-i", temp_input,
                "-vn",
                "-c:a", "libmp3lame",
                "-b:a", "192k",
                "-t", f"{duration:.3f}",
                temp_output,
            ]

        process = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=60,
        )

        if process.returncode != 0:
            _safe_remove(temp_output)
            err = process.stderr or "Unknown error"
            logger.error("FFmpeg trim processing failed: %s", err[-400:])
            if "does not contain any stream" in err.lower():
                raise RuntimeError("The source media does not contain an audio stream.")
            raise RuntimeError("FFmpeg processing error.")

        if not os.path.exists(temp_output) or os.path.getsize(temp_output) == 0:
            _safe_remove(temp_output)
            raise RuntimeError("FFmpeg generated an empty trimmed file.")

        return temp_output

    except Exception:
        _safe_remove(temp_output)
        raise

    finally:
        # Clean up temporary downloaded input files (preserve caller-supplied local files)
        if temp_input and temp_input != primary_source_ref:
            _safe_remove(temp_input)
        if temp_audio and audio_url and temp_audio != audio_url.strip():
            _safe_remove(temp_audio)
