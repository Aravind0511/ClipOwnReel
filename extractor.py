"""
ClipOwn - Instagram Media Extraction Engine
Extracts real Instagram video/audio streams using yt-dlp.
"""

import sys
import os
import re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tempfile
import uuid
import xml.etree.ElementTree as ET
import requests
try:
    from curl_cffi import requests as curl_requests
except ImportError:
    curl_requests = None
try:
    from yt_dlp.networking.impersonate import ImpersonateTarget
    CHROME_IMPERSONATE_TARGET = ImpersonateTarget.from_str('chrome')
except Exception:
    CHROME_IMPERSONATE_TARGET = None
import json
import yt_dlp
from ffmpeg_utils import ensure_ffmpeg

COOKIE_FILE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cookies.txt")

BROWSER_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-Dest': 'document',
    'Referer': 'https://www.instagram.com/',
}

# Global media metadata registry to auto-resolve clip offset and duration
MEDIA_REGISTRY = {}

def register_media_meta(shortcode: str, data: dict):
    """Registers media metadata so download, stream, and trim endpoints auto-resolve clip duration and offset."""
    if not data or not isinstance(data, dict):
        return
    sc = shortcode or data.get('shortcode') or ''
    meta = {
        'shortcode': sc,
        'audio_start_offset': float(data.get('audio_start_offset') or 0.0),
        'duration_seconds': float(data.get('duration_seconds') or 30.0),
        'download_url_audio': data.get('download_url_audio'),
        'download_url_hd': data.get('download_url_hd'),
        'download_url_sd': data.get('download_url_sd'),
        'separate_audio_url': data.get('separate_audio_url'),
    }
    if sc:
        MEDIA_REGISTRY[sc] = meta
    for key in ['download_url_audio', 'download_url_hd', 'download_url_sd', 'separate_audio_url']:
        u = data.get(key)
        if u and isinstance(u, str) and len(u) > 10:
            MEDIA_REGISTRY[u] = meta
            p = u.split('?')[0]
            if p:
                MEDIA_REGISTRY[p] = meta
    if data.get('media_type') == 'carousel':
        for item in data.get('items', []):
            if isinstance(item, dict):
                register_media_meta(item.get('shortcode') or sc, item)

def get_media_meta(identifier: str) -> dict:
    """Auto-resolves audio_start_offset, duration, and audio stream for a shortcode or media URL."""
    if not identifier:
        return {}
    clean_id = identifier.strip()
    if clean_id in MEDIA_REGISTRY:
        return MEDIA_REGISTRY[clean_id]
    p = clean_id.split('?')[0]
    if p in MEDIA_REGISTRY:
        return MEDIA_REGISTRY[p]
    for k, v in MEDIA_REGISTRY.items():
        if k and len(k) > 15 and (k in clean_id or clean_id in k):
            return v
    return {}

def is_valid_instagram_cookie(cookie_str: str) -> bool:
    """Validates that a cookie string contains a genuine, non-empty Instagram sessionid."""
    if not cookie_str or not isinstance(cookie_str, str):
        return False
    c = cookie_str.strip()
    if len(c) < 10:
        return False

    # 1. Check Netscape HTTP Cookie File format
    if "# Netscape" in c:
        for line in c.splitlines():
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            parts = line.split()
            if len(parts) >= 7 and parts[5] == 'sessionid':
                val = parts[6].strip()
                if val and val.lower() not in ['false', 'none', 'null', 'undefined', ''] and len(val) >= 8:
                    return True
        return False

    # 2. Check key=value pairs (e.g. sessionid=...; ds_user_id=...)
    if "sessionid" in c:
        for part in c.split(';'):
            part = part.strip()
            if '=' in part:
                k, v = part.split('=', 1)
                if k.strip() == 'sessionid':
                    val = v.strip()
                    if val and val.lower() not in ['false', 'none', 'null', 'undefined', ''] and len(val) >= 8:
                        return True

    # 3. Check raw sessionid token (e.g. 12345678%3A... or 12345678:...)
    if '=' not in c and '\t' not in c and '\n' not in c and len(c) >= 15 and c.lower() not in ['false', 'none', 'null', 'undefined']:
        if '%3A' in c or ':' in c:
            prefix = c.split('%3A')[0].split(':')[0]
            if prefix.isdigit() and len(prefix) >= 5:
                return True

    return False

def convert_to_netscape_content(cookie_str: str) -> str:
    """
    Converts a raw cookie string, key-value pairs, or raw sessionid into standard Netscape format.
    Automatically extracts and attaches ds_user_id and fallback csrftoken if missing.
    """
    cleaned = cookie_str.strip()
    if "# Netscape" in cleaned:
        if "ds_user_id" not in cleaned and "sessionid" in cleaned:
            for line in cleaned.splitlines():
                if "sessionid" in line:
                    parts = line.strip().split()
                    if len(parts) >= 7:
                        sess_val = parts[6]
                        user_id = sess_val.split('%3A')[0].split(':')[0]
                        if user_id.isdigit():
                            cleaned += f"\n.instagram.com\tTRUE\t/\tTRUE\t2147483647\tds_user_id\t{user_id}\n"
        return cleaned

    if "=" not in cleaned and len(cleaned) > 10:
        cleaned = f"sessionid={cleaned}"

    cookie_dict = {}
    for item in cleaned.split(";"):
        item = item.strip()
        if not item or "=" not in item:
            continue
        key, val = item.split("=", 1)
        key = key.strip()
        val = val.strip()
        if key and val:
            cookie_dict[key] = val

    if "sessionid" in cookie_dict and "ds_user_id" not in cookie_dict:
        sess_val = cookie_dict["sessionid"]
        user_id = sess_val.split('%3A')[0].split(':')[0]
        if user_id.isdigit():
            cookie_dict["ds_user_id"] = user_id

    if "csrftoken" not in cookie_dict:
        cookie_dict["csrftoken"] = "missing_csrf"

    lines = ["# Netscape HTTP Cookie File\n"]
    for k, v in cookie_dict.items():
        lines.append(f".instagram.com\tTRUE\t/\tTRUE\t2147483647\t{k}\t{v}\n")
    return "".join(lines)

def create_netscape_cookiefile(cookie_str: str) -> str:
    """
    Writes a temporary Netscape-formatted cookie file for yt-dlp.
    """
    content = convert_to_netscape_content(cookie_str)
    temp_dir = tempfile.gettempdir()
    cookie_path = os.path.join(temp_dir, f"clipown_cookie_{uuid.uuid4().hex[:8]}.txt")
    with open(cookie_path, "w", encoding="utf-8") as f:
        f.write(content)
    return cookie_path

def shortcode_to_media_id(shortcode: str) -> str:
    """Converts an Instagram Base64-style shortcode to a numeric media ID."""
    alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    pk = 0
    for char in shortcode:
        pk = pk * 64 + alphabet.index(char)
    return str(pk)

def decode_dash_manifest(raw_manifest: str) -> str:
    """Safely decodes raw DASH manifest strings from JSON or HTML escapes into valid XML."""
    if not raw_manifest or not isinstance(raw_manifest, str):
        return ""
    # 1. json.loads with strict=False
    try:
        return json.loads(f'"{raw_manifest}"', strict=False)
    except Exception:
        pass
    # 2. Unicode escape decoding
    try:
        return raw_manifest.encode('utf-8').decode('unicode_escape')
    except Exception:
        pass
    # 3. Direct unescaping of JSON & XML character escapes
    cleaned = (
        raw_manifest.replace(r'\"', '"')
        .replace(r'\/', '/')
        .replace(r'\n', '\n')
        .replace(r'\r', '\r')
        .replace(r'\t', '\t')
        .replace(r'\u0026', '&')
        .replace('&quot;', '"')
        .replace('&amp;', '&')
        .replace('&lt;', '<')
        .replace('&gt;', '>')
    )
    return cleaned

