/**
 * ClipOwn Dedicated Instagram Song / Authorized Audio Downloader
 * Preserves existing Reel downloader untouched; handles song/audio attribution URLs
 * and user-supplied authorized audio/video files with waveform, trimming, and MP3 export.
 */
(function () {
    'use strict';

    const SONG_URL_RE = /^https?:\/\/(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\/(?:reels\/audio|audio|music)\/([A-Za-z0-9_.-]+)/i;
    const MIN_TRIM_SEC = 0.2;

    const getApiUrl = (path) => {
        const base = (window.CLIPOWN_CONFIG && window.CLIPOWN_CONFIG.API_BASE_URL) || '';
        return `${base}${path}`;
    };

    const formatTime = (sec) => {
        if (!Number.isFinite(sec) || sec < 0) return '0:00';
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m}:${s < 10 ? '0' : ''}${s}`;
    };

    const state = {
        token: null,
        title: 'Instagram Audio',
        duration: 0,
        trimStart: 0,
        trimEnd: 0,
        playMode: 'full', // 'full' | 'selected'
        isDownloading: false,
        draggingHandle: null,
        waveformPeaks: null,
    };

    const el = {};

    function cacheElements() {
        const ids = [
            'songDownloaderSection', 'songArtworkImg', 'songArtworkPlaceholder',
            'songPlatformBadge', 'songFormatBadge', 'songQualityBadge',
            'songTitleDisplay', 'songArtistDisplay', 'songAlbumDisplay',
            'songDurationStat', 'songDurationValue', 'songRestrictedNotice',
            'songRestrictedMessage', 'songUploadZone', 'songFileInput',
            'songUploadDropArea', 'btnSongChooseFile', 'songPlayerPanel',
            'songPlayerError', 'songWaveformCanvas', 'songTrimTimeline',
            'songTrimSelection', 'songPlayhead', 'songHandleStart', 'songHandleEnd',
            'btnSongSeekBack', 'btnSongPlayPause', 'songPlayPauseIcon',
            'btnSongSeekFwd', 'songCurrentTime', 'songTotalTime', 'songVolumeSlider',
            'songStartInput', 'songEndInput', 'songSelectedDuration',
            'btnSongPlaySelected', 'btnSongPlayFull', 'btnSongResetTrim',
            'btnSongDownloadFull', 'btnSongDownloadTrimmed',
            'songProgressContainer', 'songProgressStatus', 'songProgressBar',
            'songAudioElement'
        ];
        ids.forEach((id) => {
            el[id] = document.getElementById(id);
        });
    }

    function setProgress(visible, statusText = '') {
        if (!el.songProgressContainer) return;
        if (!visible) {
            el.songProgressContainer.classList.add('hidden');
            return;
        }
        el.songProgressContainer.classList.remove('hidden');
        if (el.songProgressStatus && statusText) {
            el.songProgressStatus.textContent = statusText;
        }
    }

    function showPlayerError(msg) {
        if (!el.songPlayerError) return;
        if (!msg) {
            el.songPlayerError.classList.add('hidden');
            el.songPlayerError.textContent = '';
        } else {
            el.songPlayerError.textContent = msg;
            el.songPlayerError.classList.remove('hidden');
        }
    }

    function updateMetadataUI(data) {
        state.title = data.title || 'Instagram Audio';
        el.songTitleDisplay.textContent = state.title;

        if (data.source_platform) {
            el.songPlatformBadge.textContent = data.source_platform;
        }
        if (data.format) {
            el.songFormatBadge.textContent = data.format;
        }
        if (data.bitrate_kbps) {
            el.songQualityBadge.textContent = `${data.bitrate_kbps} kbps`;
            el.songQualityBadge.classList.remove('hidden');
        } else {
            el.songQualityBadge.classList.add('hidden');
        }

        if (data.artist) {
            el.songArtistDisplay.textContent = `Artist: ${data.artist}`;
            el.songArtistDisplay.classList.remove('hidden');
        } else {
            el.songArtistDisplay.classList.add('hidden');
        }

        if (data.album) {
            el.songAlbumDisplay.textContent = `Album: ${data.album}`;
            el.songAlbumDisplay.classList.remove('hidden');
        } else {
            el.songAlbumDisplay.classList.add('hidden');
        }

        if (data.duration && data.duration > 0) {
            el.songDurationValue.textContent = formatTime(data.duration);
            el.songDurationStat.classList.remove('hidden');
        } else {
            el.songDurationStat.classList.add('hidden');
        }

        if (data.artwork_url) {
            el.songArtworkImg.src = getApiUrl(data.artwork_url);
            el.songArtworkImg.classList.remove('hidden');
            el.songArtworkPlaceholder.classList.add('hidden');
        } else {
            el.songArtworkImg.classList.add('hidden');
            el.songArtworkPlaceholder.classList.remove('hidden');
        }
    }

    function updateTrimUI() {
        const dur = state.duration || 0;
        const startPct = dur > 0 ? (state.trimStart / dur) * 100 : 0;
        const endPct = dur > 0 ? (state.trimEnd / dur) * 100 : 100;

        el.songHandleStart.style.left = `${startPct}%`;
        el.songHandleEnd.style.left = `${endPct}%`;
        el.songTrimSelection.style.left = `${startPct}%`;
        el.songTrimSelection.style.width = `${Math.max(0, endPct - startPct)}%`;

        el.songStartInput.value = state.trimStart.toFixed(1);
        el.songEndInput.value = state.trimEnd.toFixed(1);
        el.songSelectedDuration.textContent = formatTime(Math.max(0, state.trimEnd - state.trimStart));
    }

    function drawWaveform(peaks) {
        const canvas = el.songWaveformCanvas;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const width = canvas.clientWidth || 600;
        const height = canvas.height || 84;
        canvas.width = width;

        ctx.clearRect(0, 0, width, height);
        const barCount = peaks ? peaks.length : 80;
        const barWidth = Math.max(2, (width / barCount) - 2);
        const step = width / barCount;

        for (let i = 0; i < barCount; i++) {
            const amp = peaks ? peaks[i] : (0.25 + 0.5 * Math.abs(Math.sin(i * 0.35)));
            const barH = Math.max(4, amp * (height - 12));
            const x = i * step;
            const y = (height - barH) / 2;
            ctx.fillStyle = 'rgba(225, 48, 108, 0.75)';
            ctx.fillRect(x, y, barWidth, barH);
        }
    }

    async function loadWaveformFromUrl(streamUrl) {
        try {
            const resp = await fetch(streamUrl);
            const buf = await resp.arrayBuffer();
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) {
                drawWaveform(null);
                return;
            }
            const audioCtx = new AudioCtx();
            const decoded = await audioCtx.decodeAudioData(buf);
            const channel = decoded.getChannelData(0);
            const samples = 90;
            const blockSize = Math.floor(channel.length / samples) || 1;
            const peaks = [];
            for (let i = 0; i < samples; i++) {
                let max = 0;
                const start = i * blockSize;
                for (let j = 0; j < blockSize && (start + j) < channel.length; j++) {
                    const val = Math.abs(channel[start + j]);
                    if (val > max) max = val;
                }
                peaks.push(max);
            }
            state.waveformPeaks = peaks;
            drawWaveform(peaks);
            audioCtx.close().catch(() => {});
        } catch (_) {
            drawWaveform(null);
        }
    }

    async function handleFileUpload(file) {
        if (!file) return;
        showPlayerError('');
        setProgress(true, 'Uploading and validating authorized audio...');

        const formData = new FormData();
        formData.append('file', file);

        try {
            const resp = await fetch(getApiUrl('/api/song/upload'), {
                method: 'POST',
                body: formData,
            });
            const data = await resp.json();
            if (!resp.ok) {
                throw new Error(data.detail || 'Failed to process uploaded audio.');
            }

            state.token = data.token;
            state.duration = data.duration || 0;
            state.trimStart = 0;
            state.trimEnd = state.duration;

            updateMetadataUI(data);
            el.songRestrictedNotice.classList.add('hidden');
            el.songPlayerPanel.classList.remove('hidden');

            const fullStreamUrl = getApiUrl(data.stream_url);
            el.songAudioElement.src = fullStreamUrl;
            el.songTotalTime.textContent = formatTime(state.duration);
            el.songCurrentTime.textContent = '0:00';
            updateTrimUI();
            loadWaveformFromUrl(fullStreamUrl);
            setProgress(false);
        } catch (err) {
            setProgress(false);
            showPlayerError(err.message || 'Unable to load audio file.');
        }
    }

    async function triggerDownload(trimmed) {
        if (!state.token || state.isDownloading) return;
        state.isDownloading = true;
        el.btnSongDownloadFull.disabled = true;
        el.btnSongDownloadTrimmed.disabled = true;
        showPlayerError('');

        try {
            setProgress(true, trimmed ? 'Applying trim and generating MP3...' : 'Preparing full MP3 download...');
            const params = new URLSearchParams();
            params.set('title', state.title);
            if (trimmed) {
                params.set('start', state.trimStart.toFixed(3));
                params.set('end', state.trimEnd.toFixed(3));
            }

            const url = getApiUrl(`/api/song/download/${state.token}?${params.toString()}`);
            const resp = await fetch(url);
            if (!resp.ok) {
                const errData = await resp.json().catch(() => ({}));
                throw new Error(errData.detail || 'Download failed.');
            }

            setProgress(true, 'Downloading MP3 file...');
            const blob = await resp.blob();
            const disp = resp.headers.get('Content-Disposition') || '';
            let filename = trimmed ? 'ClipOwn_Song_Trimmed.mp3' : 'ClipOwn_Song.mp3';
            const utf8Match = disp.match(/filename\*=UTF-8''([^;]+)/i);
            const asciiMatch = disp.match(/filename="([^"]+)"/i);
            if (utf8Match) {
                filename = decodeURIComponent(utf8Match[1]);
            } else if (asciiMatch) {
                filename = asciiMatch[1];
            }

            const blobUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(blobUrl);

            setProgress(true, 'Completed!');
            setTimeout(() => setProgress(false), 2000);
        } catch (err) {
            setProgress(false);
            showPlayerError(err.message || 'Failed to download MP3.');
        } finally {
            state.isDownloading = false;
            el.btnSongDownloadFull.disabled = false;
            el.btnSongDownloadTrimmed.disabled = false;
        }
    }

    function bindEvents() {
        if (!el.songDownloaderSection) return;

        el.btnSongChooseFile?.addEventListener('click', (e) => {
            e.stopPropagation();
            el.songFileInput?.click();
        });

        el.songUploadDropArea?.addEventListener('click', () => {
            el.songFileInput?.click();
        });

        el.songFileInput?.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                handleFileUpload(e.target.files[0]);
            }
        });

        el.songUploadDropArea?.addEventListener('dragover', (e) => {
            e.preventDefault();
            el.songUploadDropArea.classList.add('dragover');
        });
        el.songUploadDropArea?.addEventListener('dragleave', () => {
            el.songUploadDropArea.classList.remove('dragover');
        });
        el.songUploadDropArea?.addEventListener('drop', (e) => {
            e.preventDefault();
            el.songUploadDropArea.classList.remove('dragover');
            if (e.dataTransfer?.files?.[0]) {
                handleFileUpload(e.dataTransfer.files[0]);
            }
        });

        const audio = el.songAudioElement;
        el.btnSongPlayPause?.addEventListener('click', () => {
            if (!audio.src) return;
            if (audio.paused) {
                if (state.playMode === 'selected' && (audio.currentTime < state.trimStart || audio.currentTime >= state.trimEnd)) {
                    audio.currentTime = state.trimStart;
                }
                audio.play().catch(() => showPlayerError('Playback failed.'));
            } else {
                audio.pause();
            }
        });

        el.btnSongSeekBack?.addEventListener('click', () => {
            audio.currentTime = Math.max(0, audio.currentTime - 5);
        });
        el.btnSongSeekFwd?.addEventListener('click', () => {
            audio.currentTime = Math.min(state.duration || audio.duration || 0, audio.currentTime + 5);
        });

        el.songVolumeSlider?.addEventListener('input', (e) => {
            audio.volume = parseFloat(e.target.value);
        });

        audio?.addEventListener('loadedmetadata', () => {
            if (!state.duration && Number.isFinite(audio.duration)) {
                state.duration = audio.duration;
                state.trimEnd = state.duration;
                el.songTotalTime.textContent = formatTime(state.duration);
                updateTrimUI();
            }
        });

        audio?.addEventListener('timeupdate', () => {
            el.songCurrentTime.textContent = formatTime(audio.currentTime);
            const dur = state.duration || audio.duration || 1;
            const pct = Math.min(100, Math.max(0, (audio.currentTime / dur) * 100));
            el.songPlayhead.style.left = `${pct}%`;

            if (state.playMode === 'selected' && audio.currentTime >= state.trimEnd) {
                audio.pause();
                audio.currentTime = state.trimStart;
            }
        });

        audio?.addEventListener('play', () => {
            el.songPlayPauseIcon?.setAttribute('data-lucide', 'pause');
            window.lucide?.createIcons();
        });
        audio?.addEventListener('pause', () => {
            el.songPlayPauseIcon?.setAttribute('data-lucide', 'play');
            window.lucide?.createIcons();
        });

        // Manual trim inputs
        el.songStartInput?.addEventListener('change', () => {
            const val = parseFloat(el.songStartInput.value);
            if (!Number.isFinite(val) || val < 0 || val > state.trimEnd - MIN_TRIM_SEC) {
                updateTrimUI();
                return;
            }
            state.trimStart = val;
            updateTrimUI();
        });

        el.songEndInput?.addEventListener('change', () => {
            const val = parseFloat(el.songEndInput.value);
            if (!Number.isFinite(val) || val > state.duration || val < state.trimStart + MIN_TRIM_SEC) {
                updateTrimUI();
                return;
            }
            state.trimEnd = val;
            updateTrimUI();
        });

        // Draggable trim handles
        const startDrag = (which) => (e) => {
            e.preventDefault();
            state.draggingHandle = which;
        };
        el.songHandleStart?.addEventListener('mousedown', startDrag('start'));
        el.songHandleStart?.addEventListener('touchstart', startDrag('start'), { passive: false });
        el.songHandleEnd?.addEventListener('mousedown', startDrag('end'));
        el.songHandleEnd?.addEventListener('touchstart', startDrag('end'), { passive: false });

        const onMove = (clientX) => {
            if (!state.draggingHandle || !el.songTrimTimeline || !state.duration) return;
            const rect = el.songTrimTimeline.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
            const t = ratio * state.duration;
            if (state.draggingHandle === 'start') {
                state.trimStart = Math.min(t, state.trimEnd - MIN_TRIM_SEC);
            } else {
                state.trimEnd = Math.max(t, state.trimStart + MIN_TRIM_SEC);
            }
            updateTrimUI();
        };

        window.addEventListener('mousemove', (e) => onMove(e.clientX));
        window.addEventListener('touchmove', (e) => {
            if (e.touches?.[0]) onMove(e.touches[0].clientX);
        });
        window.addEventListener('mouseup', () => { state.draggingHandle = null; });
        window.addEventListener('touchend', () => { state.draggingHandle = null; });

        el.btnSongPlaySelected?.addEventListener('click', () => {
            if (!audio.src) return;
            state.playMode = 'selected';
            audio.currentTime = state.trimStart;
            audio.play().catch(() => {});
        });

        el.btnSongPlayFull?.addEventListener('click', () => {
            if (!audio.src) return;
            state.playMode = 'full';
            audio.currentTime = 0;
            audio.play().catch(() => {});
        });

        el.btnSongResetTrim?.addEventListener('click', () => {
            state.trimStart = 0;
            state.trimEnd = state.duration;
            updateTrimUI();
        });

        el.btnSongDownloadFull?.addEventListener('click', () => triggerDownload(false));
        el.btnSongDownloadTrimmed?.addEventListener('click', () => triggerDownload(true));
    }

    window.ClipOwnSongDownloader = {
        isSongAudioUrl(url) {
            return SONG_URL_RE.test((url || '').trim());
        },
        hide() {
            el.songDownloaderSection?.classList.add('hidden');
        },
        async handleSongUrl(url) {
            el.songDownloaderSection?.classList.remove('hidden');
            el.songDownloaderSection?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            showPlayerError('');
            setProgress(true, 'Validating URL and checking audio source...');

            try {
                const resp = await fetch(getApiUrl(`/api/song/info?url=${encodeURIComponent(url)}`));
                const contentType = resp.headers.get('content-type') || '';
                if (!contentType.includes('application/json')) {
                    throw new Error('Backend API is not reachable here. Please open ClipOwn at http://localhost:8080 while the backend is running.');
                }
                const data = await resp.json();
                setProgress(false);

                if (!resp.ok) {
                    throw new Error(data.detail || 'Unable to resolve Instagram song link.');
                }

                updateMetadataUI(data);
                if (data.status === 'restricted_or_unavailable') {
                    el.songRestrictedMessage.textContent = data.message;
                    el.songRestrictedNotice.classList.remove('hidden');
                    el.songUploadZone.classList.remove('hidden');
                    el.songPlayerPanel.classList.add('hidden');
                }
                window.lucide?.createIcons();
            } catch (err) {
                setProgress(false);
                showPlayerError(err.message || 'Failed to inspect song link.');
            }
        }
    };

    document.addEventListener('DOMContentLoaded', () => {
        cacheElements();
        bindEvents();
    });
})();
