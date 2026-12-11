/* ==========================================================================
   ClipOwn Music — Client UI & YouTube IFrame Player Controller
   ========================================================================== */

(() => {
    'use strict';

    const CONFIG = window.__CLIPOWN_CONFIG__ || {};
    const API_BASE = (() => {
        if (CONFIG.API_BASE_URL) return CONFIG.API_BASE_URL.replace(/\/+$/, '');
        if (window.location.hostname === '127.0.0.1' && window.location.port === '4173') {
            return 'http://127.0.0.1:8080';
        }
        return '';
    })();

    const ITUNES_FALLBACK_TERMS = {
        all: 'Anirudh Ravichander Tamil',
        trending: 'Indian Top Hits',
        tamil: 'Anirudh Ravichander Tamil',
        hindi: 'Arijit Singh Hindi',
        telugu: 'Thaman S Telugu',
        malayalam: 'Sushin Shyam Malayalam',
        electronic: 'Synthwave Electronic',
        lofi: 'Lofi chill beats',
    };

    const FALLBACK_TRACKS = [
        {
            id: 'neon-horizons',
            title: 'Neon Horizons',
            artist: 'KairoVibe & Aria',
            language: 'electronic',
            langLabel: 'Electronic',
            tag: 'Electronic • Midnight Telemetry',
            bpm: '118 BPM',
            durationSec: 204,
            gradient: 'linear-gradient(135deg, #4f46e5 0%, #8b5cf6 48%, #ec4899 100%)',
            trending: true,
            liked: true,
            youtubeId: '',
        },
        {
            id: 'tamil-vibe-1',
            title: 'Kollywood Midnight Drive',
            artist: 'Anirudh & Indie Collective',
            language: 'tamil',
            langLabel: 'Tamil',
            tag: 'Tamil • Latest Kollywood Mix',
            bpm: '124 BPM',
            durationSec: 218,
            gradient: 'linear-gradient(135deg, #db2777 0%, #9333ea 55%, #3b82f6 100%)',
            trending: true,
            liked: true,
            youtubeId: '',
        },
        {
            id: 'tamil-vibe-2',
            title: 'Chennai Rain Synth',
            artist: 'Yuvan & Midnight Waves',
            language: 'tamil',
            langLabel: 'Tamil',
            tag: 'Tamil • Melody & Synth',
            bpm: '96 BPM',
            durationSec: 242,
            gradient: 'linear-gradient(135deg, #0ea5e9 0%, #6366f1 55%, #a855f7 100%)',
            trending: true,
            liked: false,
            youtubeId: '',
        },
        {
            id: 'hindi-vibe-1',
            title: 'Mumbai Skyline Pulse',
            artist: 'Arijit & Pritam Studio',
            language: 'hindi',
            langLabel: 'Hindi',
            tag: 'Hindi • Latest Bollywood',
            bpm: '108 BPM',
            durationSec: 230,
            gradient: 'linear-gradient(135deg, #f97316 0%, #ec4899 60%, #7c3aed 100%)',
            trending: true,
            liked: true,
            youtubeId: '',
        },
        {
            id: 'telugu-vibe-1',
            title: 'Hyderabad Bassline',
            artist: 'Devi Sri & Thaman Beats',
            language: 'telugu',
            langLabel: 'Telugu',
            tag: 'Telugu • Tollywood Chartbuster',
            bpm: '128 BPM',
            durationSec: 212,
            gradient: 'linear-gradient(135deg, #e11d48 0%, #f59e0b 100%)',
            trending: true,
            liked: false,
            youtubeId: '',
        },
        {
            id: 'malayalam-vibe-1',
            title: 'Kochi Harbour Breeze',
            artist: 'Sushin Shyam & Thaikkudam',
            language: 'malayalam',
            langLabel: 'Malayalam',
            tag: 'Malayalam • Mollywood Indie',
            bpm: '92 BPM',
            durationSec: 256,
            gradient: 'linear-gradient(135deg, #10b981 0%, #0284c7 60%, #4f46e5 100%)',
            trending: false,
            liked: true,
            youtubeId: '',
        },
        {
            id: 'lofi-1',
            title: 'Velvet Telemetry',
            artist: 'Luna Drift',
            language: 'lofi',
            langLabel: 'Lo-Fi & Chill',
            tag: 'Lo-Fi • Late Night Focus',
            bpm: '84 BPM',
            durationSec: 186,
            gradient: 'linear-gradient(135deg, #312e81 0%, #7e22ce 55%, #be185d 100%)',
            trending: false,
            liked: false,
            youtubeId: '',
        },
        {
            id: 'electronic-2',
            title: 'Solaris Afterglow',
            artist: 'Vortex & Nova',
            language: 'electronic',
            langLabel: 'Electronic',
            tag: 'Electronic • Progressive',
            bpm: '122 BPM',
            durationSec: 224,
            gradient: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 50%, #f43f5e 100%)',
            trending: true,
            liked: false,
            youtubeId: '',
        },
    ];

    const HERO_COPY = {
        all: {
            badge: 'FEATURED EDITORIAL MIX',
            title: 'Neon Horizons — Editorial Synth & Electronic',
            subtitle: 'Curated late-night synthwave, Kollywood hits, and high-energy regional mixes in ClipOwn Hi-Fi.',
        },
        trending: {
            badge: 'INDIA & GLOBAL CHARTS',
            title: 'Trending Now — Tamil, Hindi & Telugu Hits',
            subtitle: 'Top-streamed chartbusters and viral reels audio curated across regional & electronic scenes.',
        },
        tamil: {
            badge: 'KOLLYWOOD LATEST',
            title: 'Tamil Latest — Anirudh, Yuvan & Indie Waves',
            subtitle: 'Fresh Tamil film anthems, midnight melodies, and high-bitrate synth remixes.',
        },
        hindi: {
            badge: 'BOLLYWOOD LATEST',
            title: 'Hindi Hits — Skyline Ballads & Dance',
            subtitle: 'Latest chart-topping Hindi tracks and late-night acoustic sessions.',
        },
        telugu: {
            badge: 'TOLLYWOOD LATEST',
            title: 'Telugu Beats — High-Energy Basslines',
            subtitle: 'Trending Tollywood mass tracks and melodic club mixes.',
        },
        malayalam: {
            badge: 'MOLLYWOOD INDIE',
            title: 'Malayalam Echoes — Coastal Indie & Film',
            subtitle: 'Atmospheric Mollywood soundtracks and folk-fusion favorites.',
        },
        electronic: {
            badge: 'SYNTH & ELECTRONIC',
            title: 'Neon Horizons — Editorial Synth & Electronic',
            subtitle: 'Curated late-night synthwave, progressive beats, and futuristic soundscapes.',
        },
        lofi: {
            badge: 'CHILL & FOCUS',
            title: 'Lo-Fi & Chill — Late Night Coding Beats',
            subtitle: 'Warm analog textures and downtempo grooves for deep focus.',
        },
    };

    const LIBRARY_DATA = {
        playlists: [
            { name: 'Tamil Latest 2026', sub: 'Playlist • 18 songs', bg: 'linear-gradient(135deg, #ec4899, #8b5cf6)', category: 'tamil' },
            { name: 'Hindi Night Drive', sub: 'Playlist • 14 songs', bg: 'linear-gradient(135deg, #f97316, #db2777)', category: 'hindi' },
            { name: 'Telugu & Mollywood', sub: 'Playlist • 16 songs', bg: 'linear-gradient(135deg, #10b981, #3b82f6)', category: 'telugu' },
            { name: 'Synthwave Editorial', sub: 'Playlist • 12 songs', bg: 'linear-gradient(135deg, #6366f1, #ec4899)', category: 'electronic' },
        ],
        artists: [
            { name: 'Anirudh Ravichander', sub: 'Artist • Tamil', bg: 'linear-gradient(135deg, #db2777, #4f46e5)', category: 'tamil' },
            { name: 'Arijit Singh', sub: 'Artist • Hindi', bg: 'linear-gradient(135deg, #f59e0b, #ef4444)', category: 'hindi' },
            { name: 'Sushin Shyam', sub: 'Artist • Malayalam', bg: 'linear-gradient(135deg, #10b981, #0ea5e9)', category: 'malayalam' },
        ],
        albums: [
            { name: 'Midnight Telemetry', sub: 'Album • KairoVibe', bg: 'linear-gradient(135deg, #4f46e5, #ec4899)', category: 'electronic' },
            { name: 'Kollywood Afterhours', sub: 'Album • Various', bg: 'linear-gradient(135deg, #9333ea, #f43f5e)', category: 'tamil' },
        ],
    };

    let TRACKS = [...FALLBACK_TRACKS];
    const audioEl = new Audio();
    audioEl.preload = 'metadata';

    const state = {
        currentTrackId: TRACKS[0].id,
        isPlaying: false,
        currentTime: 0,
        volume: 80,
        isMuted: false,
        shuffle: false,
        repeat: false,
        activeView: 'home',
        activeCategory: 'all',
        searchQuery: '',
        timerId: null,
        ytPlayer: null,
        ytReady: false,
        provider: 'loading',
        searchDebounceId: null,
    };

    // DOM Elements
    const el = {
        shell: document.getElementById('musicShell'),
        trackList: document.getElementById('trackList'),
        upNextList: document.getElementById('upNextList'),
        trackCountLabel: document.getElementById('trackCountLabel'),
        sectionHeading: document.getElementById('sectionHeading'),
        searchInput: document.getElementById('musicSearchInput'),
        likedCountBadge: document.getElementById('likedCountBadge'),
        heroBadgeText: document.getElementById('heroBadgeText'),
        heroTitle: document.getElementById('heroTitle'),
        heroSubtitle: document.getElementById('heroSubtitle'),
        heroPlayBtn: document.getElementById('heroPlayBtn'),
        heroQueueBtn: document.getElementById('heroQueueBtn'),
        npStageCard: document.getElementById('npStageCard'),
        npEmblem: document.getElementById('npEmblem'),
        ytPlayerMount: document.getElementById('ytPlayerMount'),
        npBpmChip: document.getElementById('npBpmChip'),
        npStageTag: document.getElementById('npStageTag'),
        npTitle: document.getElementById('npTitle'),
        npArtist: document.getElementById('npArtist'),
        npLikeBtn: document.getElementById('npLikeBtn'),
        npSourceBadge: document.getElementById('npSourceBadge'),
        barThumb: document.getElementById('barThumb'),
        barTitle: document.getElementById('barTitle'),
        barArtist: document.getElementById('barArtist'),
        barLikeBtn: document.getElementById('barLikeBtn'),
        playPauseBtn: document.getElementById('playPauseBtn'),
        prevBtn: document.getElementById('prevBtn'),
        nextBtn: document.getElementById('nextBtn'),
        shuffleBtn: document.getElementById('shuffleBtn'),
        repeatBtn: document.getElementById('repeatBtn'),
        seekSlider: document.getElementById('seekSlider'),
        wavyCanvas: document.getElementById('wavyProgressCanvas'),
        currentTimeLabel: document.getElementById('currentTimeLabel'),
        durationLabel: document.getElementById('durationLabel'),
        volumeSlider: document.getElementById('volumeSlider'),
        muteBtn: document.getElementById('muteBtn'),
        closeNowPlayingBtn: document.getElementById('closeNowPlayingBtn'),
        openNowPlayingBtn: document.getElementById('openNowPlayingBtn'),
        queueToggleBtn: document.getElementById('queueToggleBtn'),
        viewportToggleBtn: document.getElementById('viewportToggleBtn'),
        newPlaylistBtn: document.getElementById('newPlaylistBtn'),
        newPlaylistDialog: document.getElementById('newPlaylistDialog'),
        newPlaylistForm: document.getElementById('newPlaylistForm'),
        playlistNameInput: document.getElementById('playlistNameInput'),
        cancelPlaylistBtn: document.getElementById('cancelPlaylistBtn'),
    };

    function formatTime(sec) {
        const s = Math.max(0, Math.floor(sec));
        const m = Math.floor(s / 60);
        const r = s % 60;
        return `${m}:${r.toString().padStart(2, '0')}`;
    }

    function syncSliderVars(slider) {
        if (!slider) return;
        slider.style.setProperty('--attr-min', slider.min || 0);
        slider.style.setProperty('--attr-max', slider.max || 100);
        slider.style.setProperty('--control-value', slider.value);
    }

    function getCurrentTrack() {
        return TRACKS.find((t) => t.id === state.currentTrackId) || TRACKS[0];
    }

    function getFilteredTracks() {
        return TRACKS.filter((track) => {
            if (state.activeView === 'liked' && !track.liked) return false;

            if (state.activeCategory === 'trending' && !track.trending) return false;
            if (
                state.activeCategory !== 'all' &&
                state.activeCategory !== 'trending' &&
                track.language !== state.activeCategory
            ) {
                return false;
            }

            if (state.searchQuery.trim()) {
                const q = state.searchQuery.trim().toLowerCase();
                const hay = `${track.title} ${track.artist} ${track.langLabel} ${track.tag}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }

            return true;
        });
    }

    function renderHero() {
        const copy = HERO_COPY[state.activeCategory] || HERO_COPY.all;
        el.heroBadgeText.textContent = copy.badge;
        el.heroTitle.textContent = copy.title;
        el.heroSubtitle.textContent = copy.subtitle;
    }

    function renderTracks() {
        const tracks = getFilteredTracks();
        el.trackCountLabel.textContent = `${tracks.length} track${tracks.length === 1 ? '' : 's'}`;

        if (state.activeView === 'liked') {
            el.sectionHeading.textContent = 'Liked Songs';
        } else if (state.searchQuery.trim()) {
            el.sectionHeading.textContent = `Search Results for "${state.searchQuery.trim()}"`;
        } else {
            el.sectionHeading.textContent = 'Latest & Trending Tracks';
        }

        el.trackList.innerHTML = '';

        if (tracks.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'track-row';
            empty.style.gridTemplateColumns = '1fr';
            empty.style.textAlign = 'center';
            empty.style.padding = '28px';
            empty.textContent = 'No matching songs found. Try another language tab or search term.';
            el.trackList.appendChild(empty);
            return;
        }

        tracks.forEach((track, idx) => {
            const isCurrent = track.id === state.currentTrackId;
            const row = document.createElement('div');
            row.className = `track-row${isCurrent ? ' is-playing' : ''}`;
            row.setAttribute('role', 'listitem');

            const thumbStyle = track.artworkUrl
                ? `background: url('${track.artworkUrl}') center / cover no-repeat, ${track.gradient}`
                : `background: ${track.gradient}`;

            row.innerHTML = `
                <button type="button" class="track-play-cell" aria-label="${isCurrent && state.isPlaying ? 'Pause' : 'Play'} ${track.title}">
                    ${isCurrent && state.isPlaying ? '<i data-lucide="pause"></i>' : (isCurrent ? '<i data-lucide="play"></i>' : idx + 1)}
                </button>
                <div class="track-thumb" style="${thumbStyle}">
                    ${track.artworkUrl ? '' : '<i data-lucide="music"></i>'}
                </div>
                <div class="track-info">
                    <div class="track-name">${track.title}</div>
                    <div class="track-artist">${track.artist}</div>
                </div>
                <span class="track-lang-badge">${track.langLabel}</span>
                <span class="track-dur">${formatTime(track.durationSec)}</span>
                <button type="button" class="track-like-btn${track.liked ? ' liked' : ''}" aria-label="Like ${track.title}">
                    <i data-lucide="heart"></i>
                </button>
            `;

            row.querySelector('.track-play-cell').addEventListener('click', () => selectTrack(track.id, true));
            row.querySelector('.track-info').addEventListener('click', () => selectTrack(track.id, true));
            row.querySelector('.track-like-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                toggleLike(track.id);
            });

            el.trackList.appendChild(row);
        });

        refreshIcons();
    }

    function renderNowPlaying() {
        const track = getCurrentTrack();
        const stageBg = track.artworkUrl
            ? `linear-gradient(180deg, rgba(9,10,17,0.35) 0%, rgba(9,10,17,0.85) 100%), url('${track.artworkUrl}') center / cover no-repeat`
            : track.gradient;
        el.npStageCard.style.background = stageBg;
        el.npBpmChip.textContent = track.bpm;
        el.npStageTag.textContent = track.tag;
        el.npTitle.textContent = track.title;
        el.npArtist.textContent = track.artist;
        el.npLikeBtn.classList.toggle('active', track.liked);

        el.barThumb.style.background = track.artworkUrl
            ? `url('${track.artworkUrl}') center / cover no-repeat`
            : track.gradient;
        el.barThumb.innerHTML = track.artworkUrl ? '' : '<i data-lucide="music"></i>';
        el.barTitle.textContent = track.title;
        el.barArtist.textContent = track.artist;
        el.barLikeBtn.classList.toggle('active', track.liked);

        el.seekSlider.max = String(track.durationSec);
        el.seekSlider.value = String(state.currentTime);
        syncSliderVars(el.seekSlider);
        el.currentTimeLabel.textContent = formatTime(state.currentTime);
        el.durationLabel.textContent = formatTime(track.durationSec);
        el.seekSlider.setAttribute(
            'aria-valuetext',
            `${formatTime(state.currentTime)} of ${formatTime(track.durationSec)}`
        );

        const hasYt = Boolean(track.youtubeId && state.ytReady);
        el.npSourceBadge.textContent = hasYt
            ? 'YouTube Hi-Fi'
            : (track.audioUrl ? 'Real Stream' : 'ClipOwn Stage');
        el.ytPlayerMount.classList.toggle('yt-idle', !hasYt);
        el.npEmblem.classList.toggle('hidden', hasYt || Boolean(track.artworkUrl));

        // Update play/pause button icon
        el.playPauseBtn.setAttribute('aria-label', state.isPlaying ? 'Pause' : 'Play');
        el.playPauseBtn.innerHTML = `<i data-lucide="${state.isPlaying ? 'pause' : 'play'}"></i>`;

        // Render Up Next
        const currentIndex = TRACKS.findIndex((t) => t.id === track.id);
        const upcoming = [
            ...TRACKS.slice(currentIndex + 1),
            ...TRACKS.slice(0, currentIndex),
        ].slice(0, 4);

        el.upNextList.innerHTML = '';
        upcoming.forEach((item) => {
            const li = document.createElement('li');
            li.className = 'up-next-item';
            li.innerHTML = `
                <div class="up-next-thumb" style="background: ${item.gradient}">
                    <i data-lucide="music"></i>
                </div>
                <div class="up-next-meta">
                    <div class="up-next-name">${item.title}</div>
                    <div class="up-next-artist">${item.artist} • ${item.langLabel}</div>
                </div>
            `;
            li.addEventListener('click', () => selectTrack(item.id, true));
            el.upNextList.appendChild(li);
        });

        updateLikedBadge();
        refreshIcons();
    }

    function updateLikedBadge() {
        const count = TRACKS.filter((t) => t.liked).length;
        el.likedCountBadge.textContent = String(count);
    }

    function toggleLike(trackId) {
        const track = TRACKS.find((t) => t.id === trackId);
        if (!track) return;
        track.liked = !track.liked;
        renderTracks();
        renderNowPlaying();
        const cur = getCurrentTrack();
        if (cur && cur.youtubeId && !state.ytPlayer && window.YT && window.YT.Player) {
            initYouTubePlayer(cur.youtubeId, false);
        }
    }

    function startTimer() {
        stopTimer();
        state.timerId = window.setInterval(() => {
            if (!state.isPlaying) return;
            const track = getCurrentTrack();
            if (state.ytPlayer && track.youtubeId && typeof state.ytPlayer.getCurrentTime === 'function') {
                const ytTime = Math.floor(state.ytPlayer.getCurrentTime() || 0);
                state.currentTime = Math.min(ytTime, track.durationSec);
            } else if (track.audioUrl && !audioEl.paused) {
                state.currentTime = Math.min(Math.floor(audioEl.currentTime || 0), track.durationSec);
            } else {
                state.currentTime += 1;
            }

            if (state.currentTime >= track.durationSec) {
                if (state.repeat) {
                    state.currentTime = 0;
                    if (state.ytPlayer && track.youtubeId) {
                        state.ytPlayer.seekTo(0, true);
                    }
                } else {
                    playNext();
                    return;
                }
            }

            el.seekSlider.value = String(state.currentTime);
            syncSliderVars(el.seekSlider);
            el.currentTimeLabel.textContent = formatTime(state.currentTime);
        }, 1000);
    }

    function stopTimer() {
        if (state.timerId) {
            window.clearInterval(state.timerId);
            state.timerId = null;
        }
    }

    function selectTrack(trackId, autoPlay = true) {
        const isSame = state.currentTrackId === trackId;
        if (isSame && autoPlay) {
            togglePlayPause();
            return;
        }

        state.currentTrackId = trackId;
        state.currentTime = 0;
        state.isPlaying = autoPlay;

        const track = getCurrentTrack();
        // Stop any previous HTML5 audio stream
        audioEl.pause();
        audioEl.removeAttribute('src');

        if (track.youtubeId) {
            if (state.ytReady && state.ytPlayer && typeof state.ytPlayer.loadVideoById === 'function') {
                state.ytPlayer.loadVideoById(track.youtubeId);
                if (!autoPlay && typeof state.ytPlayer.pauseVideo === 'function') state.ytPlayer.pauseVideo();
            } else if (window.YT && window.YT.Player) {
                initYouTubePlayer(track.youtubeId, autoPlay);
            }
        } else {
            if (state.ytReady && state.ytPlayer && typeof state.ytPlayer.stopVideo === 'function') {
                state.ytPlayer.stopVideo();
            }
            if (track.audioUrl) {
                audioEl.src = track.audioUrl;
                audioEl.volume = state.isMuted ? 0 : state.volume / 100;
                if (autoPlay) {
                    audioEl.play().catch(() => {});
                }
            }
        }

        if (state.isPlaying) {
            startTimer();
        } else {
            stopTimer();
        }

        renderTracks();
        renderNowPlaying();
        const cur = getCurrentTrack();
        if (cur && cur.youtubeId && !state.ytPlayer && window.YT && window.YT.Player) {
            initYouTubePlayer(cur.youtubeId, false);
        }
    }

    function togglePlayPause() {
        state.isPlaying = !state.isPlaying;
        const track = getCurrentTrack();
        if (track.youtubeId) {
            if (state.ytReady && state.ytPlayer && typeof state.ytPlayer.playVideo === 'function') {
                if (state.isPlaying) state.ytPlayer.playVideo();
                else state.ytPlayer.pauseVideo();
            } else if (!state.ytPlayer && window.YT && window.YT.Player) {
                initYouTubePlayer(track.youtubeId, state.isPlaying);
            }
        } else if (track.audioUrl) {
            if (!audioEl.src || audioEl.src !== track.audioUrl) {
                audioEl.src = track.audioUrl;
                audioEl.volume = state.isMuted ? 0 : state.volume / 100;
            }
            if (state.isPlaying) audioEl.play().catch(() => {});
            else audioEl.pause();
        }
        if (state.isPlaying) startTimer();
        else stopTimer();
        renderTracks();
        renderNowPlaying();
        const cur = getCurrentTrack();
        if (cur && cur.youtubeId && !state.ytPlayer && window.YT && window.YT.Player) {
            initYouTubePlayer(cur.youtubeId, false);
        }
    }

    function playNext() {
        const list = getFilteredTracks();
        const pool = list.length ? list : TRACKS;
        if (state.shuffle && pool.length > 1) {
            const choices = pool.filter((t) => t.id !== state.currentTrackId);
            const pick = choices[Math.floor(Math.random() * choices.length)];
            selectTrack(pick.id, true);
            return;
        }
        const idx = pool.findIndex((t) => t.id === state.currentTrackId);
        const next = pool[(idx + 1) % pool.length];
        selectTrack(next.id, true);
    }

    function playPrev() {
        if (state.currentTime > 4) {
            state.currentTime = 0;
            renderNowPlaying();
            return;
        }
        const list = getFilteredTracks();
        const pool = list.length ? list : TRACKS;
        const idx = pool.findIndex((t) => t.id === state.currentTrackId);
        const prev = pool[(idx - 1 + pool.length) % pool.length];
        selectTrack(prev.id, true);
    }

    function renderLibrary() {
        ['playlists', 'artists', 'albums'].forEach((type) => {
            const listEl = document.getElementById(`${type.slice(0, -1)}List`);
            if (!listEl) return;
            listEl.innerHTML = '';
            LIBRARY_DATA[type].forEach((item) => {
                const li = document.createElement('li');
                li.innerHTML = `
                    <button type="button" class="library-item-btn">
                        <span class="lib-thumb" style="background: ${item.bg}">${item.name.charAt(0)}</span>
                        <span class="lib-meta">
                            <span class="lib-name">${item.name}</span>
                            <span class="lib-sub">${item.sub}</span>
                        </span>
                    </button>
                `;
                li.querySelector('button').addEventListener('click', () => {
                    setCategory(item.category);
                });
                listEl.appendChild(li);
            });
        });
    }

    async function fetchItunesFallback(term, langKey) {
        const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=IN&media=music&entity=song&limit=12`;
        const resp = await fetch(url);
        if (!resp.ok) throw new Error('iTunes fallback failed');
        const json = await resp.json();
        const labelMap = {
            all: 'Featured',
            trending: 'Trending',
            tamil: 'Tamil',
            hindi: 'Hindi',
            telugu: 'Telugu',
            malayalam: 'Malayalam',
            electronic: 'Electronic',
            lofi: 'Lo-Fi & Chill',
        };
        return (json.results || [])
            .filter((r) => Boolean(r.previewUrl))
            .map((r) => ({
                id: `itunes-${r.trackId}`,
                title: r.trackName || 'Untitled',
                artist: r.artistName || 'Unknown Artist',
                language: langKey,
                langLabel: labelMap[langKey] || 'Music',
                tag: `${labelMap[langKey] || 'Music'} • ${r.collectionName || 'Single'}`,
                bpm: '114 BPM',
                durationSec: 30,
                gradient: 'linear-gradient(135deg, #4f46e5 0%, #8b5cf6 48%, #ec4899 100%)',
                artworkUrl: (r.artworkUrl100 || '').replace('100x100bb', '400x400bb'),
                youtubeId: '',
                audioUrl: r.previewUrl,
                trending: true,
                liked: false,
            }));
    }

    function mergeTracksFromApi(incoming) {
        if (!Array.isArray(incoming) || incoming.length === 0) return;
        const likedIds = new Set(TRACKS.filter((t) => t.liked).map((t) => t.id));
        TRACKS = incoming.map((t) => ({
            ...t,
            liked: Boolean(t.liked || likedIds.has(t.id)),
        }));
        if (!TRACKS.some((t) => t.id === state.currentTrackId)) {
            state.currentTrackId = TRACKS[0].id;
            state.currentTime = 0;
            state.isPlaying = false;
            audioEl.pause();
        }
        renderTracks();
        renderNowPlaying();
        const cur = getCurrentTrack();
        if (cur && cur.youtubeId && !state.ytPlayer && window.YT && window.YT.Player) {
            initYouTubePlayer(cur.youtubeId, false);
        }
    }

    async function loadFeed(category) {
        const lang = category || 'all';
        try {
            const resp = await fetch(`${API_BASE}/api/music/feed?lang=${encodeURIComponent(lang)}`);
            if (resp.ok) {
                const data = await resp.json();
                if (Array.isArray(data.tracks) && data.tracks.length > 0) {
                    state.provider = data.provider || 'api';
                    mergeTracksFromApi(data.tracks);
                    return;
                }
            }
        } catch {
            // Fall through to direct iTunes IN fetch when backend is offline
        }

        try {
            const term = ITUNES_FALLBACK_TERMS[lang] || ITUNES_FALLBACK_TERMS.all;
            const tracks = await fetchItunesFallback(term, lang);
            if (tracks.length > 0) {
                state.provider = 'itunes_direct';
                mergeTracksFromApi(tracks);
            }
        } catch {
            // Keep built-in fallback tracks if offline
        }
    }

    async function runRemoteSearch(query) {
        const clean = query.trim();
        if (!clean) {
            loadFeed(state.activeCategory);
            return;
        }
        try {
            const resp = await fetch(
                `${API_BASE}/api/music/search?q=${encodeURIComponent(clean)}&lang=${encodeURIComponent(state.activeCategory)}`
            );
            if (resp.ok) {
                const data = await resp.json();
                if (Array.isArray(data.tracks) && data.tracks.length > 0) {
                    state.provider = data.provider || 'api';
                    mergeTracksFromApi(data.tracks);
                    return;
                }
            }
        } catch {
            // Fall through to direct iTunes IN search
        }

        try {
            const tracks = await fetchItunesFallback(clean, state.activeCategory);
            if (tracks.length > 0) {
                state.provider = 'itunes_direct';
                mergeTracksFromApi(tracks);
            }
        } catch {
            renderTracks();
        }
    }

    function setCategory(category) {
        state.activeCategory = category;
        document.querySelectorAll('.cat-pill').forEach((btn) => {
            const selected = btn.dataset.category === category;
            btn.setAttribute('aria-selected', String(selected));
            if (selected) {
                btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
        });
        renderHero();
        renderTracks();
        if (!state.searchQuery.trim()) {
            loadFeed(category);
        }
    }

    function bindEvents() {
        // Sidebar nav
        document.querySelectorAll('.sidebar-nav-item').forEach((btn) => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.sidebar-nav-item').forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                state.activeView = btn.dataset.view;
                if (state.activeView === 'search') {
                    el.searchInput.focus();
                }
                renderTracks();
            });
        });

        // Library tabs
        const libTabs = Array.from(document.querySelectorAll('.lib-tab'));
        const libPanels = Array.from(document.querySelectorAll('.library-panel'));
        libTabs.forEach((tab) => {
            tab.addEventListener('click', () => {
                libTabs.forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
                libPanels.forEach((p) => {
                    p.hidden = p.getAttribute('aria-labelledby') !== tab.id;
                });
            });
        });

        // Category pills
        document.querySelectorAll('.cat-pill').forEach((btn) => {
            btn.addEventListener('click', () => setCategory(btn.dataset.category));
        });

        // Search
        el.searchInput.addEventListener('input', (e) => {
            state.searchQuery = e.target.value;
            renderTracks();
            if (state.searchDebounceId) window.clearTimeout(state.searchDebounceId);
            state.searchDebounceId = window.setTimeout(() => {
                runRemoteSearch(state.searchQuery);
            }, 380);
        });

        // Hero actions
        el.heroPlayBtn.addEventListener('click', () => {
            const tracks = getFilteredTracks();
            if (tracks.length) selectTrack(tracks[0].id, true);
        });
        el.heroQueueBtn.addEventListener('click', () => {
            el.shell.classList.remove('np-collapsed');
        });

        // Player buttons
        el.playPauseBtn.addEventListener('click', togglePlayPause);
        el.nextBtn.addEventListener('click', playNext);
        el.prevBtn.addEventListener('click', playPrev);

        el.shuffleBtn.addEventListener('click', () => {
            state.shuffle = !state.shuffle;
            el.shuffleBtn.setAttribute('aria-pressed', String(state.shuffle));
        });

        el.repeatBtn.addEventListener('click', () => {
            state.repeat = !state.repeat;
            el.repeatBtn.setAttribute('aria-pressed', String(state.repeat));
        });

        el.npLikeBtn.addEventListener('click', () => toggleLike(state.currentTrackId));
        el.barLikeBtn.addEventListener('click', () => toggleLike(state.currentTrackId));

        // Sliders
        syncSliderVars(el.seekSlider);
        syncSliderVars(el.volumeSlider);

        el.seekSlider.addEventListener('input', (e) => {
            state.currentTime = Number(e.target.value);
            syncSliderVars(el.seekSlider);
            el.currentTimeLabel.textContent = formatTime(state.currentTime);
            const track = getCurrentTrack();
            if (state.ytPlayer && track.youtubeId && typeof state.ytPlayer.seekTo === 'function') {
                state.ytPlayer.seekTo(state.currentTime, true);
            } else if (track.audioUrl && Number.isFinite(audioEl.duration)) {
                audioEl.currentTime = state.currentTime;
            }
        });

        el.volumeSlider.addEventListener('input', (e) => {
            state.volume = Number(e.target.value);
            state.isMuted = state.volume === 0;
            syncSliderVars(el.volumeSlider);
            audioEl.muted = state.isMuted;
            audioEl.volume = state.volume / 100;
            if (state.ytReady && state.ytPlayer && typeof state.ytPlayer.setVolume === 'function') {
                if (!state.isMuted && typeof state.ytPlayer.unMute === 'function') state.ytPlayer.unMute();
                state.ytPlayer.setVolume(state.volume);
            }
        });

        el.muteBtn.addEventListener('click', () => {
            state.isMuted = !state.isMuted;
            const targetVol = state.isMuted ? 0 : (state.volume || 80);
            el.volumeSlider.value = String(targetVol);
            syncSliderVars(el.volumeSlider);
            audioEl.muted = state.isMuted;
            audioEl.volume = targetVol / 100;
            if (state.ytReady && state.ytPlayer && typeof state.ytPlayer.setVolume === 'function') {
                if (state.isMuted && typeof state.ytPlayer.mute === 'function') state.ytPlayer.mute();
                else if (!state.isMuted && typeof state.ytPlayer.unMute === 'function') state.ytPlayer.unMute();
                state.ytPlayer.setVolume(targetVol);
            }
        });

        audioEl.addEventListener('ended', () => {
            if (state.repeat) {
                audioEl.currentTime = 0;
                audioEl.play().catch(() => {});
            } else {
                playNext();
            }
        });

        // Now Playing collapse/expand
        el.closeNowPlayingBtn.addEventListener('click', () => {
            el.shell.classList.add('np-collapsed');
            el.queueToggleBtn.classList.remove('active-soft');
        });

        const toggleNowPlaying = () => {
            const collapsed = el.shell.classList.toggle('np-collapsed');
            el.queueToggleBtn.classList.toggle('active-soft', !collapsed);
        };
        el.openNowPlayingBtn.addEventListener('click', toggleNowPlaying);
        el.queueToggleBtn.addEventListener('click', toggleNowPlaying);
        if (el.lyricsBtn) {
            el.lyricsBtn.addEventListener('click', () => {
                el.shell.classList.remove('np-collapsed');
                el.queueToggleBtn.classList.add('active-soft');
                el.lyricsBtn.classList.toggle('active-soft');
            });
        }

        // 390px mobile preview toggle
        el.viewportToggleBtn.addEventListener('click', () => {
            const active = document.body.classList.toggle('mobile-preview');
            el.viewportToggleBtn.setAttribute('aria-pressed', String(active));
        });

        // New Playlist Dialog
        el.newPlaylistBtn.addEventListener('click', () => {
            if (typeof el.newPlaylistDialog.showModal === 'function') {
                el.newPlaylistDialog.showModal();
                el.playlistNameInput.focus();
            }
        });
        el.cancelPlaylistBtn.addEventListener('click', () => {
            el.newPlaylistDialog.close();
        });
        el.newPlaylistForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const name = el.playlistNameInput.value.trim();
            if (!name) return;
            LIBRARY_DATA.playlists.unshift({
                name,
                sub: 'Playlist • 0 songs',
                bg: 'linear-gradient(135deg, #6366f1, #ec4899)',
                category: state.activeCategory,
            });
            el.playlistNameInput.value = '';
            el.newPlaylistDialog.close();
            renderLibrary();
        });
    }

    function refreshIcons() {
        if (window.lucide && typeof window.lucide.createIcons === 'function') {
            window.lucide.createIcons();
        }
    }

    // YouTube IFrame API initialization (passes a real videoId so embed loads immediately)
    function initYouTubePlayer(initialVideoId, autoPlay = false) {
        if (state.ytPlayer || !window.YT || !window.YT.Player) return;
        const vid = initialVideoId || (getCurrentTrack() && getCurrentTrack().youtubeId);
        if (!vid) return;

        state.ytPlayer = new window.YT.Player('ytPlayerSlot', {
            height: '100%',
            width: '100%',
            videoId: vid,
            playerVars: {
                autoplay: autoPlay ? 1 : 0,
                controls: 1,
                rel: 0,
                modestbranding: 1,
                playsinline: 1,
            },
            events: {
                onReady: () => {
                    state.ytReady = true;
                    if (!state.isMuted && typeof state.ytPlayer.unMute === 'function') {
                        state.ytPlayer.unMute();
                    }
                    state.ytPlayer.setVolume(state.volume);
                    const track = getCurrentTrack();
                    if (track && track.youtubeId && track.youtubeId !== vid) {
                        if (state.isPlaying) {
                            state.ytPlayer.loadVideoById(track.youtubeId);
                        } else {
                            state.ytPlayer.cueVideoById(track.youtubeId);
                        }
                    } else if (state.isPlaying && typeof state.ytPlayer.playVideo === 'function') {
                        state.ytPlayer.playVideo();
                    }
                    renderNowPlaying();
                },
                onStateChange: (event) => {
                    if (event.data === window.YT.PlayerState.PLAYING) {
                        if (!state.isMuted && typeof state.ytPlayer.unMute === 'function') {
                            state.ytPlayer.unMute();
                        }
                        if (typeof state.ytPlayer.setVolume === 'function') {
                            state.ytPlayer.setVolume(state.volume);
                        }
                        const track = getCurrentTrack();
                        const dur = Math.floor(state.ytPlayer.getDuration() || 0);
                        if (track && dur > 0) {
                            track.durationSec = dur;
                        }
                        state.isPlaying = true;
                        startTimer();
                        renderTracks();
                        renderNowPlaying();
                    } else if (event.data === window.YT.PlayerState.PAUSED) {
                        state.isPlaying = false;
                        stopTimer();
                        renderTracks();
                        renderNowPlaying();
                    } else if (event.data === window.YT.PlayerState.ENDED) {
                        if (state.repeat) {
                            state.ytPlayer.seekTo(0, true);
                            state.ytPlayer.playVideo();
                        } else {
                            playNext();
                        }
                    }
                },
                onError: async () => {
                    const track = getCurrentTrack();
                    if (!track || !track.youtubeId) return;
                    const vid = track.youtubeId;
                    track.youtubeId = '';

                    // Try backend stream proxy first, then iTunes IN audio fallback so sound always plays
                    const streamUrl = `${API_BASE}/api/music/stream?video_id=${encodeURIComponent(vid)}`;
                    try {
                        const headResp = await fetch(streamUrl, { method: 'HEAD' });
                        if (headResp.ok) {
                            track.audioUrl = streamUrl;
                            audioEl.src = streamUrl;
                            audioEl.muted = state.isMuted;
                            audioEl.volume = state.isMuted ? 0 : state.volume / 100;
                            if (state.isPlaying) await audioEl.play();
                            renderNowPlaying();
                            return;
                        }
                    } catch {
                        // Fall through to iTunes audio fallback
                    }

                    try {
                        const cleanTitle = track.title.split('|')[0].replace(/\(.*?\)/g, '').trim();
                        const results = await fetchItunesFallback(cleanTitle || track.title, track.language);
                        if (results.length > 0 && results[0].audioUrl) {
                            track.audioUrl = results[0].audioUrl;
                            track.durationSec = results[0].durationSec || 30;
                            audioEl.src = track.audioUrl;
                            audioEl.muted = state.isMuted;
                            audioEl.volume = state.isMuted ? 0 : state.volume / 100;
                            if (state.isPlaying) await audioEl.play();
                            renderTracks();
                            renderNowPlaying();
                            return;
                        }
                    } catch {
                        // Ignore
                    }

                    state.isPlaying = false;
                    stopTimer();
                    renderTracks();
                    renderNowPlaying();
                },
            },
        });
    }

    window.onYouTubeIframeAPIReady = () => {
        const track = getCurrentTrack();
        if (track && track.youtubeId) {
            initYouTubePlayer(track.youtubeId, state.isPlaying);
        }
    };

    // Wavy Progress Bar (BPM-optimized sine wave)
    let wavePhase = 0;
    let waveAmp = 0;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    function parseBpm(bpmStr) {
        const match = String(bpmStr || '').match(/\d+/);
        return match ? Number(match[0]) : 110;
    }

    function drawWavyProgress() {
        const canvas = el.wavyCanvas;
        if (canvas) {
            const rect = canvas.getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;
            const width = Math.max(1, Math.floor(rect.width));
            const height = Math.max(1, Math.floor(rect.height));

            if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
                canvas.width = width * dpr;
                canvas.height = height * dpr;
            }

            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                ctx.clearRect(0, 0, width, height);

                const track = getCurrentTrack();
                const bpm = parseBpm(track.bpm);
                const duration = Math.max(1, track.durationSec);
                const progress = Math.min(1, Math.max(0, state.currentTime / duration));

                const pad = 6;
                const usableW = Math.max(1, width - pad * 2);
                const midY = height / 2;
                const splitX = pad + usableW * progress;

                // Smoothly interpolate amplitude: lively when playing, calm flat when paused
                const targetAmp = state.isPlaying && !reducedMotion.matches
                    ? Math.min(4.2, Math.max(2.2, (bpm / 120) * 3.2))
                    : 0.6;
                waveAmp += (targetAmp - waveAmp) * 0.12;

                if (state.isPlaying && !reducedMotion.matches) {
                    wavePhase += (bpm / 60) * 0.055;
                }

                // 1. Unplayed track (clean flat line)
                ctx.beginPath();
                ctx.moveTo(splitX, midY);
                ctx.lineTo(pad + usableW, midY);
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
                ctx.lineWidth = 3;
                ctx.lineCap = 'round';
                ctx.stroke();

                // 2. Played wavy portion (BPM-scaled frequency)
                if (splitX > pad) {
                    const freq = 0.055 + (bpm / 140) * 0.035;
                    const grad = ctx.createLinearGradient(pad, 0, pad + usableW, 0);
                    grad.addColorStop(0, '#6366f1');
                    grad.addColorStop(0.55, '#c026d3');
                    grad.addColorStop(1, '#ec4899');

                    ctx.beginPath();
                    for (let x = pad; x <= splitX; x += 2) {
                        const t = (x - pad) * freq - wavePhase;
                        const edgeFade = Math.min(1, (x - pad) / 8);
                        const y = midY + Math.sin(t) * waveAmp * edgeFade;
                        if (x === pad) ctx.moveTo(x, y);
                        else ctx.lineTo(x, y);
                    }
                    ctx.strokeStyle = grad;
                    ctx.lineWidth = 3;
                    ctx.lineCap = 'round';
                    ctx.stroke();
                }

                // 3. Thumb dot
                ctx.beginPath();
                ctx.arc(splitX, midY, 5.5, 0, Math.PI * 2);
                ctx.fillStyle = '#ffffff';
                ctx.shadowColor = 'rgba(236, 72, 153, 0.65)';
                ctx.shadowBlur = 8;
                ctx.fill();
                ctx.shadowBlur = 0;
            }
        }
        window.requestAnimationFrame(drawWavyProgress);
    }

    // Init
    bindEvents();
    renderLibrary();
    renderHero();
    renderTracks();
    renderNowPlaying();
    loadFeed('all');
    window.requestAnimationFrame(drawWavyProgress);
})();