def parse_dash_manifest_streams(manifest_xml: str) -> tuple:
    """
    Parses audio and video representations directly from an MPD XML string.
    Returns (audio_formats, video_formats).
    """
    audio_formats = []
    video_formats = []
    if not manifest_xml or not isinstance(manifest_xml, str):
        return audio_formats, video_formats

    try:
        xml_clean = manifest_xml.strip().strip('"').strip("'")
        if not xml_clean.startswith('<') and '<MPD' in xml_clean:
            xml_clean = xml_clean[xml_clean.index('<MPD'):]

        root = ET.fromstring(xml_clean)
        for rep in root.iter():
            if not rep.tag.endswith('Representation'):
                continue
            rep_id = rep.attrib.get('id', '')
            mime = (rep.attrib.get('mimeType') or '').lower()
            codecs = (rep.attrib.get('codecs') or '').lower()
            w = int(rep.attrib.get('width', 0) or 0)
            h = int(rep.attrib.get('height', 0) or 0)
            bw = int(rep.attrib.get('bandwidth', 0) or 0)

            stream_url = None
            for b_elem in rep.iter():
                if b_elem.tag.endswith('BaseURL') and b_elem.text:
                    stream_url = b_elem.text.strip()
                    break

            if not stream_url or not stream_url.startswith('http'):
                continue

            is_audio = (
                'audio' in mime
                or rep_id.endswith('a')
                or 'mp4a' in codecs
                or 'aac' in codecs
                or (w == 0 and h == 0 and 'video' not in mime and not rep_id.endswith('v'))
            )
            is_video = (
                'video' in mime
                or rep_id.endswith('v')
                or 'avc' in codecs
                or 'vp09' in codecs
                or 'hvc' in codecs
                or (w > 0 or h > 0)
            )

            if is_audio and not is_video:
                audio_formats.append({
                    'format_id': f'dash-{rep_id}',
                    'url': stream_url,
                    'vcodec': 'none',
                    'acodec': codecs or 'mp4a.40.5',
                    'tbr': bw // 1000 if bw else 64,
                    'abr': bw // 1000 if bw else 64,
                    'ext': 'm4a',
                    'format_note': 'DASH audio'
                })
            elif is_video:
                video_formats.append({
                    'format_id': f'dash-{rep_id}',
                    'url': stream_url,
                    'vcodec': codecs or 'h264',
                    'acodec': 'none',
                    'width': w or 1080,
                    'height': h or 1920,
                    'tbr': bw // 1000 if bw else 1500,
                    'ext': 'mp4',
                    'format_note': 'DASH video'
                })
    except Exception:
        # Regex fallback if ET fails on namespace/formatting quirks
        try:
            rep_blocks = re.findall(r'<Representation[^>]+>(?:(?!</Representation>).)*?</Representation>', manifest_xml, re.DOTALL)
            for block in rep_blocks:
                rep_id_m = re.search(r'id=["\']([^"\']+)["\']', block)
                rep_id = rep_id_m.group(1) if rep_id_m else ''
                mime_m = re.search(r'mimeType=["\']([^"\']+)["\']', block)
                mime = (mime_m.group(1) if mime_m else '').lower()
                url_m = re.search(r'<BaseURL>([^<]+)</BaseURL>', block)
                if not url_m:
                    continue
                url = url_m.group(1).strip().replace('&amp;', '&')
                if not url.startswith('http'):
                    continue
                if 'audio' in mime or rep_id.endswith('a'):
                    audio_formats.append({
                        'format_id': f'dash-{rep_id}',
                        'url': url,
                        'vcodec': 'none',
                        'acodec': 'mp4a.40.5',
                        'tbr': 64,
                        'abr': 64,
                        'ext': 'm4a',
                        'format_note': 'DASH audio'
                    })
                elif 'video' in mime or rep_id.endswith('v'):
                    video_formats.append({
                        'format_id': f'dash-{rep_id}',
                        'url': url,
                        'vcodec': 'h264',
                        'acodec': 'none',
                        'width': 1080,
                        'height': 1920,
                        'tbr': 1500,
                        'ext': 'mp4',
                        'format_note': 'DASH video'
                    })
        except Exception:
            pass

    return audio_formats, video_formats

_SJS_RE = re.compile(r'<script\b[^>]+\bdata-sjs>(\{.+?\})</script>')

