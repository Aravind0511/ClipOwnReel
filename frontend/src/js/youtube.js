/**
 * ClipOwn YouTube Product Controller
 * - Official YouTube Data API v3 metadata via /api/youtube/info
 * - Official YouTube IFrame Player API preview
 * - Authorized local/uploaded media trimming via /api/youtube/trim-upload
 */
(function () {
    'use strict';

    const YT_EMBED_ERROR_MESSAGES = {
        2: 'Invalid video parameter.',
        5: 'This video cannot be played in the HTML5 player.',
        100: 'Video not found, private, or removed.',
        101: 'Video owner has disabled embedded playback on external sites.',
        150: 'Video owner has disabled embedded playback on external sites.',
    };

    function getApiBase() {
        const cfg = window.__CLIPOWN_CONFIG__ || {};
        return String(cfg.API_BASE_URL || '').replace(/\/+$/, '');
    }

    document.addEventListener('DOMContentLoaded', () => {
        if (window.lucide) {
            window.lucide.createIcons();
        }

        const form = document.getElementById('ytForm');
        const urlInput = document.getElementById('ytUrlInput');
        const pasteBtn = document.getElementById('ytPasteBtn');
        const clearBtn = document.getElementById('ytClearBtn');
        const previewBtn = document.getElementById('ytPreviewBtn');
        const statusBanner = document.getElementById('ytStatusBanner');
        const workspace = document.getElementById('ytWorkspace');

        const thumbEl = document.getElementById('ytThumb');
        const titleEl = document.getElementById('ytVideoTitle');
        const channelEl = document.getElementById('ytChannelName');
        const durationEl = document.getElementById('ytDurationBadge');
        const videoIdEl = document.getElementById('ytVideoIdBadge');
        const dateEl = document.getElementById('ytDateBadge');
        const descEl = document.getElementById('ytDescription');
        const origLinkEl = document.getElementById('ytOriginalLink');

        // Local Media Trimmer elements
        const localFileInput = document.getElementById('ytLocalFileInput');
        const localFileLabel = document.getElementById('ytLocalFileLabel');
        const localVideo = document.getElementById('ytLocalVideo');
        const localAudio = document.getElementById('ytLocalAudio');
        const trimStartInput = document.getElementById('ytTrimStart');
        const trimEndInput = document.getElementById('ytTrimEnd');
        const trimStartSlider = document.getElementById('ytTrimStartSlider');
        const trimEndSlider = document.getElementById('ytTrimEndSlider');
        const trimFormatSelect = document.getElementById('ytTrimFormat');
        const trimExportBtn = document.getElementById('ytTrimExportBtn');
        const trimCancelBtn = document.getElementById('ytTrimCancelBtn');
        const trimProgressWrap = document.getElementById('ytTrimProgressWrap');
        const trimProgressText = document.getElementById('ytTrimProgressText');
        const trimProgressFill = document.getElementById('ytTrimProgressFill');
        const trimStatusBanner = document.getElementById('ytTrimStatusBanner');
        const presetBtns = document.querySelectorAll('.yt-preset-btn[data-seconds]');

        let ytPlayer = null;
        let ytApiReady = false;
        let pendingVideoId = null;
        let selectedLocalFile = null;
        let localObjectUrl = null;
        let trimAbortController = null;

        function showBanner(el, type, msg) {
            if (!el) return;
            if (!msg) {
                el.hidden = true;
                return;
            }
            el.hidden = false;
            el.classList.remove('is-info', 'is-error', 'is-success');
            el.classList.add(type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : 'is-info');
            el.textContent = msg;
        }

        function ensureYouTubeIframeAPI() {
            if (window.YT && window.YT.Player) {
                ytApiReady = true;
                return;
            }
            if (document.querySelector('script[src*="youtube.com/iframe_api"]')) {
                return;
            }
            const tag = document.createElement('script');
            tag.src = 'https://www.youtube.com/iframe_api';
            document.head.appendChild(tag);
        }

        window.onYouTubeIframeAPIReady = function () {
            ytApiReady = true;
            if (pendingVideoId) {
                const vid = pendingVideoId;
                pendingVideoId = null;
                mountOfficialPlayer(vid);
            }
        };

        function mountOfficialPlayer(videoId) {
            ensureYouTubeIframeAPI();
            if (!ytApiReady || !window.YT || !window.YT.Player) {
                pendingVideoId = videoId;
                return;
            }
            if (ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
                ytPlayer.loadVideoById(videoId);
                return;
            }
            ytPlayer = new window.YT.Player('ytOfficialPlayer', {
                videoId,
                playerVars: {
                    rel: 0,
                    modestbranding: 1,
                    playsinline: 1,
                },
                events: {
                    onError: (event) => {
                        const msg = YT_EMBED_ERROR_MESSAGES[event.data] || 'Official YouTube player could not load this video.';
                        showBanner(statusBanner, 'error', msg);
                    },
                },
            });
        }

        async function loadYouTubeVideo(rawInput) {
            const val = String(rawInput || '').trim();
            if (!val) {
                showBanner(statusBanner, 'error', 'Please paste a YouTube video, Shorts, Live, Embed, or youtu.be URL.');
                return;
            }

            if (window.ClipOwnURLDetector) {
                const det = window.ClipOwnURLDetector.detect(val);
                if (!det.valid || det.platform !== 'youtube') {
                    showBanner(statusBanner, 'error', det.error || 'Please enter a valid YouTube link.');
                    return;
                }
            }

            if (previewBtn) previewBtn.disabled = true;
            showBanner(statusBanner, 'info', 'Fetching official YouTube metadata...');

            try {
                const endpoint = `${getApiBase()}/api/youtube/info?url=${encodeURIComponent(val)}`;
                const resp = await fetch(endpoint);
                const data = await resp.json();

                if (!resp.ok) {
                    if (resp.status === 404 && window.ClipOwnURLDetector) {
                        const det = window.ClipOwnURLDetector.detect(val);
                        if (det.valid && det.platform === 'youtube' && det.videoId) {
                            const vid = det.videoId;
                            if (workspace) workspace.hidden = false;
                            if (thumbEl) thumbEl.src = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
                            if (titleEl) titleEl.textContent = `YouTube Video (${vid})`;
                            if (channelEl) channelEl.textContent = 'Official YouTube Player';
                            if (durationEl) durationEl.textContent = 'Duration: --';
                            if (videoIdEl) videoIdEl.textContent = `ID: ${vid}`;
                            if (dateEl) dateEl.textContent = 'Published: --';
                            if (descEl) descEl.textContent = 'Backend /api/youtube/info is not deployed yet; displaying official YouTube IFrame player.';
                            if (origLinkEl) origLinkEl.href = det.normalizedUrl;
                            showBanner(statusBanner, 'info', 'Official YouTube player loaded (redeploy Cloud Run backend for extended metadata).');
                            mountOfficialPlayer(vid);
                            return;
                        }
                    }
                    throw new Error(data.detail || 'Unable to load YouTube video.');
                }

                if (workspace) workspace.hidden = false;
                if (thumbEl) thumbEl.src = data.thumbnail || '';
                if (titleEl) titleEl.textContent = data.title || `YouTube Video (${data.video_id})`;
                if (channelEl) channelEl.textContent = data.channel_name || 'YouTube Channel';
                if (durationEl) {
                    durationEl.textContent = data.duration_formatted ? `Duration: ${data.duration_formatted}` : 'Duration: N/A';
                }
                if (videoIdEl) videoIdEl.textContent = `ID: ${data.video_id}`;
                if (dateEl) {
                    dateEl.textContent = data.published_at
                        ? `Published: ${new Date(data.published_at).toLocaleDateString()}`
                        : 'Published: N/A';
                }
                if (descEl) descEl.textContent = data.description || 'No description available.';
                if (origLinkEl) origLinkEl.href = data.canonical_url;

                if (data.embeddable === false) {
                    showBanner(statusBanner, 'error', 'This video has embedding disabled by the uploader. Open it directly on YouTube.');
                } else if (data.api_configured === false) {
                    showBanner(statusBanner, 'info', 'Official YouTube player loaded (server YOUTUBE_API_KEY not configured for extended metadata).');
                } else {
                    showBanner(statusBanner, 'success', 'Official YouTube metadata and player ready.');
                }

                mountOfficialPlayer(data.video_id);
            } catch (err) {
                showBanner(statusBanner, 'error', err.message || 'Failed to load YouTube video.');
            } finally {
                if (previewBtn) previewBtn.disabled = false;
            }
        }

        if (urlInput) {
            urlInput.addEventListener('input', () => {
                if (clearBtn) clearBtn.hidden = !urlInput.value.trim();
            });
        }

        if (form) {
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                loadYouTubeVideo(urlInput.value);
            });
        }

        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                urlInput.value = '';
                clearBtn.hidden = true;
                showBanner(statusBanner, 'info', '');
                urlInput.focus();
            });
        }

        if (pasteBtn) {
            pasteBtn.addEventListener('click', async () => {
                try {
                    const clip = await navigator.clipboard.readText();
                    if (clip) {
                        urlInput.value = clip.trim();
                        if (clearBtn) clearBtn.hidden = false;
                    }
                } catch (_) {
                    urlInput.focus();
                }
            });
        }

        // Local Authorized Media Trimmer
        if (localFileInput) {
            localFileInput.addEventListener('change', () => {
                const file = localFileInput.files && localFileInput.files[0];
                if (!file) return;
                selectedLocalFile = file;
                if (localObjectUrl) URL.revokeObjectURL(localObjectUrl);
                localObjectUrl = URL.createObjectURL(file);

                if (localFileLabel) {
                    localFileLabel.textContent = `${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)`;
                }

                const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac)$/i.test(file.name);
                if (localVideo && localAudio) {
                    if (isAudio) {
                        localVideo.hidden = true;
                        localVideo.removeAttribute('src');
                        localAudio.hidden = false;
                        localAudio.src = localObjectUrl;
                        localAudio.onloadedmetadata = () => {
                            const dur = Number.isFinite(localAudio.duration) ? localAudio.duration : 60;
                            const endDef = Math.min(30, dur);
                            if (trimStartInput) trimStartInput.value = '0';
                            if (trimEndInput) trimEndInput.value = endDef.toFixed(1);
                            if (trimStartSlider) { trimStartSlider.max = String(dur); trimStartSlider.value = '0'; }
                            if (trimEndSlider) { trimEndSlider.max = String(dur); trimEndSlider.value = endDef.toFixed(1); }
                        };
                    } else {
                        localAudio.hidden = true;
                        localAudio.removeAttribute('src');
                        localVideo.hidden = false;
                        localVideo.src = localObjectUrl;
                        localVideo.onloadedmetadata = () => {
                            const dur = Number.isFinite(localVideo.duration) ? localVideo.duration : 60;
                            const endDef = Math.min(30, dur);
                            if (trimStartInput) trimStartInput.value = '0';
                            if (trimEndInput) trimEndInput.value = endDef.toFixed(1);
                            if (trimStartSlider) { trimStartSlider.max = String(dur); trimStartSlider.value = '0'; }
                            if (trimEndSlider) { trimEndSlider.max = String(dur); trimEndSlider.value = endDef.toFixed(1); }
                        };
                    }
                }
                showBanner(trimStatusBanner, 'info', 'Local file loaded. Set Start and End timestamps and export.');
            });
        }

        if (trimStartSlider && trimStartInput) {
            trimStartSlider.addEventListener('input', () => {
                trimStartInput.value = trimStartSlider.value;
            });
            trimStartInput.addEventListener('input', () => {
                trimStartSlider.value = trimStartInput.value;
            });
        }

        if (trimEndSlider && trimEndInput) {
            trimEndSlider.addEventListener('input', () => {
                trimEndInput.value = trimEndSlider.value;
            });
            trimEndInput.addEventListener('input', () => {
                trimEndSlider.value = trimEndInput.value;
            });
        }

        presetBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                const dur = Number(btn.getAttribute('data-seconds') || 10);
                const start = Math.max(0, Number(trimStartInput ? trimStartInput.value : 0) || 0);
                const endVal = (start + dur).toFixed(1);
                if (trimEndInput) trimEndInput.value = endVal;
                if (trimEndSlider) trimEndSlider.value = endVal;
            });
        });

        if (trimExportBtn) {
            trimExportBtn.addEventListener('click', async () => {
                if (!selectedLocalFile) {
                    showBanner(trimStatusBanner, 'error', 'Please select a local video or audio file first.');
                    return;
                }
                const startVal = Math.max(0, Number(trimStartInput.value) || 0);
                const endVal = Math.max(startVal + 1, Number(trimEndInput.value) || (startVal + 10));
                const fmt = trimFormatSelect ? trimFormatSelect.value : 'mp4';

                trimAbortController = new AbortController();
                trimExportBtn.disabled = true;
                if (trimCancelBtn) trimCancelBtn.hidden = false;
                if (trimProgressWrap) trimProgressWrap.hidden = false;
                if (trimProgressText) trimProgressText.textContent = 'Trimming media with FFmpeg...';
                if (trimProgressFill) trimProgressFill.style.inlineSize = '65%';
                showBanner(trimStatusBanner, 'info', '');

                try {
                    const formData = new FormData();
                    formData.append('file', selectedLocalFile);
                    formData.append('start_time', String(startVal));
                    formData.append('end_time', String(endVal));
                    formData.append('output_format', fmt);

                    const resp = await fetch(`${getApiBase()}/api/youtube/trim-upload`, {
                        method: 'POST',
                        body: formData,
                        signal: trimAbortController.signal,
                    });

                    if (!resp.ok) {
                        let detail = 'Trim export failed.';
                        try {
                            const errJson = await resp.json();
                            detail = errJson.detail || detail;
                        } catch (_) {}
                        throw new Error(detail);
                    }

                    const blob = await resp.blob();
                    if (trimProgressFill) trimProgressFill.style.inlineSize = '100%';
                    if (trimProgressText) trimProgressText.textContent = 'Export complete!';

                    const dlUrl = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = dlUrl;
                    a.download = `clipown_trimmed.${fmt}`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);

                    showBanner(trimStatusBanner, 'success', `Trimmed ${fmt.toUpperCase()} downloaded successfully!`);
                } catch (err) {
                    if (err.name === 'AbortError') {
                        showBanner(trimStatusBanner, 'info', 'Trim export cancelled.');
                    } else {
                        showBanner(trimStatusBanner, 'error', err.message || 'Trim export failed.');
                    }
                } finally {
                    trimExportBtn.disabled = false;
                    if (trimCancelBtn) trimCancelBtn.hidden = true;
                    trimAbortController = null;
                }
            });
        }

        if (trimCancelBtn) {
            trimCancelBtn.addEventListener('click', () => {
                if (trimAbortController) {
                    trimAbortController.abort();
                }
            });
        }

        // Auto-load if ?url= is passed from Homepage Launch
        try {
            const params = new URLSearchParams(window.location.search);
            const passedUrl = (params.get('url') || '').trim();
            if (passedUrl && urlInput) {
                urlInput.value = passedUrl;
                if (clearBtn) clearBtn.hidden = false;
                loadYouTubeVideo(passedUrl);
            }
        } catch (_) {}
    });
})();
