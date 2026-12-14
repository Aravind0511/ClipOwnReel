/**
 * ClipOwn Reusable Platform & URL Detection Service
 * Validates hostnames, normalizes URLs, and routes users to the right ClipOwn product.
 */
(function (global) {
    'use strict';

    const MAX_URL_LENGTH = 2048;

    const INSTAGRAM_HOSTS = new Set([
        'instagram.com',
        'www.instagram.com',
        'm.instagram.com',
        'instagr.am',
        'www.instagr.am',
    ]);

    const YOUTUBE_HOSTS = new Set([
        'youtube.com',
        'www.youtube.com',
        'm.youtube.com',
        'music.youtube.com',
        'youtu.be',
        'www.youtu.be',
        'youtube-nocookie.com',
        'www.youtube-nocookie.com',
    ]);

    const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
    const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;
    const DANGEROUS_SCHEME_RE = /^(javascript|data|vbscript|file):/i;
    const DOMAIN_LIKE_RE = /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([:/?#].*)?$/;

    function looksLikeUrl(raw) {
        const trimmed = String(raw || '').trim();
        if (!trimmed || /\s/.test(trimmed)) return false;
        if (DANGEROUS_SCHEME_RE.test(trimmed)) return true;
        if (SCHEME_RE.test(trimmed)) return true;
        return DOMAIN_LIKE_RE.test(trimmed);
    }

    function parseSafeHttpUrl(raw) {
        const candidate = String(raw || '').trim();
        if (!candidate || candidate.length > MAX_URL_LENGTH) return null;
        if (/[\r\n\x00\s]/.test(candidate)) return null;

        let withScheme = candidate;
        if (SCHEME_RE.test(candidate)) {
            if (!/^https?:\/\//i.test(candidate)) return null;
        } else {
            withScheme = 'https://' + candidate;
        }

        try {
            const parsed = new URL(withScheme);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
            if (parsed.username || parsed.password) return null;
            const host = (parsed.hostname || '').toLowerCase().replace(/\.+$/, '');
            if (!host || !host.includes('.')) return null;
            return parsed;
        } catch (_) {
            return null;
        }
    }

    function extractYouTubeVideoId(parsed) {
        if (!parsed) return null;
        const host = (parsed.hostname || '').toLowerCase().replace(/\.+$/, '');
        if (!YOUTUBE_HOSTS.has(host)) return null;

        const parts = parsed.pathname.split('/').filter(Boolean);
        if (host === 'youtu.be' || host === 'www.youtu.be') {
            return parts[0] && YOUTUBE_ID_RE.test(parts[0]) ? parts[0] : null;
        }

        if (parsed.pathname === '/watch' || parsed.pathname === '/watch/') {
            const vid = (parsed.searchParams.get('v') || '').trim();
            return YOUTUBE_ID_RE.test(vid) ? vid : null;
        }

        if (parts.length >= 2 && ['shorts', 'live', 'embed', 'v'].includes(parts[0])) {
            const vid = parts[1].trim();
            return YOUTUBE_ID_RE.test(vid) ? vid : null;
        }

        return null;
    }

    function detect(rawInput) {
        const text = String(rawInput || '').trim();
        if (!text) {
            return {
                valid: false,
                platform: 'empty',
                contentType: 'empty',
                label: 'Paste a link or enter a search phrase',
                route: null,
                normalizedUrl: null,
                videoId: null,
                isSearch: false,
                error: 'Please paste an Instagram or YouTube URL, or type a search phrase.',
            };
        }

        if (text.length > MAX_URL_LENGTH) {
            return {
                valid: false,
                platform: 'invalid',
                contentType: 'oversized',
                label: 'Input too long',
                route: null,
                normalizedUrl: null,
                videoId: null,
                isSearch: false,
                error: `Input exceeds maximum length (${MAX_URL_LENGTH} characters).`,
            };
        }

        if (!looksLikeUrl(text)) {
            return {
                valid: true,
                platform: 'search',
                contentType: 'search_phrase',
                label: 'Search in ClipOwn Music',
                route: '/music',
                normalizedUrl: null,
                videoId: null,
                isSearch: true,
                query: text,
                error: null,
            };
        }

        const parsed = parseSafeHttpUrl(text);
        if (!parsed) {
            return {
                valid: false,
                platform: 'unsupported',
                contentType: 'invalid_url',
                label: 'Invalid URL',
                route: null,
                normalizedUrl: null,
                videoId: null,
                isSearch: false,
                error: 'Invalid or malformed URL. Please check the link and try again.',
            };
        }

        const host = (parsed.hostname || '').toLowerCase().replace(/\.+$/, '');
        const normalized = `https://${host}${parsed.port ? ':' + parsed.port : ''}${parsed.pathname || '/'}${parsed.search || ''}`;

        if (INSTAGRAM_HOSTS.has(host)) {
            const path = (parsed.pathname || '/').toLowerCase();
            let contentType = 'instagram_media';
            let label = 'Instagram Link';
            if (path.startsWith('/reel/') || path.startsWith('/reels/')) {
                contentType = 'instagram_reel';
                label = 'Instagram Reel';
            } else if (path.startsWith('/p/')) {
                contentType = 'instagram_post';
                label = 'Instagram Post / Carousel';
            } else if (path.startsWith('/tv/')) {
                contentType = 'instagram_igtv';
                label = 'Instagram IGTV';
            } else if (path.startsWith('/stories/')) {
                contentType = 'instagram_story';
                label = 'Instagram Story';
            }

            return {
                valid: true,
                platform: 'instagram',
                contentType,
                label,
                route: '/reels',
                normalizedUrl: normalized,
                videoId: null,
                isSearch: false,
                error: null,
            };
        }

        if (YOUTUBE_HOSTS.has(host)) {
            const videoId = extractYouTubeVideoId(parsed);
            if (!videoId) {
                return {
                    valid: false,
                    platform: 'youtube',
                    contentType: 'youtube_unsupported',
                    label: 'Unsupported YouTube Link',
                    route: '/youtube',
                    normalizedUrl: normalized,
                    videoId: null,
                    isSearch: false,
                    error: 'Please paste a valid YouTube video, Shorts, Live, Embed, or youtu.be link.',
                };
            }

            const path = (parsed.pathname || '/').toLowerCase();
            let contentType = 'youtube_video';
            let label = 'YouTube Video';
            if (path.startsWith('/shorts/')) {
                contentType = 'youtube_shorts';
                label = 'YouTube Shorts';
            } else if (path.startsWith('/live/')) {
                contentType = 'youtube_live';
                label = 'YouTube Live';
            } else if (path.startsWith('/embed/')) {
                contentType = 'youtube_embed';
                label = 'YouTube Embed';
            }

            return {
                valid: true,
                platform: 'youtube',
                contentType,
                label,
                route: '/youtube',
                normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
                videoId,
                isSearch: false,
                error: null,
            };
        }

        return {
            valid: false,
            platform: 'unsupported',
            contentType: 'unknown_domain',
            label: 'Unsupported Link',
            route: null,
            normalizedUrl: normalized,
            videoId: null,
            isSearch: false,
            error: `Links from "${host}" are not supported yet. Try an Instagram Reel/Post or YouTube link.`,
        };
    }

    function buildTargetUrl(detection) {
        if (!detection || !detection.valid || !detection.route) return null;
        if (detection.isSearch && detection.query) {
            return `${detection.route}?q=${encodeURIComponent(detection.query)}`;
        }
        if (detection.normalizedUrl) {
            return `${detection.route}?url=${encodeURIComponent(detection.normalizedUrl)}`;
        }
        return detection.route;
    }

    global.ClipOwnURLDetector = Object.freeze({
        detect,
        buildTargetUrl,
        isInstagramHost: (h) => INSTAGRAM_HOSTS.has(String(h || '').toLowerCase().replace(/\.+$/, '')),
        isYouTubeHost: (h) => YOUTUBE_HOSTS.has(String(h || '').toLowerCase().replace(/\.+$/, '')),
    });
})(window);