def format_duration(seconds) -> str:
    """Format seconds into M:SS string."""
    if not seconds:
        return "0:30"
    try:
        sec = float(seconds)
        m = int(sec // 60)
        s = int(sec % 60)
        return f"{m}:{s:02d}"
    except (ValueError, TypeError):
        return "0:30"

def format_filesize(size_bytes) -> str:
    """Format bytes into readable string."""
    if not size_bytes:
        return "~ 15 MB"
    try:
        mb = float(size_bytes) / (1024 * 1024)
        return f"~ {mb:.1f} MB"
    except (ValueError, TypeError):
        return "~ 15 MB"

def create_media_item(
    index: int,
    media_type: str,
    url: str,
    thumbnail: str = None,
    shortcode: str = '',
    width: int = 0,
    height: int = 0,
    duration: str = None,
    duration_seconds: float = 0.0,
    has_audio: bool = False,
    download_url_audio: str = None,
    separate_audio_url: str = None,
    audio_start_offset: float = 0.0,
    download_url_sd: str = None,
    filename: str = None,
    available: bool = True
) -> dict:
    idx_str = f"{index:02d}"
    ext = ".mp4" if media_type == "video" else ".jpg"
    safe_filename = filename or f"ClipOwn_Carousel_{idx_str}{ext}"
    return {
        "index": index,
        "media_type": media_type,
        "url": url,
        "source_url": url,
        "download_url_hd": url,
        "download_url_sd": download_url_sd or url,
        "thumbnail": thumbnail or url,
        "filename": safe_filename,
        "shortcode": shortcode,
        "width": width or (1080 if media_type == "video" else 1080),
        "height": height or (1920 if media_type == "video" else 1080),
        "resolution": f"{width} x {height}" if (width and height) else ("1080 x 1920" if media_type == "video" else "1080 x 1080"),
        "duration": duration or ("0:30" if media_type == "video" else "N/A"),
        "duration_seconds": duration_seconds,
        "has_audio": has_audio,
        "download_url_audio": download_url_audio,
        "separate_audio_url": separate_audio_url,
        "audio_start_offset": audio_start_offset,
        "available": available,
    }

def extract_audio_from_media_dict(item_dict: dict) -> dict:
    """
    Inspects an Instagram media dictionary (post, carousel, sub-item, or reel) to find any
    accessible audio stream (music track, original audio, or DASH audio stream).
    Returns dict:
      has_audio: bool
      download_url_audio: Optional[str]
      separate_audio_url: Optional[str]
      audio_title: str
      audio_artist: str
      audio_start_offset: float
    """
    if not isinstance(item_dict, dict):
        return {
            'has_audio': False,
            'download_url_audio': None,
            'separate_audio_url': None,
            'audio_title': '',
            'audio_artist': '',
            'audio_start_offset': 0.0
        }

    audio_url = None
    audio_title = ''
    audio_artist = ''
    audio_start_offset = 0.0

    # 1. Check clips_metadata
    clips_meta = item_dict.get('clips_metadata') or {}
    if isinstance(clips_meta, dict):
        music_info = clips_meta.get('music_info') or {}
        if isinstance(music_info, dict):
            asset_info = music_info.get('music_asset_info') or {}
            consumption = music_info.get('music_consumption_info') or {}
            if isinstance(asset_info, dict):
                audio_url = asset_info.get('fast_start_progressive_download_url') or asset_info.get('progressive_download_url')
                audio_title = asset_info.get('title') or ''
                audio_artist = asset_info.get('display_artist') or asset_info.get('artist_name') or ''
                start_ms = consumption.get('audio_asset_start_time_in_ms') or asset_info.get('audio_asset_start_time_in_ms')
                if start_ms is not None:
                    try:
                        audio_start_offset = float(start_ms) / 1000.0
                    except (ValueError, TypeError):
                        pass

        if not audio_url:
            orig_sound = clips_meta.get('original_sound_info') or {}
            if isinstance(orig_sound, dict):
                audio_url = orig_sound.get('fast_start_progressive_download_url') or orig_sound.get('progressive_download_url')
                audio_title = orig_sound.get('original_audio_title') or ''
                audio_artist = (orig_sound.get('ig_artist') or {}).get('username') or ''
                start_ms = orig_sound.get('audio_asset_start_time_in_ms') or orig_sound.get('start_time_in_ms')
                if start_ms is not None:
                    try:
                        audio_start_offset = float(start_ms) / 1000.0
                    except (ValueError, TypeError):
                        pass

    # 2. Check music_metadata
    if not audio_url:
        music_meta = item_dict.get('music_metadata') or {}
        if isinstance(music_meta, dict):
            music_info = music_meta.get('music_info') or {}
            if isinstance(music_info, dict):
                asset_info = music_info.get('music_asset_info') or {}
                consumption = music_info.get('music_consumption_info') or {}
                if isinstance(asset_info, dict):
                    audio_url = asset_info.get('fast_start_progressive_download_url') or asset_info.get('progressive_download_url')
                    if not audio_title:
                        audio_title = asset_info.get('title') or ''
                    if not audio_artist:
                        audio_artist = asset_info.get('display_artist') or asset_info.get('artist_name') or ''
                    start_ms = consumption.get('audio_asset_start_time_in_ms') or asset_info.get('audio_asset_start_time_in_ms')
                    if start_ms is not None and audio_start_offset == 0.0:
                        try:
                            audio_start_offset = float(start_ms) / 1000.0
                        except (ValueError, TypeError):
                            pass
            if not audio_url:
                orig_sound = music_meta.get('original_sound_info') or {}
                if isinstance(orig_sound, dict):
                    audio_url = orig_sound.get('fast_start_progressive_download_url') or orig_sound.get('progressive_download_url')
                    if not audio_title:
                        audio_title = orig_sound.get('original_audio_title') or ''
                    if not audio_artist:
                        audio_artist = (orig_sound.get('ig_artist') or {}).get('username') or ''

    # 3. Check audio_versions
    if not audio_url:
        audio_versions = item_dict.get('audio_versions') or []
        if isinstance(audio_versions, list) and audio_versions:
            for av in audio_versions:
                if isinstance(av, dict) and av.get('url'):
                    audio_url = av['url']
                    break

    # 4. Check video_dash_manifest
    if not audio_url:
        manifest = item_dict.get('video_dash_manifest') or ''
        if manifest:
            try:
                xml_c = decode_dash_manifest(manifest)
                a_streams, _ = parse_dash_manifest_streams(xml_c)
                if a_streams:
                    a_streams.sort(key=lambda x: (x.get('tbr') or 0, x.get('abr') or 0))
                    audio_url = a_streams[-1]['url']
            except Exception:
                pass

    # 5. Check carousel_media sub-items if this is a carousel
    if not audio_url:
        cm = item_dict.get('carousel_media') or []
        if isinstance(cm, list):
            for sub in cm:
                sub_audio = extract_audio_from_media_dict(sub)
                if sub_audio.get('has_audio') and sub_audio.get('download_url_audio'):
                    audio_url = sub_audio['download_url_audio']
                    if not audio_title:
                        audio_title = sub_audio.get('audio_title', '')
                    if not audio_artist:
                        audio_artist = sub_audio.get('audio_artist', '')
                    if audio_start_offset == 0.0:
                        audio_start_offset = sub_audio.get('audio_start_offset', 0.0)
                    break

    clean_title = ""
    if audio_title and audio_artist:
        clean_title = f"{audio_title} • {audio_artist}"
    elif audio_title:
        clean_title = audio_title
    elif audio_artist:
        clean_title = audio_artist

    return {
        'has_audio': bool(audio_url),
        'download_url_audio': audio_url if audio_url else None,
        'separate_audio_url': audio_url if audio_url else None,
        'audio_title': clean_title or ('Audio Track' if audio_url else ''),
        'audio_artist': audio_artist,
        'audio_start_offset': audio_start_offset
    }

def parse_product_media_dict(item: dict, index: int = 1, shortcode: str = "") -> dict:
    is_video = bool(item.get('video_versions')) or item.get('media_type') == 2
    if is_video:
        versions = item.get('video_versions', [])
        video_hd = versions[0].get('url') if versions else None
        video_sd = versions[-1].get('url') if versions else video_hd
        width = versions[0].get('width', 1080) if versions else 1080
        height = versions[0].get('height', 1920) if versions else 1920
        cands = item.get('image_versions2', {}).get('candidates', [])
        thumb = cands[0].get('url') if cands else None
        raw_dur = float(item.get('video_duration', 30.0) or 30.0)
        dur_str = format_duration(raw_dur)

        dash_audio_url = None
        audio_offset = 0.0
        manifest = item.get('video_dash_manifest', '')
        if manifest:
            try:
                xml_c = decode_dash_manifest(manifest)
                a_streams, _ = parse_dash_manifest_streams(xml_c)
                if a_streams:
                    a_streams.sort(key=lambda x: (x.get('tbr') or 0, x.get('abr') or 0))
                    dash_audio_url = a_streams[-1]['url']
            except Exception:
                pass

        if not dash_audio_url:
            sub_a = extract_audio_from_media_dict(item)
            if sub_a.get('has_audio') and sub_a.get('download_url_audio'):
                dash_audio_url = sub_a['download_url_audio']
                audio_offset = sub_a.get('audio_start_offset', 0.0)

        return create_media_item(
            index=index,
            media_type="video",
            url=video_hd,
            thumbnail=thumb,
            shortcode=shortcode,
            width=width,
            height=height,
            duration=dur_str,
            duration_seconds=raw_dur,
            has_audio=bool(dash_audio_url),
            download_url_audio=dash_audio_url,
            separate_audio_url=dash_audio_url,
            audio_start_offset=audio_offset,
            download_url_sd=video_sd,
            available=bool(video_hd)
        )
    else:
        cands = item.get('image_versions2', {}).get('candidates', [])
        if cands:
            cands_sorted = sorted(cands, key=lambda x: (x.get('width', 0) * x.get('height', 0)), reverse=True)
            best_img = cands_sorted[0].get('url')
            w = cands_sorted[0].get('width', 1080)
            h = cands_sorted[0].get('height', 1080)
            thumb = cands_sorted[-1].get('url') if len(cands_sorted) > 1 else best_img
        else:
            best_img = item.get('thumbnail') or item.get('url')
            thumb = best_img
            w, h = 1080, 1080

        return create_media_item(
            index=index,
            media_type="image",
            url=best_img,
            thumbnail=thumb,
            shortcode=shortcode,
            width=w,
            height=h,
            available=bool(best_img)
        )

def extract_from_polaris_html(html_text: str) -> dict:
    """Extracts post/carousel product_info from Instagram web page scripts."""
    if not html_text or not isinstance(html_text, str):
        return None
    try:
        from yt_dlp.utils import traverse_obj
        media = traverse_obj(html_text, (
            {_SJS_RE.findall}, ..., {json.loads},
            'require', ..., ..., ..., '__bbox', 'require',
            lambda _, v: v[0] == 'RelayPrefetchedStreamCache', ...,
            lambda _, v: v['__bbox']['result']['data']['xig_polaris_media'],
            '__bbox', 'result', 'data', 'xig_polaris_media', {dict}, any))
        return traverse_obj(media, ('if_not_gated_logged_out', {dict}))
    except Exception:
        return None

def extract_via_direct_api(url: str, cookie_string: str = None) -> dict:
    """
    Directly queries Instagram's authenticated media info API.
    Fast, reliable, and provides authentic DASH 1080p, dedicated AAC audio, and progressive streams.
    """
    match = re.search(r"/(?:share/)?(reels?|p|tv|stories)/([A-Za-z0-9_-]+)", url.strip())
    if not match:
        return None
    raw_type, shortcode = match.group(1), match.group(2)
    media_type = 'reel' if raw_type.startswith('reel') else raw_type
    media_id = shortcode_to_media_id(shortcode)

    raw_cookie = ""
    if cookie_string and len(cookie_string.strip()) > 10:
        raw_cookie = cookie_string.strip()
    elif os.path.exists(COOKIE_FILE_PATH) and os.path.getsize(COOKIE_FILE_PATH) > 10:
        try:
            with open(COOKIE_FILE_PATH, "r", encoding="utf-8") as f:
                raw_cookie = f.read().strip()
        except Exception:
            pass

    if not raw_cookie or not is_valid_instagram_cookie(raw_cookie):
        return None

    sessionid = ""
    ds_user_id = ""
    csrftoken = ""

    if "# Netscape" in raw_cookie:
        for line in raw_cookie.splitlines():
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            parts = line.split()
            if len(parts) >= 7:
                k, v = parts[5], parts[6]
                if k == 'sessionid':
                    sessionid = v
                elif k == 'ds_user_id':
                    ds_user_id = v
                elif k == 'csrftoken':
                    csrftoken = v
    else:
        if "=" not in raw_cookie and len(raw_cookie) > 10:
            raw_cookie = f"sessionid={raw_cookie}"
        for part in raw_cookie.split(";"):
            part = part.strip()
            if not part or "=" not in part:
                continue
            k, v = part.split("=", 1)
            k, v = k.strip(), v.strip()
            if k == 'sessionid':
                sessionid = v
            elif k == 'ds_user_id':
                ds_user_id = v
            elif k == 'csrftoken':
                csrftoken = v

    if not sessionid:
        return None

    if not ds_user_id and sessionid:
        user_id = sessionid.split('%3A')[0].split(':')[0]
        if user_id.isdigit():
            ds_user_id = user_id

    cookies = {'sessionid': sessionid}
    if ds_user_id:
        cookies['ds_user_id'] = ds_user_id
    if csrftoken:
        cookies['csrftoken'] = csrftoken

    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'X-IG-App-ID': '936619743392459',
        'X-ASBD-ID': '198387',
        'Accept': '*/*',
    }

    for base_url in ['https://i.instagram.com/api/v1', 'https://www.instagram.com/api/v1']:
        try:
            r = requests.get(f'{base_url}/media/{media_id}/info/', headers=headers, cookies=cookies, timeout=12, allow_redirects=False)
            loc = r.headers.get('Location', '').lower()
            if r.status_code in [301, 302, 303, 307, 308] and ('login' in loc or 'checkpoint' in loc):
                return {
                    'success': False,
                    'session_expired': True,
                    'message': 'Instagram session expired or invalid. Please update your session.'
                }
            if r.status_code in [401, 403]:
                return {
                    'success': False,
                    'session_expired': True,
                    'message': 'Instagram session expired or invalid. Please update your session.'
                }
            if r.status_code == 200:
                data = r.json()
                msg = (data.get('message') or '').lower()
                status = (data.get('status') or '').lower()
                if msg in ['login_required', 'checkpoint_required'] or 'feedback_required' in msg or status == 'fail':
                    return {
                        'success': False,
                        'session_expired': True,
                        'message': 'Instagram session expired or invalid. Please update your session.'
                    }
                items = data.get('items', [])
                if not items:
                    continue
                item = items[0]

                user = item.get('user', {})
                author = user.get('username') or user.get('full_name') or 'instagram_user'
                author_avatar = (
                    user.get('profile_pic_url')
                    or user.get('profile_pic_url_hd')
                    or (user.get('hd_profile_pic_url_info') or {}).get('url')
                    or (user.get('hd_profile_pic_versions') or [{}])[0].get('url')
                    or f"https://ui-avatars.com/api/?name={requests.utils.quote(author)}&background=e1306c&color=fff&size=128&bold=true"
                )

                caption = item.get('caption') or {}
                raw_title = caption.get('text', '') if isinstance(caption, dict) else ''
                clean_title = re.sub(r'[\r\n]+', ' ', raw_title).strip()[:100] if raw_title else ''

                imgs = item.get('image_versions2', {}).get('candidates', [])
                thumbnail = imgs[0].get('url') if imgs else 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=800&auto=format&fit=crop&q=80'

                # 1. Carousel check
                cm = item.get('carousel_media')
                if cm or item.get('media_type') == 8:
                    sub_items = cm or []
                    items_list = [parse_product_media_dict(sub, index=i+1, shortcode=shortcode) for i, sub in enumerate(sub_items)]
                    carousel_audio = extract_audio_from_media_dict(item)
                    res = {
                        'success': True,
                        'is_mock': False,
                        'media_type': 'carousel',
                        'shortcode': shortcode,
                        'title': clean_title or f'Instagram Carousel [{shortcode}]',
                        'author': author,
                        'author_avatar': author_avatar,
                        'thumbnail': items_list[0]['thumbnail'] if items_list else thumbnail,
                        'total_items': len(items_list),
                        'available_items': len([it for it in items_list if it.get('available')]),
                        'items': items_list,
                        'carousel_items': items_list,
                        'direct_link': f'https://www.instagram.com/{media_type}/{shortcode}/',
                        'source': 'instagram_direct_api',
                        'has_audio': carousel_audio['has_audio'],
                        'download_url_audio': carousel_audio['download_url_audio'],
                        'separate_audio_url': carousel_audio['separate_audio_url'],
                        'audio_title': carousel_audio['audio_title'],
                        'audio_start_offset': carousel_audio['audio_start_offset']
                    }
                    register_media_meta(shortcode, res)
                    return res

                # 2. Single Image check
                if item.get('media_type') == 1 or (not item.get('video_versions') and item.get('image_versions2')):
                    cands = item.get('image_versions2', {}).get('candidates', [])
                    cands_sorted = sorted(cands, key=lambda x: (x.get('width', 0) * x.get('height', 0)), reverse=True) if cands else []
                    best_img = cands_sorted[0].get('url') if cands_sorted else thumbnail
                    w = cands_sorted[0].get('width', 1080) if cands_sorted else 1080
                    h = cands_sorted[0].get('height', 1080) if cands_sorted else 1080
                    img_audio = extract_audio_from_media_dict(item)
                    res = {
                        'success': True,
                        'is_mock': False,
                        'media_type': 'image',
                        'shortcode': shortcode,
                        'title': clean_title or f'Instagram Post [{shortcode}]',
                        'author': author,
                        'author_avatar': author_avatar,
                        'thumbnail': best_img,
                        'image_url': best_img,
                        'download_url_hd': best_img,
                        'download_url_sd': best_img,
                        'filename': 'ClipOwn_Post.jpg',
                        'format': 'JPG (Original Quality)',
                        'resolution': f'{w} x {h}',
                        'size': '~ 2.5 MB',
                        'has_audio': img_audio['has_audio'],
                        'download_url_audio': img_audio['download_url_audio'],
                        'separate_audio_url': img_audio['separate_audio_url'],
                        'audio_title': img_audio['audio_title'],
                        'audio_start_offset': img_audio['audio_start_offset'],
                        'duration': 'N/A',
                        'duration_seconds': 0.0,
                        'direct_link': f'https://www.instagram.com/{media_type}/{shortcode}/',
                        'source': 'instagram_direct_api'
                    }
                    register_media_meta(shortcode, res)
                    return res

                # 3. Single Video / Reel
                video_hd = None
                hd_width = 1080
                hd_height = 1920
                dash_audio_url = None
                manifest = item.get('video_dash_manifest', '')
                if manifest:
                    try:
                        decoded_xml = decode_dash_manifest(manifest)
                        a_streams, v_streams = parse_dash_manifest_streams(decoded_xml)
                        if a_streams:
                            a_streams.sort(key=lambda x: (x.get('tbr') or 0, x.get('abr') or 0))
                            dash_audio_url = a_streams[-1]['url']
                        if v_streams:
                            v_streams.sort(key=lambda x: (x.get('height') or 0, x.get('tbr') or 0))
                            video_hd = v_streams[-1]['url']
                            hd_width = v_streams[-1].get('width') or 1080
                            hd_height = v_streams[-1].get('height') or 1920
                    except Exception:
                        pass

                    # Fallback to yt-dlp MPD parser if not resolved
                    if not dash_audio_url or not video_hd:
                        try:
                            ydl_inst = yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True})
                            ie = yt_dlp.extractor.common.InfoExtractor(ydl_inst)
                            mpd_doc = ie._parse_xml(manifest, shortcode)
                            dash_formats = ie._parse_mpd_formats(mpd_doc, mpd_id='dash')
                            dash_a = [f for f in dash_formats if f.get('vcodec') == 'none' or 'audio' in (f.get('format_note') or '').lower() or (f.get('acodec') and f.get('acodec') != 'none')]
                            dash_v = [f for f in dash_formats if (f.get('height') or 0) > 0 or 'video' in (f.get('format_note') or '').lower()]
                            if dash_a and not dash_audio_url:
                                dash_a.sort(key=lambda x: (x.get('tbr') or 0, x.get('abr') or 0))
                                dash_audio_url = dash_a[-1]['url']
                            if dash_v and not video_hd:
                                dash_v.sort(key=lambda x: (x.get('height') or 0, x.get('tbr') or 0))
                                video_hd = dash_v[-1]['url']
                                hd_width = dash_v[-1].get('width') or 1080
                                hd_height = dash_v[-1].get('height') or 1920
                        except Exception:
                            pass

                versions = item.get('video_versions', [])
                video_sd = versions[0].get('url') if versions else video_hd
                if not video_hd and versions:
                    video_hd = versions[0].get('url')
                    hd_width = versions[0].get('width') or 720
                    hd_height = versions[0].get('height') or 1280

                # Extract music track info for fallback if DASH audio is absent
                clips = item.get('clips_metadata') or {}
                music_info = clips.get('music_info') or {}
                music_asset = music_info.get('music_asset_info') or {}
                music_consumption = music_info.get('music_consumption_info') or {}
                music_url = music_asset.get('fast_start_progressive_download_url') or music_asset.get('progressive_download_url')
                start_ms = music_consumption.get('audio_asset_start_time_in_ms', 0) or 0

                # Also check original_sound_info for audio asset start time or stream URL
                orig_sound = clips.get('original_sound_info') or {}
                orig_consumption = orig_sound.get('consumption_info') or {}
                if not start_ms:
                    start_ms = (
                        orig_sound.get('audio_asset_start_time_in_ms')
                        or orig_consumption.get('audio_asset_start_time_in_ms')
                        or orig_sound.get('start_time_in_ms')
                        or 0
                    )
                if not music_url:
                    music_url = orig_sound.get('progressive_download_url')

                # Prioritize master DASH audio stream: contains voice + mixed background music!
                if dash_audio_url:
                    best_audio_url = dash_audio_url
                    separate_audio_url = dash_audio_url
                    audio_start_offset = 0.0
                elif music_url and start_ms:
                    best_audio_url = music_url
                    separate_audio_url = music_url
                    audio_start_offset = round(float(start_ms) / 1000.0, 3)
                elif music_url:
                    best_audio_url = music_url
                    separate_audio_url = music_url
                    audio_start_offset = 0.0
                else:
                    best_audio_url = None
                    separate_audio_url = None
                    audio_start_offset = 0.0

                user = item.get('user', {})
                author = user.get('username') or user.get('full_name') or 'instagram_user'
                author_avatar = (
                    user.get('profile_pic_url')
                    or user.get('profile_pic_url_hd')
                    or (user.get('hd_profile_pic_url_info') or {}).get('url')
                    or (user.get('hd_profile_pic_versions') or [{}])[0].get('url')
                    or f"https://ui-avatars.com/api/?name={requests.utils.quote(author)}&background=e1306c&color=fff&size=128&bold=true"
                )

                caption = item.get('caption') or {}
                raw_title = caption.get('text', '') if isinstance(caption, dict) else ''
                clean_title = re.sub(r'[\r\n]+', ' ', raw_title).strip()[:100] if raw_title else f'Instagram Reel [{shortcode}]'

                imgs = item.get('image_versions2', {}).get('candidates', [])
                thumbnail = imgs[0].get('url') if imgs else 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=800&auto=format&fit=crop&q=80'

                raw_duration = float(item.get('video_duration', 30.0) or 30.0)
                duration = format_duration(raw_duration)

                res = {
                    'success': True,
                    'is_mock': False,
                    'media_type': 'reel' if raw_type.startswith('reel') else 'video',
                    'shortcode': shortcode,
                    'title': clean_title or f'Instagram Reel [{shortcode}]',
                    'author': author,
                    'author_avatar': author_avatar,
                    'thumbnail': thumbnail,
                    'duration': duration,
                    'duration_seconds': max(1.0, round(raw_duration, 1)),
                    'audio_start_offset': audio_start_offset,
                    'format': 'MP4 (H.264)',
                    'resolution': f'{hd_width} x {hd_height}',
                    'size': '~ 18.5 MB',
                    'has_audio': bool(best_audio_url),
                    'dash_audio_url': dash_audio_url,
                    'auth_required': not bool(best_audio_url),
                    'download_url_hd': video_hd,
                    'download_url_sd': video_sd,
                    'download_url_audio': best_audio_url,
                    'separate_audio_url': separate_audio_url,
                    'sd_audio_url': None,
                    'preview_url': video_sd,
                    'direct_link': f'https://www.instagram.com/{media_type}/{shortcode}/',
                    'source': 'instagram_direct_api'
                }
                register_media_meta(shortcode, res)
                return res
        except Exception:
            continue
    return None

def clean_instagram_url(url: str) -> str:
    """
    Sanitizes and normalizes an Instagram URL by stripping tracking queries.
    e.g. https://www.instagram.com/reel/Dcp3JkzJTA6/?utm_source=... -> https://www.instagram.com/reel/Dcp3JkzJTA6/
    """
    clean = url.strip()
    match = re.search(r"/(?:share/)?(reels?|p|tv|stories)/([A-Za-z0-9_-]+)", clean)
    if match:
        raw_type = match.group(1)
        media_type = 'reel' if raw_type.startswith('reel') else raw_type
        shortcode = match.group(2)
        return f"https://www.instagram.com/{media_type}/{shortcode}/", shortcode
    # Fallback to stripping query params
    return clean.split('?')[0].rstrip('/') + '/', ""

def extract_via_ytdlp(url: str, cookie_string: str = None) -> dict:
    """
    Extracts authentic Instagram media via yt-dlp by parsing the web DASH manifest.
    This extracts the complete master audio stream containing the creator's speaking voice + synchronized BGM!
    """
    normalized_url, shortcode = clean_instagram_url(url)
    effective_cookie = cookie_string
    if not effective_cookie and os.path.exists(COOKIE_FILE_PATH) and os.path.getsize(COOKIE_FILE_PATH) > 10:
        try:
            with open(COOKIE_FILE_PATH, "r", encoding="utf-8") as f:
                content = f.read().strip()
                if is_valid_instagram_cookie(content):
                    effective_cookie = content
                else:
                    try:
                        os.remove(COOKIE_FILE_PATH)
                    except OSError:
                        pass
        except Exception:
            pass

    if effective_cookie and not is_valid_instagram_cookie(effective_cookie):
        effective_cookie = None

    ffmpeg_bin = ensure_ffmpeg()

    # Pass 1: Try without cookies first (web player gets complete master audio track with voice + BGM)
    # Pass 2: If restricted/login required, try with cookies (only if valid sessionid is present)
    cookie_attempts = [None]
    if effective_cookie:
        cookie_attempts.append(effective_cookie)

    first_pass_res = None
    last_error = None
    for cookie_try in cookie_attempts:
        ydl_opts = {
            'quiet': True,
            'skip_download': True,
            'no_warnings': True,
            'ffmpeg_location': ffmpeg_bin,
        }
        if CHROME_IMPERSONATE_TARGET:
            ydl_opts['impersonate'] = CHROME_IMPERSONATE_TARGET
        else:
            ydl_opts['http_headers'] = BROWSER_HEADERS

        cookie_temp_file = None
        if cookie_try and is_valid_instagram_cookie(cookie_try):
            cookie_temp_file = create_netscape_cookiefile(cookie_try.strip())
            ydl_opts['cookiefile'] = cookie_temp_file

        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(normalized_url, download=False)

                if not info:
                    continue

                # A. Handle Carousel (yt-dlp playlist)
                if info.get('_type') == 'playlist':
                    entries = list(info.get('entries') or [])
                    if entries:
                        items_list = []
                        for i, e in enumerate(entries):
                            if e.get('formats'):
                                v_formats = e['formats']
                                v_hd = v_formats[-1].get('url')
                                v_sd = v_formats[0].get('url')
                                w = v_formats[-1].get('width', 1080) or 1080
                                h = v_formats[-1].get('height', 1920) or 1920
                                th = e.get('thumbnail')
                                dur = format_duration(e.get('duration', 30.0))
                                dur_sec = float(e.get('duration', 30.0) or 30.0)
                                a_formats = [f for f in v_formats if str(f.get('format_id', '')).endswith('a') or (f.get('vcodec') == 'none' and f.get('acodec') != 'none')]
                                best_a = a_formats[-1]['url'] if a_formats else None
                                items_list.append(create_media_item(
                                    index=i+1,
                                    media_type="video",
                                    url=v_hd,
                                    thumbnail=th,
                                    shortcode=shortcode,
                                    width=w,
                                    height=h,
                                    duration=dur,
                                    duration_seconds=dur_sec,
                                    has_audio=bool(best_a),
                                    download_url_audio=best_a,
                                    separate_audio_url=best_a,
                                    download_url_sd=v_sd,
                                    available=bool(v_hd)
                                ))
                            else:
                                thumbs = e.get('thumbnails') or []
                                best_img = thumbs[-1].get('url') if thumbs else e.get('url')
                                items_list.append(create_media_item(
                                    index=i+1,
                                    media_type="image",
                                    url=best_img,
                                    thumbnail=best_img,
                                    shortcode=shortcode,
                                    width=1080,
                                    height=1080,
                                    available=bool(best_img)
                                ))
                        title = info.get('title') or f"Instagram Carousel [{shortcode}]"
                        author = info.get('channel') or info.get('uploader') or 'instagram_user'
                        carousel_audio = None
                        for it in items_list:
                            if it.get('has_audio') and it.get('download_url_audio'):
                                carousel_audio = it['download_url_audio']
                                break
                        res = {
                            "success": True,
                            "is_mock": False,
                            "media_type": "carousel",
                            "shortcode": shortcode,
                            "title": re.sub(r'[\r\n]+', ' ', title).strip()[:100],
                            "author": author,
                            "author_avatar": f"https://ui-avatars.com/api/?name={requests.utils.quote(str(author))}&background=e1306c&color=fff&size=128&bold=true",
                            "thumbnail": items_list[0]['thumbnail'] if items_list else '',
                            "total_items": len(items_list),
                            "available_items": len([x for x in items_list if x.get('available')]),
                            "items": items_list,
                            "carousel_items": items_list,
                            "direct_link": normalized_url,
                            "source": "instagram_ytdlp",
                            "has_audio": bool(carousel_audio),
                            "download_url_audio": carousel_audio,
                            "separate_audio_url": carousel_audio,
                            "audio_title": "Carousel Audio" if carousel_audio else "",
                            "audio_start_offset": 0.0
                        }
                        register_media_meta(shortcode, res)
                        return res

                formats = info.get('formats', [])

                # B. Handle Single Image Post
                if not formats and (info.get('thumbnails') or info.get('url')):
                    thumbs = info.get('thumbnails') or []
                    best_img = thumbs[-1].get('url') if thumbs else info.get('url')
                    title = info.get('title') or f"Instagram Post [{shortcode}]"
                    author = info.get('channel') or info.get('uploader') or 'instagram_user'
                    res = {
                        "success": True,
                        "is_mock": False,
                        "media_type": "image",
                        "shortcode": shortcode,
                        "title": re.sub(r'[\r\n]+', ' ', title).strip()[:100],
                        "author": author,
                        "author_avatar": f"https://ui-avatars.com/api/?name={requests.utils.quote(str(author))}&background=e1306c&color=fff&size=128&bold=true",
                        "thumbnail": best_img,
                        "image_url": best_img,
                        "download_url_hd": best_img,
                        "download_url_sd": best_img,
                        "filename": "ClipOwn_Post.jpg",
                        "format": "JPG (Original Quality)",
                        "resolution": "1080 x 1080",
                        "size": "~ 2.5 MB",
                        "has_audio": False,
                        "duration": "N/A",
                        "duration_seconds": 0.0,
                        "direct_link": normalized_url,
                        "source": "instagram_ytdlp"
                    }
                    register_media_meta(shortcode, res)
                    return res

            # 1. Dedicated audio streams (master audio with speaking voice + mixed BGM)
            audio_formats = [
                f for f in formats
                if f.get('url') and (
                    str(f.get('format_id', '')).endswith('a')
                    or (f.get('vcodec') == 'none' and f.get('acodec') and f.get('acodec') != 'none')
                )
            ]

            # 2. Progressive streams (may contain video only on cloud hosts or video+audio)
            progressive_formats = [
                f for f in formats
                if f.get('url') and (
                    str(f.get('format_id', '')) in ['0', '1', '2', '3']
                    or 'progressive' in f.get('url', '').lower()
                    or (f.get('format_note') != 'DASH video' and not str(f.get('format_id', '')).endswith(('v', 'a')))
                )
            ]

            # Progressive streams that GENUINELY contain an audio track
            progressive_audio_formats = [
                f for f in progressive_formats
                if f.get('acodec') and f.get('acodec') != 'none'
            ]

            # 3. DASH video-only streams (e.g. 1080p, requires audio track mux)
            dash_video_formats = [
                f for f in formats
                if f.get('url') and (
                    str(f.get('format_id', '')).endswith('v')
                    or f.get('format_note') == 'DASH video'
                    or (f.get('acodec') == 'none' and f.get('vcodec') and f.get('vcodec') != 'none' and str(f.get('format_id', '')) not in ['0', '1', '2', '3'])
                )
            ]

            audio_start_offset = 0.0
            # If yt-dlp did not extract dedicated audio, fallback to direct MPD XML extraction from HTML
            if not audio_formats and not progressive_audio_formats:
                try:
                    html_text = ""
                    c_cookies = {}
                    if cookie_try and is_valid_instagram_cookie(cookie_try):
                        for part in cookie_try.split(';'):
                            if '=' in part:
                                ck, cv = part.strip().split('=', 1)
                                c_cookies[ck.strip()] = cv.strip()
                    if curl_requests:
                        try:
                            r_curl = curl_requests.get(
                                normalized_url,
                                impersonate="chrome",
                                cookies=c_cookies if c_cookies else None,
                                timeout=15
                            )
                            if r_curl.status_code == 200 and len(r_curl.text) > 1000:
                                html_text = r_curl.text
                        except Exception:
                            pass
                    if not html_text:
                        try:
                            r_page = requests.get(normalized_url, headers=BROWSER_HEADERS, timeout=12)
                            if r_page.status_code == 200:
                                html_text = r_page.text
                        except Exception:
                            pass

                    if html_text:
                        # 1. Parse video_dash_manifest for dedicated master audio track
                        dash_pattern = re.compile(r'"video_dash_manifest":\s*"((?:\\.|[^"\\])*)"')
                        for manifest_raw in dash_pattern.findall(html_text):
                            try:
                                xml_content = decode_dash_manifest(manifest_raw)
                                a_streams, v_streams = parse_dash_manifest_streams(xml_content)
                                if a_streams:
                                    audio_formats.extend(a_streams)
                                if v_streams and not dash_video_formats:
                                    dash_video_formats.extend(v_streams)
                            except Exception:
                                pass

                        # 2. If DASH audio still absent, parse music_info / original_sound_info CDN URL
                        if not audio_formats:
                            music_match = re.search(r'"(?:progressive_download_url|fast_start_progressive_download_url)":\s*"([^"]+)"', html_text)
                            if music_match:
                                m_url = music_match.group(1).replace('\\u0026', '&').replace('\\/', '/')
                                if m_url.startswith('http'):
                                    audio_formats.append({
                                        'format_id': 'audio-music',
                                        'url': m_url,
                                        'vcodec': 'none',
                                        'acodec': 'mp4a.40.5',
                                        'tbr': 128,
                                        'abr': 128,
                                        'ext': 'm4a',
                                        'format_note': 'Direct Audio Track'
                                    })

                        # 3. Auto-detect music start offset if present
                        start_ms_match = re.search(r'"audio_asset_start_time_in_ms":\s*(\d+)', html_text)
                        if start_ms_match and int(start_ms_match.group(1)) > 0:
                            audio_start_offset = round(float(start_ms_match.group(1)) / 1000.0, 3)
                except Exception:
                    pass

            if audio_formats:
                audio_formats.sort(key=lambda x: (x.get('tbr') or 0, x.get('abr') or 0))

            if dash_video_formats:
                dash_video_formats.sort(key=lambda x: (x.get('height') or 0, x.get('tbr') or 0))

            # General video formats (fallback)
            any_video_formats = [
                f for f in formats
                if f.get('url') and (f.get('vcodec') != 'none' or 'v' in str(f.get('format_id', '')))
            ]

            # Determine best audio URL:
            # 1. Dedicated master audio stream (contains voice + BGM!) is highest priority!
            # 2. Progressive format URL ONLY if acodec is genuinely present and not 'none'
            if audio_formats:
                best_audio_url = audio_formats[-1]['url']
                has_dedicated_audio = True
            elif progressive_audio_formats:
                best_audio_url = progressive_audio_formats[-1]['url']
                has_dedicated_audio = False
            else:
                best_audio_url = None
                has_dedicated_audio = False

            has_audio = (best_audio_url is not None)

            # Determine HD video stream
            if dash_video_formats:
                best_dash = dash_video_formats[-1]
                video_hd = best_dash['url']
                hd_height = best_dash.get('height') or 1080
                hd_width = best_dash.get('width') or 1920
                separate_audio_url = best_audio_url if has_audio else None
            elif progressive_formats:
                video_hd = progressive_formats[-1]['url']
                hd_height = progressive_formats[-1].get('height') or 720
                hd_width = progressive_formats[-1].get('width') or 1280
                # If progressive format lacks audio, but we have dedicated master audio, attach it for muxing!
                if has_dedicated_audio and not progressive_audio_formats:
                    separate_audio_url = best_audio_url
                else:
                    separate_audio_url = None
            elif any_video_formats:
                video_hd = any_video_formats[-1]['url']
                hd_height = any_video_formats[-1].get('height') or 720
                hd_width = any_video_formats[-1].get('width') or 1280
                separate_audio_url = best_audio_url if has_audio else None
            else:
                video_hd = info.get('url')
                hd_height = info.get('height') or 1080
                hd_width = info.get('width') or 1920
                separate_audio_url = best_audio_url if has_audio else None

            # Determine SD video stream
            if progressive_formats:
                video_sd = progressive_formats[0]['url']
            elif dash_video_formats:
                video_sd = dash_video_formats[0]['url']
            else:
                video_sd = video_hd

            # If SD video lacks audio, but we have dedicated audio stream, set sd_audio_url
            sd_audio_url = best_audio_url if (has_dedicated_audio and not progressive_audio_formats) else None

            preview_url = video_sd or video_hd

            title = info.get('title') or info.get('description') or f"Instagram Reel [{shortcode}]"
            title = re.sub(r'[\r\n]+', ' ', title).strip()[:100]

            author = info.get('channel') or info.get('uploader') or 'instagram_user'
            thumbnail = info.get('thumbnail')

            raw_duration = info.get('duration')
            if not raw_duration or raw_duration <= 0:
                raw_duration = 30.0
            duration = format_duration(raw_duration)
            resolution = f"{hd_width} x {hd_height}"
            size = format_filesize(info.get('filesize') or info.get('filesize_approx'))

            res = {
                "success": True,
                "is_mock": False,
                "media_type": "reel" if "reel" in normalized_url else "video",
                "shortcode": shortcode,
                "title": title,
                "author": author,
                "author_avatar": f"https://ui-avatars.com/api/?name={requests.utils.quote(str(author))}&background=e1306c&color=fff&size=128&bold=true",
                "thumbnail": thumbnail,
                "duration": duration,
                "duration_seconds": max(1.0, round(raw_duration, 1)),
                "audio_start_offset": audio_start_offset,
                "format": "MP4 (H.264)",
                "resolution": resolution,
                "size": size,
                "has_audio": has_audio,
                "auth_required": not has_audio,
                "download_url_hd": video_hd,
                "download_url_sd": video_sd,
                "download_url_audio": best_audio_url,
                "separate_audio_url": separate_audio_url,
                "sd_audio_url": sd_audio_url,
                "preview_url": preview_url,
                "direct_link": normalized_url,
                "source": "instagram_ytdlp"
            }

            # If pass 1 (unauthenticated) did not get dedicated DASH audio, preserve it and retry with cookies if available
            if not audio_formats and cookie_try is None and len(cookie_attempts) > 1:
                first_pass_res = res
                continue

            register_media_meta(shortcode, res)
            return res
        except Exception as e:
            last_error = e
            # If cookie attempt failed with JSONDecodeError or anything, return the successful first pass!
            if first_pass_res:
                register_media_meta(shortcode, first_pass_res)
                return first_pass_res
            continue
        finally:
            if cookie_temp_file and os.path.exists(cookie_temp_file):
                try:
                    os.remove(cookie_temp_file)
                except OSError:
                    pass

    # If all passes completed and we had a valid first pass result, return it!
    if first_pass_res:
        register_media_meta(shortcode, first_pass_res)
        return first_pass_res

    # Before failing, attempt Polaris web extraction for carousels, image posts, or videos
    try:
        page_html = ""
        if curl_requests:
            try:
                r_c = curl_requests.get(normalized_url, impersonate="chrome", timeout=12)
                if r_c.status_code == 200 and len(r_c.text) > 1000:
                    page_html = r_c.text
            except Exception:
                pass
        if not page_html:
            r_p = requests.get(normalized_url, headers=BROWSER_HEADERS, timeout=12)
            if r_p.status_code == 200:
                page_html = r_p.text

        if page_html:
            prod = extract_from_polaris_html(page_html)
            if prod:
                user = prod.get('user') or {}
                author = user.get('username') or user.get('full_name') or 'instagram_user'
                author_avatar = user.get('profile_pic_url') or f"https://ui-avatars.com/api/?name={requests.utils.quote(author)}&background=e1306c&color=fff&size=128&bold=true"
                cap = prod.get('caption', {}).get('text') if isinstance(prod.get('caption'), dict) else ''
                clean_title = re.sub(r'[\r\n]+', ' ', cap).strip()[:100] if cap else ''

                cm = prod.get('carousel_media')
                if cm or prod.get('media_type') == 8:
                    items_list = [parse_product_media_dict(sub, index=i+1, shortcode=shortcode) for i, sub in enumerate(cm or [])]
                    carousel_audio = extract_audio_from_media_dict(prod)
                    res = {
                        "success": True,
                        "is_mock": False,
                        "media_type": "carousel",
                        "shortcode": shortcode,
                        "title": clean_title or f"Instagram Carousel [{shortcode}]",
                        "author": author,
                        "author_avatar": author_avatar,
                        "thumbnail": items_list[0]['thumbnail'] if items_list else '',
                        "total_items": len(items_list),
                        "available_items": len([x for x in items_list if x.get('available')]),
                        "items": items_list,
                        "carousel_items": items_list,
                        "direct_link": normalized_url,
                        "source": "instagram_polaris_web",
                        "has_audio": carousel_audio['has_audio'],
                        "download_url_audio": carousel_audio['download_url_audio'],
                        "separate_audio_url": carousel_audio['separate_audio_url'],
                        "audio_title": carousel_audio['audio_title'],
                        "audio_start_offset": carousel_audio['audio_start_offset']
                    }
                    register_media_meta(shortcode, res)
                    return res
                elif prod.get('media_type') == 1 or (not prod.get('video_versions') and prod.get('image_versions2')):
                    cands = prod.get('image_versions2', {}).get('candidates', [])
                    cands_sorted = sorted(cands, key=lambda x: (x.get('width', 0) * x.get('height', 0)), reverse=True) if cands else []
                    best_img = cands_sorted[0].get('url') if cands_sorted else ''
                    w = cands_sorted[0].get('width', 1080) if cands_sorted else 1080
                    h = cands_sorted[0].get('height', 1080) if cands_sorted else 1080
                    img_audio = extract_audio_from_media_dict(prod)
                    res = {
                        "success": True,
                        "is_mock": False,
                        "media_type": "image",
                        "shortcode": shortcode,
                        "title": clean_title or f"Instagram Post [{shortcode}]",
                        "author": author,
                        "author_avatar": author_avatar,
                        "thumbnail": best_img,
                        "image_url": best_img,
                        "download_url_hd": best_img,
                        "download_url_sd": best_img,
                        "filename": "ClipOwn_Post.jpg",
                        "format": "JPG (Original Quality)",
                        "resolution": f"{w} x {h}",
                        "size": "~ 2.5 MB",
                        "has_audio": img_audio['has_audio'],
                        "download_url_audio": img_audio['download_url_audio'],
                        "separate_audio_url": img_audio['separate_audio_url'],
                        "audio_title": img_audio['audio_title'],
                        "audio_start_offset": img_audio['audio_start_offset'],
                        "duration": "N/A",
                        "duration_seconds": 0.0,
                        "direct_link": normalized_url,
                        "source": "instagram_polaris_web"
                    }
                    register_media_meta(shortcode, res)
                    return res
                elif prod.get('video_versions'):
                    single_v = parse_product_media_dict(prod, index=1, shortcode=shortcode)
                    res = {
                        "success": True,
                        "is_mock": False,
                        "media_type": "video",
                        "shortcode": shortcode,
                        "title": clean_title or f"Instagram Video [{shortcode}]",
                        "author": author,
                        "author_avatar": author_avatar,
                        "thumbnail": single_v.get('thumbnail'),
                        "duration": single_v.get('duration', '0:30'),
                        "duration_seconds": single_v.get('duration_seconds', 30.0),
                        "audio_start_offset": 0.0,
                        "format": "MP4 (H.264)",
                        "resolution": single_v.get('resolution', '1080 x 1920'),
                        "size": "~ 15 MB",
                        "has_audio": single_v.get('has_audio', False),
                        "auth_required": not single_v.get('has_audio', False),
                        "download_url_hd": single_v.get('download_url_hd'),
                        "download_url_sd": single_v.get('download_url_sd'),
                        "download_url_audio": single_v.get('download_url_audio'),
                        "separate_audio_url": single_v.get('separate_audio_url'),
                        "sd_audio_url": None,
                        "preview_url": single_v.get('download_url_sd') or single_v.get('download_url_hd'),
                        "direct_link": normalized_url,
                        "source": "instagram_polaris_web"
                    }
                    register_media_meta(shortcode, res)
                    return res
    except Exception:
        pass

    err_text = str(last_error) if last_error else "Unknown error"
    if effective_cookie and any(term in err_text.lower() for term in ["login", "checkpoint", "unauthorized", "expecting value in ''"]):
        return {
            "success": False,
            "session_expired": True,
            "message": "Instagram session expired or invalid. Please update your session."
        }
    elif "jsondecodeerror" in err_text.lower() or "expecting value in ''" in err_text.lower() or "empty media response" in err_text.lower():
        msg = "Instagram temporarily restricted access for this post on unauthenticated requests. Please add an Instagram session cookie in Settings to download."
    elif "login" in err_text.lower() or "private" in err_text.lower():
        msg = "This Instagram video is restricted or from a private account. Please add your session cookie in Settings to download."
    else:
        msg = f"Failed to extract media: {err_text.splitlines()[-1] if err_text else 'Unknown error'}"

    return {
        "success": False,
        "message": msg,
        "error_detail": err_text
    }


def extract_instagram_media(url: str, cookie_string: str = None) -> dict:
    """
    Extracts authentic Instagram media information and direct CDN video stream URLs.
    Prioritizes full master audio stream extraction (speaking voice + mixed BGM)
    via web manifest, with authenticated direct API fallback for gated/private posts.
    """
    if not url or "instagram.com" not in str(url).lower():
        return {
            "success": False,
            "message": "Invalid Instagram URL. Only Instagram links are supported."
        }

    normalized_url, shortcode = clean_instagram_url(url)

    effective_cookie = cookie_string
    if not effective_cookie and os.path.exists(COOKIE_FILE_PATH) and os.path.getsize(COOKIE_FILE_PATH) > 10:
        try:
            with open(COOKIE_FILE_PATH, "r", encoding="utf-8") as f:
                content = f.read().strip()
                if is_valid_instagram_cookie(content):
                    effective_cookie = content
        except Exception:
            pass

    if effective_cookie and not is_valid_instagram_cookie(effective_cookie):
        effective_cookie = None

    # 1. First, check direct authenticated API if cookies are available (retrieves HD profile pic, caption, etc.)
    direct_res = None
    if effective_cookie and len(effective_cookie.strip()) > 10:
        try:
            direct_res = extract_via_direct_api(normalized_url, effective_cookie)
            if direct_res and direct_res.get('session_expired'):
                return direct_res
        except Exception as e:
            print(f"Direct API extraction attempt skipped: {e}")

    # If direct_res found carousel, image, or authentic master DASH audio stream:
    if direct_res and direct_res.get('success'):
        if direct_res.get('media_type') in ['carousel', 'image'] or direct_res.get('dash_audio_url'):
            register_media_meta(shortcode, direct_res)
            return direct_res

    # 2. Extract via yt-dlp:
    # yt-dlp extracts the web DASH manifest which contains the complete rendered master audio stream
    # with the creator's speaking voice + synchronized BGM!
    yt_res = extract_via_ytdlp(normalized_url, effective_cookie)
    if yt_res and yt_res.get('session_expired'):
        return yt_res
    if yt_res and yt_res.get('success') and (yt_res.get('has_audio') or yt_res.get('media_type') in ['carousel', 'image']):
        # If direct_res had authentic metadata (HD avatar, real username, exact duration), attach to yt_res
        if direct_res and direct_res.get('success'):
            if direct_res.get('author_avatar') and direct_res['author_avatar'].startswith('http'):
                yt_res['author_avatar'] = direct_res['author_avatar']
            if direct_res.get('duration_seconds') and direct_res['duration_seconds'] > 0:
                yt_res['duration_seconds'] = direct_res['duration_seconds']
                if direct_res.get('duration'):
                    yt_res['duration'] = direct_res['duration']
            if direct_res.get('author') and direct_res['author'] != 'instagram_user':
                yt_res['author'] = direct_res['author']
        register_media_meta(shortcode, yt_res)
        return yt_res

    # 3. If yt-dlp failed (e.g. login required, rate limit, private reel) or lacked audio:
    # fall back to direct_res
    if direct_res and direct_res.get('success'):
        register_media_meta(shortcode, direct_res)
        return direct_res

    # 4. Fallback to yt_res even if audio was absent
    if yt_res and yt_res.get('success'):
        register_media_meta(shortcode, yt_res)
        return yt_res

    return yt_res or {
        "success": False,
        "message": "Could not retrieve media details from Instagram. Please ensure the post is public or add cookies."
    }
