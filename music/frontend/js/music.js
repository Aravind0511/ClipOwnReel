/* ==========================================================================
   ClipOwn Music — Redesigned UI & Full-Track Audio Controller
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
            audioUrl: '',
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
            audioUrl: '',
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
            audioUrl: '',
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
            audioUrl: '',
        },
    ];

    const PLAYLISTS_STORAGE_KEY = 'clipown_music_playlists';
    const DEFAULT_PLAYLISTS = [
        { id: 'pl-tamil', name: 'Tamil Latest 2026', category: 'tamil', gradient: 'linear-gradient(135deg, #db2777, #8b5cf6)', tracks: [FALLBACK_TRACKS[1]] },
        { id: 'pl-hindi', name: 'Hindi Night Drive', category: 'hindi', gradient: 'linear-gradient(135deg, #f97316, #ec4899)', tracks: [FALLBACK_TRACKS[2]] },
        { id: 'pl-telugu', name: 'Telugu & Mollywood', category: 'telugu', gradient: 'linear-gradient(135deg, #10b981, #3b82f6)', tracks: [FALLBACK_TRACKS[3]] },
    ];

    function loadPlaylists() {
        try {
            const raw = localStorage.getItem(PLAYLISTS_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch {
            // Ignore
        }
        return DEFAULT_PLAYLISTS.map((p) => ({ ...p, tracks: [...p.tracks] }));
    }

    function savePlaylists() {
        try {
            localStorage.setItem(PLAYLISTS_STORAGE_KEY, JSON.stringify(PLAYLISTS));
        } catch {
            // Ignore
        }
        syncLibraryToCloud();
    }

    function syncLibraryToCloud() {
        const cloud = window.ClipOwnCloud;
        const user = cloud && cloud.getUser ? cloud.getUser() : null;
        if (!user) return;
        const likedTracks = TRACKS.filter((t) => t.liked);
        cloud.saveUserLibrary(user.uid, {
            playlists: PLAYLISTS,
            likedTracks,
            recentlyPlayed: getRecentlyPlayed(),
        }).catch(() => {});
    }

    function syncPrefsToCloud() {
        const cloud = window.ClipOwnCloud;
        const user = cloud && cloud.getUser ? cloud.getUser() : null;
        if (!user) return;
        cloud.saveUserPrefs(user.uid, {
            displayName: user.displayName || '',
            email: user.email || '',
            preferredLang: localStorage.getItem(PREFERRED_LANG_KEY) || 'all',
            volume: state.volume,
        }).catch(() => {});
    }

    function getRecentlyPlayed() {
        try {
            const raw = localStorage.getItem(RECENTLY_PLAYED_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    function recordRecentlyPlayed(track) {
        if (!track || !track.id) return;
        const next = [
            { ...track },
            ...getRecentlyPlayed().filter((t) => t.id !== track.id),
        ].slice(0, 20);
        try {
            localStorage.setItem(RECENTLY_PLAYED_KEY, JSON.stringify(next));
        } catch {
            // Ignore
        }
        syncLibraryToCloud();
    }

    function openRecentlyPlayedView() {
        const recentPl = {
            id: '__recently_played__',
            name: 'Recently Played',
            curator: 'Your Listening History',
            gradient: 'linear-gradient(135deg, #0ea5e9 0%, #6366f1 55%, #ec4899 100%)',
            tracks: getRecentlyPlayed(),
        };
        state.activePlaylistId = recentPl.id;
        renderPlaylistDetail(recentPl);
    }

    let PLAYLISTS = loadPlaylists();

    let TRACKS = [...FALLBACK_TRACKS];
    const audioEl = new Audio();
    audioEl.preload = 'metadata';

    const VOLUME_STORAGE_KEY = 'clipown_music_volume';
    const savedVolume = (() => {
        try {
            const v = Number(localStorage.getItem(VOLUME_STORAGE_KEY));
            return Number.isFinite(v) && v >= 0 && v <= 100 ? v : 35;
        } catch {
            return 35;
        }
    })();

    const state = {
        currentTrackId: TRACKS[0].id,
        currentTrack: TRACKS[0],
        isPlaying: false,
        currentTime: 0,
        volume: savedVolume,
        isMuted: savedVolume === 0,
        activeView: 'home',
        activeLibView: 'playlists',
        activeCategory: 'all',
        searchQuery: '',
        timerId: null,
        ytPlayer: null,
        ytReady: false,
        pendingYtTrackId: null,
        provider: 'loading',
        searchDebounceId: null,
        contextTrackId: null,
        contextPlaylistId: null,
        activePlaylistId: null,
        dragTrackIndex: null,
        historyStack: [{ view: 'home', libView: 'playlists', category: 'all' }],
        historyIndex: 0,
    };

    const SEARCH_HISTORY_KEY = 'clipown_music_search_history';
    const PREFERRED_LANG_KEY = 'clipown_music_preferred_lang';
    const RECENTLY_PLAYED_KEY = 'clipown_music_recently_played';
    const KEYWORD_SUGGESTIONS = [
        'Anirudh Tamil Hits',
        'A.R. Rahman Tamil',
        'Yuvan Shankar Raja',
        'Arijit Singh Hindi',
        'Sushin Shyam Malayalam',
        'Thaman S Telugu',
        'Devi Sri Prasad',
        'Kollywood Melody',
        'Bollywood Night Drive',
        'Lo-Fi Chill Beats',
        'Synthwave Electronic',
        'Puli Tamil Songs',
    ];

    const el = {
        shell: document.getElementById('musicShell'),
        nowPlayingPanel: document.getElementById('nowPlayingPanel'),
        searchViewPanel: document.getElementById('searchViewPanel'),
        searchHistoryChips: document.getElementById('searchHistoryChips'),
        searchRecChips: document.getElementById('searchRecChips'),
        searchRecHeading: document.getElementById('searchRecHeading'),
        clearSearchHistoryBtn: document.getElementById('clearSearchHistoryBtn'),
        mobileSearchBtn: document.getElementById('mobileSearchBtn'),
        sidebarToggleBrand: document.getElementById('sidebarToggleBrand'),
        topbarSidebarBtn: document.getElementById('topbarSidebarBtn'),
        musicSettingsBtn: document.getElementById('musicSettingsBtn'),
        musicSettingsDialog: document.getElementById('musicSettingsDialog'),
        musicSettingsForm: document.getElementById('musicSettingsForm'),
        preferredLangSelect: document.getElementById('preferredLangSelect'),
        customLangInput: document.getElementById('customLangInput'),
        cancelSettingsBtn: document.getElementById('cancelSettingsBtn'),
        homeDashboard: document.getElementById('homeDashboard'),
        homeTrendingTitle: document.getElementById('homeTrendingTitle'),
        homeTrendingSub: document.getElementById('homeTrendingSub'),
        homeTrendingArt: document.getElementById('homeTrendingArt'),
        homeTrendingPlayBtn: document.getElementById('homeTrendingPlayBtn'),
        homeTrendingShuffleBtn: document.getElementById('homeTrendingShuffleBtn'),
        listenAgainGrid: document.getElementById('listenAgainGrid'),
        featuredPlaylistsRow: document.getElementById('featuredPlaylistsRow'),
        listenAgainSeeAllBtn: document.getElementById('listenAgainSeeAllBtn'),
        featuredPlSeeAllBtn: document.getElementById('featuredPlSeeAllBtn'),
        mobileLibraryBtn: document.getElementById('mobileLibraryBtn'),
        openLibraryViewBtn: document.getElementById('openLibraryViewBtn'),
        libraryViewPanel: document.getElementById('libraryViewPanel'),
        libPlaylistsGrid: document.getElementById('libPlaylistsGrid'),
        playlistDetailView: document.getElementById('playlistDetailView'),
        playlistHeroBanner: document.getElementById('playlistHeroBanner'),
        playlistHeroCover: document.getElementById('playlistHeroCover'),
        playlistDetailTitle: document.getElementById('playlistDetailTitle'),
        playlistDetailMeta: document.getElementById('playlistDetailMeta'),
        playlistDetailCount: document.getElementById('playlistDetailCount'),
        playlistTrackList: document.getElementById('playlistTrackList'),
        backToLibBtn: document.getElementById('backToLibBtn'),
        editPlaylistBtn: document.getElementById('editPlaylistBtn'),
        playPlaylistAllBtn: document.getElementById('playPlaylistAllBtn'),
        shufflePlaylistBtn: document.getElementById('shufflePlaylistBtn'),
        addSongsToPlBtn: document.getElementById('addSongsToPlBtn'),
        resumePlaylistCard: document.getElementById('resumePlaylistCard'),
        resumeTrackName: document.getElementById('resumeTrackName'),
        resumePlaylistBtn: document.getElementById('resumePlaylistBtn'),
        libNewPlaylistBtn: document.getElementById('libNewPlaylistBtn'),
        categoryStrip: document.querySelector('.category-strip'),
        browseSectionHead: document.getElementById('browseSectionHead'),
        editPlaylistDialog: document.getElementById('editPlaylistDialog'),
        editPlaylistForm: document.getElementById('editPlaylistForm'),
        editPlaylistNameInput: document.getElementById('editPlaylistNameInput'),
        editPlaylistCuratorInput: document.getElementById('editPlaylistCuratorInput'),
        editPlaylistCoverUrlInput: document.getElementById('editPlaylistCoverUrlInput'),
        editPlaylistCoverFileInput: document.getElementById('editPlaylistCoverFileInput'),
        cancelEditPlaylistBtn: document.getElementById('cancelEditPlaylistBtn'),
        trackList: document.getElementById('trackList'),
        playlistList: document.getElementById('playlistList'),
        upNextList: document.getElementById('upNextList'),
        trackCountLabel: document.getElementById('trackCountLabel'),
        sectionHeading: document.getElementById('sectionHeading'),
        searchInput: document.getElementById('musicSearchInput'),
        mobileSearchInput: document.getElementById('mobileSearchInput'),
        mainScrollArea: document.querySelector('.main-scroll-area'),
        likedCountBadge: document.getElementById('likedCountBadge'),
        navBackBtn: document.getElementById('navBackBtn'),
        navFwdBtn: document.getElementById('navFwdBtn'),
        npStageCard: document.getElementById('npStageCard'),
        npEmblem: document.getElementById('npEmblem'),
        ytPlayerMount: document.getElementById('ytPlayerMount'),
        npBpmChip: document.getElementById('npBpmChip'),
        npStageTag: document.getElementById('npStageTag'),
        npTitle: document.getElementById('npTitle'),
        npArtist: document.getElementById('npArtist'),
        npLikeBtn: document.getElementById('npLikeBtn'),
        npSourceBadge: document.getElementById('npSourceBadge'),
        playerTrackTrigger: document.getElementById('playerTrackTrigger'),
        barThumb: document.getElementById('barThumb'),
        barTitle: document.getElementById('barTitle'),
        barArtist: document.getElementById('barArtist'),
        barLikeBtn: document.getElementById('barLikeBtn'),
        barAddPlaylistBtn: document.getElementById('barAddPlaylistBtn'),
        playPauseBtn: document.getElementById('playPauseBtn'),
        prevBtn: document.getElementById('prevBtn'),
        nextBtn: document.getElementById('nextBtn'),
        seekSlider: document.getElementById('seekSlider'),
        wavyCanvas: document.getElementById('wavyProgressCanvas'),
        currentTimeLabel: document.getElementById('currentTimeLabel'),
        durationLabel: document.getElementById('durationLabel'),
        volumeSlider: document.getElementById('volumeSlider'),
        muteBtn: document.getElementById('muteBtn'),
        closeNowPlayingBtn: document.getElementById('closeNowPlayingBtn'),
        openNowPlayingBtn: document.getElementById('openNowPlayingBtn'),
        trackContextMenu: document.getElementById('trackContextMenu'),
        playlistContextMenu: document.getElementById('playlistContextMenu'),
        musicToast: document.getElementById('musicToast'),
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
        return TRACKS.find((t) => t.id === state.currentTrackId) || state.currentTrack || TRACKS[0];
    }

    function openNowPlaying() {
        el.shell.classList.remove('np-collapsed');
        el.nowPlayingPanel.setAttribute('aria-hidden', 'false');
    }

    function closeNowPlaying() {
        el.shell.classList.add('np-collapsed');
        el.nowPlayingPanel.setAttribute('aria-hidden', 'true');
    }

    function toggleNowPlaying() {
        if (el.shell.classList.contains('np-collapsed')) {
            openNowPlaying();
        } else {
            closeNowPlaying();
        }
    }

    function updateHistoryButtons() {
        el.navBackBtn.disabled = state.historyIndex <= 0;
        el.navFwdBtn.disabled = state.historyIndex >= state.historyStack.length - 1;
    }

    function pushHistory(snapshot) {
        const current = state.historyStack[state.historyIndex];
        if (
            current &&
            current.view === snapshot.view &&
            current.libView === snapshot.libView &&
            current.category === snapshot.category
        ) {
            return;
        }
        state.historyStack = state.historyStack.slice(0, state.historyIndex + 1);
        state.historyStack.push(snapshot);
        state.historyIndex = state.historyStack.length - 1;
        updateHistoryButtons();
    }

    function applyNavSnapshot(snap, recordHistory = false) {
        state.activeView = snap.view;
        state.activeLibView = snap.libView;
        state.activeCategory = snap.category;

        document.querySelectorAll('.sidebar-nav-item').forEach((b) => {
            b.classList.toggle('active', b.dataset.view === state.activeView);
        });
        document.querySelectorAll('.mobile-nav-btn').forEach((b) => {
            b.classList.toggle('active', b.dataset.mobileView === state.activeView);
        });
        document.querySelectorAll('.lib-nav-item').forEach((b) => {
            b.classList.toggle('active', b.dataset.libView === state.activeLibView);
        });
        document.querySelectorAll('.cat-pill').forEach((btn) => {
            const selected = btn.dataset.category === state.activeCategory;
            btn.setAttribute('aria-selected', String(selected));
            if (selected) {
                btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
        });

        if (recordHistory) pushHistory(snap);
        updateHistoryButtons();
        if (el.mainScrollArea) el.mainScrollArea.scrollTop = 0;
        renderSearchView();
        renderLibraryView();
        renderTracks();
        if (!state.searchQuery.trim() && state.activeView !== 'library') {
            loadFeed(state.activeCategory);
        }
    }

    function getSearchHistory() {
        try {
            const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    function saveSearchHistory(term) {
        const clean = (term || '').trim();
        if (clean.length < 2) return;
        const next = [clean, ...getSearchHistory().filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
        try {
            localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
        } catch {
            // Ignore storage quota errors
        }
        renderSearchView();
    }

    function removeSearchHistoryItem(term) {
        const next = getSearchHistory().filter((t) => t !== term);
        try {
            localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
        } catch {
            // Ignore
        }
        renderSearchView();
    }

    function renderSearchView() {
        if (!el.searchViewPanel) return;
        const isSearch = state.activeView === 'search';
        el.searchViewPanel.classList.toggle('hidden', !isSearch);
        if (!isSearch) return;

        // 1. Recent Searches
        const history = getSearchHistory();
        el.searchHistoryChips.innerHTML = '';
        if (history.length === 0) {
            const empty = document.createElement('span');
            empty.className = 'section-meta';
            empty.textContent = 'No recent searches yet.';
            el.searchHistoryChips.appendChild(empty);
        } else {
            history.forEach((term) => {
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'search-chip';
                chip.innerHTML = `<span>${term}</span><span class="search-chip-del" aria-label="Remove ${term}">×</span>`;
                chip.addEventListener('click', (e) => {
                    if (e.target.classList.contains('search-chip-del')) {
                        e.stopPropagation();
                        removeSearchHistoryItem(term);
                        return;
                    }
                    el.searchInput.value = term;
                    state.searchQuery = term;
                    runRemoteSearch(term);
                });
                el.searchHistoryChips.appendChild(chip);
            });
        }

        // 2. Keyword Recommendations
        const q = state.searchQuery.trim().toLowerCase();
        el.searchRecHeading.textContent = q ? `Recommendations for "${state.searchQuery.trim()}"` : 'Recommended for You';
        const trackHints = TRACKS.map((t) => t.title.split('|')[0].trim()).filter(Boolean);
        const pool = Array.from(new Set([...KEYWORD_SUGGESTIONS, ...trackHints]));
        const matches = q
            ? pool.filter((item) => item.toLowerCase().includes(q)).slice(0, 8)
            : KEYWORD_SUGGESTIONS.slice(0, 8);

        el.searchRecChips.innerHTML = '';
        (matches.length ? matches : KEYWORD_SUGGESTIONS.slice(0, 6)).forEach((rec) => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'search-chip';
            chip.textContent = rec;
            chip.addEventListener('click', () => {
                el.searchInput.value = rec;
                state.searchQuery = rec;
                saveSearchHistory(rec);
                runRemoteSearch(rec);
            });
            el.searchRecChips.appendChild(chip);
        });
    }

    function getFilteredTracks() {
        // When in Search view with a query, trust remote search results directly
        if (state.activeView === 'search' && state.searchQuery.trim()) {
            return TRACKS;
        }
        return TRACKS.filter((track) => {
            if (state.activeView === 'library' && state.activeLibView === 'liked' && !track.liked) {
                return false;
            }
            if (state.activeCategory === 'trending' && !track.trending) return false;
            if (
                state.activeCategory !== 'all' &&
                state.activeCategory !== 'trending' &&
                track.language &&
                track.language !== 'all' &&
                track.language !== state.activeCategory
            ) {
                return false;
            }
            return true;
        });
    }

    function getPlaylistCover(pl) {
        if (pl.coverUrl) return pl.coverUrl;
        const withArt = (pl.tracks || []).find((t) => Boolean(t.artworkUrl));
        return withArt ? withArt.artworkUrl : '';
    }

    function renderPlaylists() {
        el.playlistList.innerHTML = '';
        PLAYLISTS.forEach((pl) => {
            const li = document.createElement('li');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'nested-playlist-btn';
            btn.textContent = pl.name;
            btn.addEventListener('click', () => {
                state.activePlaylistId = pl.id;
                applyNavSnapshot({ view: 'library', libView: 'playlists', category: state.activeCategory }, true);
            });
            li.appendChild(btn);
            el.playlistList.appendChild(li);
        });
    }

    function movePlaylistTrack(playlistId, fromIdx, toIdx) {
        const pl = PLAYLISTS.find((p) => p.id === playlistId);
        if (!pl || fromIdx === toIdx || toIdx < 0 || toIdx >= pl.tracks.length) return;
        const [moved] = pl.tracks.splice(fromIdx, 1);
        pl.tracks.splice(toIdx, 0, moved);
        savePlaylists();
        renderPlaylistDetail(pl);
    }

    function removePlaylistTrack(playlistId, idx) {
        const pl = PLAYLISTS.find((p) => p.id === playlistId);
        if (!pl) return;
        pl.tracks.splice(idx, 1);
        savePlaylists();
        renderPlaylistDetail(pl);
    }

    function openAddToPlaylistPicker(trackId) {
        const track = TRACKS.find((t) => t.id === trackId) || getCurrentTrack();
        const dlg = document.getElementById('addToPlaylistDialog');
        const listEl = document.getElementById('addToPlPickerList');
        const songLabel = document.getElementById('addToPlSongLabel');
        if (!track || !dlg || !listEl) return;

        if (songLabel) songLabel.textContent = `Save "${track.title.split('|')[0].trim()}" to:`;
        listEl.innerHTML = '';

        PLAYLISTS.forEach((pl) => {
            const li = document.createElement('li');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'add-pl-picker-item';
            const cover = getPlaylistCover(pl);
            const art = cover ? `url('${cover}') center / cover no-repeat` : pl.gradient;
            btn.innerHTML = `
                <span class="add-pl-picker-art" style="background: ${art}">
                    ${cover ? '' : '<i data-lucide="list-music"></i>'}
                </span>
                <span class="add-pl-picker-meta">
                    <span class="add-pl-picker-name">${pl.name}</span>
                    <span class="add-pl-picker-sub">${pl.tracks.length} song${pl.tracks.length === 1 ? '' : 's'}</span>
                </span>
            `;
            btn.addEventListener('click', () => {
                if (!pl.tracks.some((t) => t.id === track.id)) {
                    pl.tracks.push({ ...track });
                    savePlaylists();
                    renderPlaylists();
                    renderHomeDashboard();
                }
                dlg.close();
                if (el.barAddPlaylistBtn) {
                    el.barAddPlaylistBtn.classList.remove('added');
                    void el.barAddPlaylistBtn.offsetWidth;
                    el.barAddPlaylistBtn.classList.add('added');
                }
                showToast(`Saved to "${pl.name}"`);
            });
            li.appendChild(btn);
            listEl.appendChild(li);
        });

        refreshIcons();
        dlg.showModal();
    }

    function addTrackToPlaylist(trackId) {
        openAddToPlaylistPicker(trackId);
    }

    function renderPlaylistDetail(pl) {
        if (el.mainScrollArea) el.mainScrollArea.scrollTop = 0;
        el.libPlaylistsGrid.classList.add('hidden');
        el.playlistDetailView.classList.remove('hidden');
        el.playlistDetailTitle.textContent = pl.name;
        const curator = pl.curator || 'Aravind K';
        const totalSec = pl.tracks.reduce((sum, t) => sum + (Number(t.durationSec) || 0), 0);
        const mins = Math.max(1, Math.round(totalSec / 60));
        el.playlistDetailMeta.textContent = `Curated by ${curator} • Public • ${pl.tracks.length} song${pl.tracks.length === 1 ? '' : 's'} • ${mins} min`;
        el.playlistDetailCount.textContent = `Drag ⋮⋮ or use ↑↓ to reorder`;

        const cover = getPlaylistCover(pl);
        if (cover) {
            el.playlistHeroCover.style.background = `url('${cover}') center / cover no-repeat`;
            el.playlistHeroCover.innerHTML = '';
            el.playlistHeroBanner.style.background = `linear-gradient(135deg, rgba(16,18,27,0.78), rgba(16,18,27,0.94)), url('${cover}') center / cover no-repeat`;
        } else {
            el.playlistHeroCover.style.background = pl.gradient;
            el.playlistHeroCover.innerHTML = '<i data-lucide="list-music"></i>';
            el.playlistHeroBanner.style.background = 'linear-gradient(135deg, rgba(45, 32, 72, 0.78) 0%, rgba(16, 18, 27, 0.92) 100%)';
        }

        if (pl.tracks.length > 0) {
            el.resumePlaylistCard.classList.remove('hidden');
            el.resumeTrackName.textContent = `${pl.tracks[0].title} • ${pl.tracks[0].artist}`;
        } else {
            el.resumePlaylistCard.classList.add('hidden');
        }

        el.playlistTrackList.innerHTML = '';

        if (pl.tracks.length === 0) {
            const empty = document.createElement('li');
            empty.className = 'pl-track-item';
            empty.style.gridTemplateColumns = '1fr';
            empty.style.textAlign = 'center';
            empty.textContent = 'No songs yet. Use "..." → Add to Playlist on any song.';
            el.playlistTrackList.appendChild(empty);
            return;
        }

        pl.tracks.forEach((track, idx) => {
            const li = document.createElement('li');
            li.className = 'pl-track-item';
            li.draggable = true;
            li.dataset.index = String(idx);

            const thumbStyle = track.artworkUrl
                ? `background: url('${track.artworkUrl}') center / cover no-repeat, ${track.gradient}`
                : `background: ${track.gradient}`;

            li.innerHTML = `
                <span class="pl-drag-handle" title="Drag to reorder" aria-label="Drag ${track.title}">
                    <i data-lucide="grip-vertical"></i>
                </span>
                <div class="pl-track-thumb" style="${thumbStyle}">
                    ${track.artworkUrl ? '' : '<i data-lucide="music"></i>'}
                </div>
                <div class="track-info">
                    <div class="track-name">${track.title}</div>
                    <div class="track-artist">${track.artist}</div>
                </div>
                <div class="pl-track-actions">
                    <button type="button" class="pl-action-btn pl-play-btn" title="Play" aria-label="Play ${track.title}">
                        <i data-lucide="play"></i>
                    </button>
                    <button type="button" class="pl-action-btn pl-up-btn" title="Move Up" aria-label="Move ${track.title} up" ${idx === 0 ? 'disabled' : ''}>
                        <i data-lucide="arrow-up"></i>
                    </button>
                    <button type="button" class="pl-action-btn pl-down-btn" title="Move Down" aria-label="Move ${track.title} down" ${idx === pl.tracks.length - 1 ? 'disabled' : ''}>
                        <i data-lucide="arrow-down"></i>
                    </button>
                    <button type="button" class="pl-action-btn pl-del-btn" title="Remove" aria-label="Remove ${track.title}">
                        <i data-lucide="x"></i>
                    </button>
                </div>
            `;

            li.querySelector('.pl-play-btn').addEventListener('click', () => {
                if (!TRACKS.some((t) => t.id === track.id)) TRACKS.unshift(track);
                selectTrack(track.id, true);
            });
            li.querySelector('.pl-up-btn').addEventListener('click', () => movePlaylistTrack(pl.id, idx, idx - 1));
            li.querySelector('.pl-down-btn').addEventListener('click', () => movePlaylistTrack(pl.id, idx, idx + 1));
            li.querySelector('.pl-del-btn').addEventListener('click', () => removePlaylistTrack(pl.id, idx));

            // Drag & Drop
            li.addEventListener('dragstart', (e) => {
                state.dragTrackIndex = idx;
                li.classList.add('dragging');
                if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
            });
            li.addEventListener('dragend', () => {
                li.classList.remove('dragging');
                state.dragTrackIndex = null;
            });
            li.addEventListener('dragover', (e) => {
                e.preventDefault();
            });
            li.addEventListener('drop', (e) => {
                e.preventDefault();
                if (state.dragTrackIndex !== null && state.dragTrackIndex !== idx) {
                    movePlaylistTrack(pl.id, state.dragTrackIndex, idx);
                }
            });

            el.playlistTrackList.appendChild(li);
        });
        refreshIcons();
    }

    function renderLibraryView() {
        if (!el.libraryViewPanel) return;
        const isLib = state.activeView === 'library';
        el.libraryViewPanel.classList.toggle('hidden', !isLib);
        if (el.categoryStrip) el.categoryStrip.classList.toggle('hidden', isLib);
        if (el.browseSectionHead) el.browseSectionHead.classList.toggle('hidden', isLib);
        if (el.trackList) el.trackList.classList.toggle('hidden', isLib);
        if (!isLib) return;

        document.querySelectorAll('.lib-view-tab').forEach((tab) => {
            tab.classList.toggle('active', tab.dataset.libTab === state.activeLibView);
        });

        const activePl = PLAYLISTS.find((p) => p.id === state.activePlaylistId);
        if (state.activeLibView === 'playlists' && activePl) {
            renderPlaylistDetail(activePl);
            return;
        }

        el.playlistDetailView.classList.add('hidden');
        el.libPlaylistsGrid.classList.toggle('hidden', state.activeLibView !== 'playlists');

        if (state.activeLibView === 'playlists') {
            el.libPlaylistsGrid.innerHTML = '';

            // Recently Played Card in Library
            const recentTracks = getRecentlyPlayed();
            const recentCard = document.createElement('div');
            recentCard.className = 'lib-playlist-card';
            recentCard.setAttribute('role', 'button');
            recentCard.tabIndex = 0;
            recentCard.innerHTML = `
                <div class="lib-card-art" style="background: linear-gradient(135deg, #0ea5e9 0%, #6366f1 55%, #ec4899 100%)">
                    <i data-lucide="history"></i>
                </div>
                <div class="lib-card-title">Recently Played</div>
                <div class="lib-card-sub">${recentTracks.length} song${recentTracks.length === 1 ? '' : 's'}</div>
            `;
            recentCard.addEventListener('click', openRecentlyPlayedView);
            el.libPlaylistsGrid.appendChild(recentCard);

            // Liked Songs Card in Library
            const likedCount = TRACKS.filter((t) => t.liked).length;
            const likedCard = document.createElement('div');
            likedCard.className = 'lib-playlist-card';
            likedCard.setAttribute('role', 'button');
            likedCard.tabIndex = 0;
            likedCard.innerHTML = `
                <div class="lib-card-art liked-cover-art">
                    <i data-lucide="heart"></i>
                </div>
                <div class="lib-card-title">Liked Songs</div>
                <div class="lib-card-sub">${likedCount} song${likedCount === 1 ? '' : 's'}</div>
            `;
            likedCard.addEventListener('click', () => {
                applyNavSnapshot({ view: 'library', libView: 'liked', category: state.activeCategory }, true);
            });
            el.libPlaylistsGrid.appendChild(likedCard);

            PLAYLISTS.forEach((pl) => {
                const card = document.createElement('div');
                card.className = 'lib-playlist-card';
                card.setAttribute('role', 'button');
                card.tabIndex = 0;
                const cover = getPlaylistCover(pl);
                const art = cover
                    ? `url('${cover}') center / cover no-repeat`
                    : pl.gradient;
                card.innerHTML = `
                    <button type="button" class="pl-card-more-btn" aria-label="Playlist options for ${pl.name}">
                        <i data-lucide="more-vertical"></i>
                    </button>
                    <div class="lib-card-art" style="background: ${art}">
                        ${cover ? '' : '<i data-lucide="list-music"></i>'}
                    </div>
                    <div class="lib-card-title">${pl.name}</div>
                    <div class="lib-card-sub">${pl.tracks.length} song${pl.tracks.length === 1 ? '' : 's'}</div>
                `;
                card.querySelector('.pl-card-more-btn').addEventListener('click', (e) => {
                    e.stopPropagation();
                    openPlaylistContextMenu(pl.id, e.currentTarget);
                });
                card.addEventListener('click', () => {
                    state.activePlaylistId = pl.id;
                    renderPlaylistDetail(pl);
                });
                el.libPlaylistsGrid.appendChild(card);
            });
            refreshIcons();
        }
    }

    function renderHomeDashboard() {
        if (!el.homeDashboard) return;
        const showHome = state.activeView === 'home' && !state.searchQuery.trim();
        el.homeDashboard.classList.toggle('hidden', !showHome);
        if (!showHome) return;

        const lead = TRACKS[0];
        if (lead) {
            el.homeTrendingTitle.textContent = lead.title;
            el.homeTrendingSub.textContent = `${lead.artist} • ${lead.langLabel}`;
            el.homeTrendingArt.style.background = lead.artworkUrl
                ? `url('${lead.artworkUrl}') center / cover no-repeat`
                : lead.gradient;
            el.homeTrendingArt.innerHTML = lead.artworkUrl ? '' : '<i data-lucide="music"></i>';
        }

        if (el.listenAgainGrid) {
            el.listenAgainGrid.innerHTML = '';
            TRACKS.slice(0, 6).forEach((t) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'listen-again-card';
                const art = t.artworkUrl
                    ? `url('${t.artworkUrl}') center / cover no-repeat`
                    : t.gradient;
                btn.innerHTML = `
                    <div class="la-thumb" style="background: ${art}">
                        ${t.artworkUrl ? '' : '<i data-lucide="play"></i>'}
                    </div>
                    <div class="la-meta">
                        <div class="la-title">${t.title}</div>
                        <div class="la-sub">${t.artist}</div>
                    </div>
                `;
                btn.addEventListener('click', () => selectTrack(t.id, true));
                el.listenAgainGrid.appendChild(btn);
            });
        }

        if (el.featuredPlaylistsRow) {
            el.featuredPlaylistsRow.innerHTML = '';

            // Recently Played Card
            const recentTracks = getRecentlyPlayed();
            const recentCard = document.createElement('div');
            recentCard.className = 'featured-pl-card';
            recentCard.setAttribute('role', 'button');
            recentCard.tabIndex = 0;
            recentCard.innerHTML = `
                <div class="fpl-art" style="background: linear-gradient(135deg, #0ea5e9 0%, #6366f1 55%, #ec4899 100%)">
                    <i data-lucide="history"></i>
                </div>
                <div class="fpl-title">Recently Played</div>
                <div class="fpl-sub">${recentTracks.length} track${recentTracks.length === 1 ? '' : 's'}</div>
            `;
            recentCard.addEventListener('click', () => {
                applyNavSnapshot({ view: 'library', libView: 'playlists', category: state.activeCategory }, true);
                openRecentlyPlayedView();
            });
            el.featuredPlaylistsRow.appendChild(recentCard);

            // Liked Songs Card with stylish heart cover
            const likedCount = TRACKS.filter((t) => t.liked).length;
            const likedCard = document.createElement('div');
            likedCard.className = 'featured-pl-card';
            likedCard.setAttribute('role', 'button');
            likedCard.tabIndex = 0;
            likedCard.innerHTML = `
                <div class="fpl-art liked-cover-art">
                    <i data-lucide="heart"></i>
                </div>
                <div class="fpl-title">Liked Songs</div>
                <div class="fpl-sub">${likedCount} song${likedCount === 1 ? '' : 's'}</div>
            `;
            likedCard.addEventListener('click', () => {
                applyNavSnapshot({ view: 'library', libView: 'liked', category: state.activeCategory }, true);
            });
            el.featuredPlaylistsRow.appendChild(likedCard);

            PLAYLISTS.forEach((pl) => {
                const card = document.createElement('div');
                card.className = 'featured-pl-card';
                card.setAttribute('role', 'button');
                card.tabIndex = 0;
                const cover = getPlaylistCover(pl);
                const art = cover
                    ? `url('${cover}') center / cover no-repeat`
                    : pl.gradient;
                card.innerHTML = `
                    <button type="button" class="pl-card-more-btn" aria-label="Playlist options for ${pl.name}">
                        <i data-lucide="more-vertical"></i>
                    </button>
                    <div class="fpl-art" style="background: ${art}">
                        ${cover ? '' : '<i data-lucide="list-music"></i>'}
                    </div>
                    <div class="fpl-title">${pl.name}</div>
                    <div class="fpl-sub">${pl.tracks.length} track${pl.tracks.length === 1 ? '' : 's'}</div>
                `;
                card.querySelector('.pl-card-more-btn').addEventListener('click', (e) => {
                    e.stopPropagation();
                    openPlaylistContextMenu(pl.id, e.currentTarget);
                });
                card.addEventListener('click', () => {
                    state.activePlaylistId = pl.id;
                    applyNavSnapshot({ view: 'library', libView: 'playlists', category: state.activeCategory }, true);
                });
                el.featuredPlaylistsRow.appendChild(card);
            });
        }
        refreshIcons();
    }

    function renderTracks() {
        renderHomeDashboard();
        const tracks = getFilteredTracks();
        el.trackCountLabel.textContent = `${tracks.length} track${tracks.length === 1 ? '' : 's'}`;

        if (state.activeView === 'library' && state.activeLibView === 'liked') {
            el.sectionHeading.textContent = 'Liked Songs';
        } else if (state.activeView === 'library' && state.activeLibView === 'albums') {
            el.sectionHeading.textContent = 'Albums & Soundtracks';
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
                <span class="track-dur">${formatTime(track.durationSec)}</span>
                <button type="button" class="track-like-btn${track.liked ? ' liked' : ''}" aria-label="Like ${track.title}">
                    <i data-lucide="heart"></i>
                </button>
                <button type="button" class="track-more-btn" aria-label="More options for ${track.title}">
                    <i data-lucide="more-horizontal"></i>
                </button>
            `;

            row.querySelector('.track-play-cell').addEventListener('click', () => selectTrack(track.id, true));
            row.querySelector('.track-info').addEventListener('click', () => selectTrack(track.id, true));
            row.querySelector('.track-like-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                toggleLike(track.id, e.currentTarget);
            });
            row.querySelector('.track-more-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                openContextMenu(track.id, e.currentTarget);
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

        el.playPauseBtn.setAttribute('aria-label', state.isPlaying ? 'Pause' : 'Play');
        el.playPauseBtn.innerHTML = `<i data-lucide="${state.isPlaying ? 'pause' : 'play'}"></i>`;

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
        updateSoundButtonUI();
        refreshIcons();
    }

    function updateLikedBadge() {
        const count = TRACKS.filter((t) => t.liked).length;
        el.likedCountBadge.textContent = String(count);
    }

    let toastTimerId = null;
    function showToast(message) {
        if (!el.musicToast) return;
        el.musicToast.textContent = message;
        el.musicToast.classList.remove('hidden');
        if (toastTimerId) window.clearTimeout(toastTimerId);
        toastTimerId = window.setTimeout(() => {
            el.musicToast.classList.add('hidden');
        }, 2200);
    }

    function getEffectiveVolume() {
        if (window.innerWidth <= 780) return 100;
        return state.volume;
    }

    function perceptualVolume(vol) {
        if (window.innerWidth <= 780) return 1;
        const norm = Math.min(1, Math.max(0, Number(vol) / 100));
        return Math.pow(norm, 1.8);
    }

    function updateSoundButtonUI() {
        if (!el.muteBtn) return;
        const muted = state.isMuted || state.volume === 0;
        const track = getCurrentTrack();
        const bpm = parseBpm(track ? track.bpm : 115);
        const beatSec = Math.max(0.32, Math.min(0.85, 60 / bpm));
        el.muteBtn.style.setProperty('--beat-dur', `${beatSec.toFixed(2)}s`);
        el.muteBtn.classList.toggle('sound-muted', muted);
        el.muteBtn.classList.toggle('sound-active', !muted && state.isPlaying);
        el.muteBtn.innerHTML = `
            <span class="sound-bars" aria-hidden="true">
                <span></span><span></span><span></span><span></span>
            </span>
        `;
    }

    function spawnHeartBurst(anchorEl) {
        if (!anchorEl) return;
        const rect = anchorEl.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const colors = ['#f43f5e', '#ec4899', '#fb7185', '#a855f7', '#f97316'];
        const glyphs = ['❤', '💖', '💗'];
        for (let i = 0; i < 16; i += 1) {
            const angle = (Math.PI * 2 * i) / 16 + (Math.random() * 0.25 - 0.125);
            const dist = 26 + Math.random() * 34;
            const tx = Math.round(Math.cos(angle) * dist);
            const ty = Math.round(Math.sin(angle) * dist - 14);
            const p = document.createElement('span');
            p.className = 'heart-burst-particle';
            p.textContent = glyphs[i % glyphs.length];
            p.style.left = `${cx}px`;
            p.style.top = `${cy}px`;
            p.style.setProperty('--tx', `${tx}px`);
            p.style.setProperty('--ty', `${ty}px`);
            p.style.setProperty('--hs', `${12 + (i % 3) * 4}px`);
            p.style.setProperty('--hc', colors[i % colors.length]);
            p.style.setProperty('--rot', `${Math.round(Math.random() * 40 - 20)}deg`);
            document.body.appendChild(p);
            window.setTimeout(() => p.remove(), 920);
        }
    }

    function toggleLike(trackId, anchorEl) {
        const track = TRACKS.find((t) => t.id === trackId);
        if (!track) return;
        track.liked = !track.liked;
        if (track.liked) {
            spawnHeartBurst(anchorEl);
            showToast('Song is added to Liked Songs');
        } else {
            showToast('Removed from Liked Songs');
        }
        renderTracks();
        renderNowPlaying();
        syncLibraryToCloud();
    }

    function openContextMenu(trackId, anchorEl) {
        state.contextTrackId = trackId;
        const rect = anchorEl.getBoundingClientRect();
        el.trackContextMenu.classList.remove('hidden');
        const menuW = 180;
        const left = Math.min(window.innerWidth - menuW - 12, Math.max(12, rect.right - menuW));
        const top = Math.min(window.innerHeight - 130, rect.bottom + 6);
        el.trackContextMenu.style.left = `${left}px`;
        el.trackContextMenu.style.top = `${top}px`;
    }

    function closeContextMenu() {
        el.trackContextMenu.classList.add('hidden');
        state.contextTrackId = null;
        if (el.playlistContextMenu) {
            el.playlistContextMenu.classList.add('hidden');
            state.contextPlaylistId = null;
        }
    }

    function openPlaylistContextMenu(playlistId, anchorEl) {
        if (!el.playlistContextMenu) return;
        closeContextMenu();
        state.contextPlaylistId = playlistId;
        const rect = anchorEl.getBoundingClientRect();
        el.playlistContextMenu.classList.remove('hidden');
        const menuW = 175;
        const left = Math.min(window.innerWidth - menuW - 12, Math.max(12, rect.right - menuW));
        const top = Math.min(window.innerHeight - 130, rect.bottom + 6);
        el.playlistContextMenu.style.left = `${left}px`;
        el.playlistContextMenu.style.top = `${top}px`;
    }

    function startTimer() {
        stopTimer();
        state.timerId = window.setInterval(() => {
            if (!state.isPlaying) return;
            const track = getCurrentTrack();
            if (state.ytReady && state.ytPlayer && track.youtubeId && typeof state.ytPlayer.getCurrentTime === 'function') {
                const ytTime = Math.floor(state.ytPlayer.getCurrentTime() || 0);
                state.currentTime = Math.min(ytTime, track.durationSec);
            } else if (track.audioUrl && !audioEl.paused) {
                state.currentTime = Math.min(Math.floor(audioEl.currentTime || 0), track.durationSec);
            } else {
                state.currentTime += 1;
            }

            if (state.currentTime >= track.durationSec) {
                playNext();
                return;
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

    async function fallbackToItunesAudio(track) {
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
                return true;
            }
        } catch {
            // Ignore
        }
        return false;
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
        state.currentTrack = track;
        recordRecentlyPlayed(track);
        audioEl.pause();
        audioEl.removeAttribute('src');

        if (track.youtubeId) {
            state.pendingYtTrackId = track.youtubeId;
            if (state.ytReady && state.ytPlayer && typeof state.ytPlayer.loadVideoById === 'function') {
                state.ytPlayer.loadVideoById(track.youtubeId);
                if (autoPlay && typeof state.ytPlayer.playVideo === 'function') state.ytPlayer.playVideo();
                if (!autoPlay && typeof state.ytPlayer.pauseVideo === 'function') state.ytPlayer.pauseVideo();
            } else if (!state.ytPlayer && window.YT && window.YT.Player) {
                initYouTubePlayer(track.youtubeId, autoPlay);
            }
        } else {
            state.pendingYtTrackId = null;
            if (state.ytReady && state.ytPlayer && typeof state.ytPlayer.stopVideo === 'function') {
                state.ytPlayer.stopVideo();
            }
            if (track.audioUrl) {
                audioEl.src = track.audioUrl;
                audioEl.muted = state.isMuted;
                audioEl.volume = state.isMuted ? 0 : perceptualVolume(state.volume);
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
        syncLibraryToCloud();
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
                audioEl.muted = state.isMuted;
                audioEl.volume = state.isMuted ? 0 : state.volume / 100;
            }
            if (state.isPlaying) audioEl.play().catch(() => {});
            else audioEl.pause();
        }
        if (state.isPlaying) startTimer();
        else stopTimer();
        renderTracks();
        renderNowPlaying();
        syncLibraryToCloud();
    }

    function playNext() {
        const list = getFilteredTracks();
        const pool = list.length ? list : TRACKS;
        const idx = pool.findIndex((t) => t.id === state.currentTrackId);
        const next = pool[(idx + 1) % pool.length];
        selectTrack(next.id, true);
    }

    function playPrev() {
        if (state.currentTime > 4) {
            state.currentTime = 0;
            const track = getCurrentTrack();
            if (state.ytReady && state.ytPlayer && track.youtubeId && typeof state.ytPlayer.seekTo === 'function') {
                state.ytPlayer.seekTo(0, true);
            } else if (track.audioUrl && Number.isFinite(audioEl.duration)) {
                audioEl.currentTime = 0;
            }
            renderNowPlaying();
            return;
        }
        const list = getFilteredTracks();
        const pool = list.length ? list : TRACKS;
        const idx = pool.findIndex((t) => t.id === state.currentTrackId);
        const prev = pool[(idx - 1 + pool.length) % pool.length];
        selectTrack(prev.id, true);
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
        if (!state.isPlaying && !TRACKS.some((t) => t.id === state.currentTrackId)) {
            state.currentTrackId = TRACKS[0].id;
            state.currentTrack = TRACKS[0];
            state.currentTime = 0;
        }
        renderTracks();
        renderNowPlaying();
        const cur = getCurrentTrack();
        if (cur && cur.youtubeId && !state.ytPlayer && window.YT && window.YT.Player) {
            initYouTubePlayer(cur.youtubeId, false);
        }
    }

    async function loadFeed(category) {
        let lang = category || 'all';
        const pref = (localStorage.getItem(PREFERRED_LANG_KEY) || '').trim();
        // When on Home/All, prioritize user's preferred language from Settings
        if (lang === 'all' && pref && pref !== 'all') {
            if (ITUNES_FALLBACK_TERMS[pref.toLowerCase()]) {
                lang = pref.toLowerCase();
            } else {
                await runRemoteSearch(`${pref} songs`);
                return;
            }
        }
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
            // Fall through to direct iTunes IN fetch
        }

        try {
            const term = ITUNES_FALLBACK_TERMS[lang] || ITUNES_FALLBACK_TERMS.all;
            const tracks = await fetchItunesFallback(term, lang);
            if (tracks.length > 0) {
                state.provider = 'itunes_direct';
                mergeTracksFromApi(tracks);
            }
        } catch {
            // Keep built-in fallback tracks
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

    function bindEvents() {
        // Sidebar hide/show toggle (top-left ClipOwn Music brand)
        const toggleSidebar = () => {
            const collapsed = el.shell.classList.toggle('sidebar-collapsed');
            if (el.topbarSidebarBtn) el.topbarSidebarBtn.classList.toggle('hidden', !collapsed);
        };
        if (el.sidebarToggleBrand) el.sidebarToggleBrand.addEventListener('click', toggleSidebar);
        if (el.topbarSidebarBtn) el.topbarSidebarBtn.addEventListener('click', toggleSidebar);

        // Home Dashboard actions
        if (el.homeTrendingPlayBtn) {
            el.homeTrendingPlayBtn.addEventListener('click', () => {
                if (TRACKS.length > 0) selectTrack(TRACKS[0].id, true);
            });
        }
        if (el.homeTrendingShuffleBtn) {
            el.homeTrendingShuffleBtn.addEventListener('click', () => {
                if (TRACKS.length > 0) {
                    const pick = TRACKS[Math.floor(Math.random() * TRACKS.length)];
                    selectTrack(pick.id, true);
                }
            });
        }
        if (el.featuredPlSeeAllBtn) {
            el.featuredPlSeeAllBtn.addEventListener('click', () => {
                state.activePlaylistId = null;
                applyNavSnapshot({ view: 'library', libView: 'playlists', category: state.activeCategory }, true);
            });
        }
        if (el.listenAgainSeeAllBtn) {
            el.listenAgainSeeAllBtn.addEventListener('click', () => {
                el.trackList.scrollIntoView({ behavior: 'smooth' });
            });
        }

        // Language Settings Dialog
        if (el.musicSettingsBtn && el.musicSettingsDialog) {
            el.musicSettingsBtn.addEventListener('click', () => {
                const saved = localStorage.getItem(PREFERRED_LANG_KEY) || 'all';
                if (ITUNES_FALLBACK_TERMS[saved] || saved === 'all') {
                    el.preferredLangSelect.value = saved;
                    el.customLangInput.value = '';
                } else {
                    el.preferredLangSelect.value = 'all';
                    el.customLangInput.value = saved;
                }
                el.musicSettingsDialog.showModal();
            });
            el.cancelSettingsBtn.addEventListener('click', () => el.musicSettingsDialog.close());
            el.musicSettingsForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const custom = el.customLangInput.value.trim();
                const chosen = custom || el.preferredLangSelect.value || 'all';
                try {
                    localStorage.setItem(PREFERRED_LANG_KEY, chosen);
                } catch {
                    // Ignore
                }
                syncPrefsToCloud();
                el.musicSettingsDialog.close();
                loadFeed('all');
            });
        }

        // Mobile bottom navigation (Home / Search / Library)
        document.querySelectorAll('.mobile-nav-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const view = btn.dataset.mobileView;
                if (view === 'home') {
                    state.searchQuery = '';
                    if (el.searchInput) el.searchInput.value = '';
                    if (el.mobileSearchInput) el.mobileSearchInput.value = '';
                }
                if (view === 'library') state.activePlaylistId = null;
                applyNavSnapshot({ view, libView: state.activeLibView, category: state.activeCategory }, true);
                if (view === 'search' && el.mobileSearchInput) {
                    el.mobileSearchInput.focus();
                }
            });
        });

        // Mobile search input sync
        if (el.mobileSearchInput) {
            el.mobileSearchInput.addEventListener('input', (e) => {
                state.searchQuery = e.target.value;
                if (el.searchInput) el.searchInput.value = state.searchQuery;
                renderSearchView();
                renderTracks();
                if (state.searchDebounceId) window.clearTimeout(state.searchDebounceId);
                state.searchDebounceId = window.setTimeout(() => {
                    if (state.searchQuery.trim().length >= 2) {
                        saveSearchHistory(state.searchQuery);
                    }
                    runRemoteSearch(state.searchQuery);
                }, 420);
            });
            el.mobileSearchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && state.searchQuery.trim()) {
                    saveSearchHistory(state.searchQuery);
                }
            });
        }

        // Sidebar top nav
        document.querySelectorAll('.sidebar-nav-item').forEach((btn) => {
            btn.addEventListener('click', () => {
                const view = btn.dataset.view;
                if (view === 'home') {
                    state.searchQuery = '';
                    if (el.searchInput) el.searchInput.value = '';
                    if (el.mobileSearchInput) el.mobileSearchInput.value = '';
                }
                applyNavSnapshot({ view, libView: state.activeLibView, category: state.activeCategory }, true);
                if (view === 'search') {
                    el.searchInput.focus();
                }
            });
        });

        // Sidebar library nav & Library button
        if (el.openLibraryViewBtn) {
            el.openLibraryViewBtn.addEventListener('click', () => {
                state.activePlaylistId = null;
                applyNavSnapshot({ view: 'library', libView: 'playlists', category: state.activeCategory }, true);
            });
        }
        if (el.mobileLibraryBtn) {
            el.mobileLibraryBtn.addEventListener('click', () => {
                state.activePlaylistId = null;
                applyNavSnapshot({ view: 'library', libView: 'playlists', category: state.activeCategory }, true);
            });
        }
        document.querySelectorAll('.lib-nav-item').forEach((btn) => {
            btn.addEventListener('click', () => {
                const libView = btn.dataset.libView;
                state.activePlaylistId = null;
                applyNavSnapshot({ view: 'library', libView, category: state.activeCategory }, true);
            });
        });
        document.querySelectorAll('.lib-view-tab').forEach((tab) => {
            tab.addEventListener('click', () => {
                state.activePlaylistId = null;
                applyNavSnapshot({ view: 'library', libView: tab.dataset.libTab, category: state.activeCategory }, true);
            });
        });
        if (el.backToLibBtn) {
            el.backToLibBtn.addEventListener('click', () => {
                state.activePlaylistId = null;
                renderLibraryView();
            });
        }
        if (el.playPlaylistAllBtn) {
            el.playPlaylistAllBtn.addEventListener('click', () => {
                const pl = PLAYLISTS.find((p) => p.id === state.activePlaylistId);
                if (pl && pl.tracks.length > 0) {
                    if (!TRACKS.some((t) => t.id === pl.tracks[0].id)) TRACKS.unshift(pl.tracks[0]);
                    selectTrack(pl.tracks[0].id, true);
                }
            });
        }
        if (el.libNewPlaylistBtn) {
            el.libNewPlaylistBtn.addEventListener('click', () => el.newPlaylistBtn.click());
        }
        if (el.shufflePlaylistBtn) {
            el.shufflePlaylistBtn.addEventListener('click', () => {
                const pl = PLAYLISTS.find((p) => p.id === state.activePlaylistId);
                if (pl && pl.tracks.length > 0) {
                    const pick = pl.tracks[Math.floor(Math.random() * pl.tracks.length)];
                    if (!TRACKS.some((t) => t.id === pick.id)) TRACKS.unshift(pick);
                    selectTrack(pick.id, true);
                }
            });
        }
        if (el.addSongsToPlBtn) {
            el.addSongsToPlBtn.addEventListener('click', () => {
                applyNavSnapshot({ view: 'home', libView: 'playlists', category: state.activeCategory }, true);
            });
        }
        if (el.resumePlaylistBtn) {
            el.resumePlaylistBtn.addEventListener('click', () => el.playPlaylistAllBtn.click());
        }
        if (el.editPlaylistBtn && el.editPlaylistDialog) {
            el.editPlaylistBtn.addEventListener('click', () => {
                const pl = PLAYLISTS.find((p) => p.id === state.activePlaylistId);
                if (!pl) return;
                el.editPlaylistNameInput.value = pl.name || '';
                el.editPlaylistCuratorInput.value = pl.curator || 'Aravind K';
                el.editPlaylistCoverUrlInput.value = pl.coverUrl && !pl.coverUrl.startsWith('data:') ? pl.coverUrl : '';
                el.editPlaylistCoverFileInput.value = '';
                el.editPlaylistDialog.showModal();
            });
            el.cancelEditPlaylistBtn.addEventListener('click', () => el.editPlaylistDialog.close());
            el.editPlaylistForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const pl = PLAYLISTS.find((p) => p.id === state.activePlaylistId);
                if (!pl) return;
                pl.name = el.editPlaylistNameInput.value.trim() || pl.name;
                pl.curator = el.editPlaylistCuratorInput.value.trim() || 'Aravind K';
                const urlVal = el.editPlaylistCoverUrlInput.value.trim();
                const file = el.editPlaylistCoverFileInput.files && el.editPlaylistCoverFileInput.files[0];
                const finishSave = () => {
                    savePlaylists();
                    el.editPlaylistDialog.close();
                    renderPlaylists();
                    renderPlaylistDetail(pl);
                };
                if (file) {
                    const reader = new FileReader();
                    reader.onload = () => {
                        pl.coverUrl = String(reader.result || '');
                        finishSave();
                    };
                    reader.readAsDataURL(file);
                } else {
                    if (urlVal) pl.coverUrl = urlVal;
                    finishSave();
                }
            });
        }

        // History arrows
        el.navBackBtn.addEventListener('click', () => {
            if (state.historyIndex > 0) {
                state.historyIndex -= 1;
                applyNavSnapshot(state.historyStack[state.historyIndex], false);
            }
        });
        el.navFwdBtn.addEventListener('click', () => {
            if (state.historyIndex < state.historyStack.length - 1) {
                state.historyIndex += 1;
                applyNavSnapshot(state.historyStack[state.historyIndex], false);
            }
        });

        // Category pills
        document.querySelectorAll('.cat-pill').forEach((btn) => {
            btn.addEventListener('click', () => {
                applyNavSnapshot(
                    { view: state.activeView, libView: 'playlists', category: btn.dataset.category },
                    true
                );
            });
        });

        // Search (focus or mobile button opens dedicated Search UI)
        el.searchInput.addEventListener('focus', () => {
            if (state.activeView !== 'search') {
                applyNavSnapshot({ view: 'search', libView: state.activeLibView, category: state.activeCategory }, true);
            }
        });
        if (el.mobileSearchBtn) {
            el.mobileSearchBtn.addEventListener('click', () => {
                applyNavSnapshot({ view: 'search', libView: state.activeLibView, category: state.activeCategory }, true);
                el.searchInput.focus();
            });
        }
        if (el.clearSearchHistoryBtn) {
            el.clearSearchHistoryBtn.addEventListener('click', () => {
                try {
                    localStorage.removeItem(SEARCH_HISTORY_KEY);
                } catch {
                    // Ignore
                }
                renderSearchView();
            });
        }
        el.searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && state.searchQuery.trim()) {
                saveSearchHistory(state.searchQuery);
            }
        });
        el.searchInput.addEventListener('input', (e) => {
            state.searchQuery = e.target.value;
            renderSearchView();
            renderTracks();
            if (state.searchDebounceId) window.clearTimeout(state.searchDebounceId);
            state.searchDebounceId = window.setTimeout(() => {
                if (state.searchQuery.trim().length >= 2) {
                    saveSearchHistory(state.searchQuery);
                }
                runRemoteSearch(state.searchQuery);
            }, 420);
        });

        // Player buttons
        el.playPauseBtn.addEventListener('click', togglePlayPause);
        el.nextBtn.addEventListener('click', playNext);
        el.prevBtn.addEventListener('click', playPrev);
        el.npLikeBtn.addEventListener('click', (e) => toggleLike(state.currentTrackId, e.currentTarget));
        el.barLikeBtn.addEventListener('click', (e) => toggleLike(state.currentTrackId, e.currentTarget));
        if (el.barAddPlaylistBtn) {
            el.barAddPlaylistBtn.addEventListener('click', () => {
                openAddToPlaylistPicker(state.currentTrackId);
            });
        }

        const closeAddToPlBtn = document.getElementById('closeAddToPlBtn');
        const addToPlDialog = document.getElementById('addToPlaylistDialog');
        const addToPlNewBtn = document.getElementById('addToPlNewBtn');
        if (closeAddToPlBtn && addToPlDialog) {
            closeAddToPlBtn.addEventListener('click', () => addToPlDialog.close());
        }
        if (addToPlNewBtn && addToPlDialog) {
            addToPlNewBtn.addEventListener('click', () => {
                addToPlDialog.close();
                if (el.newPlaylistBtn) el.newPlaylistBtn.click();
            });
        }

        const mobileMenuBtn = document.getElementById('mobileMenuBtn');
        if (mobileMenuBtn) {
            mobileMenuBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                el.shell.classList.toggle('mobile-sidebar-open');
            });
            document.addEventListener('click', (e) => {
                if (
                    el.shell.classList.contains('mobile-sidebar-open') &&
                    !e.target.closest('.music-sidebar') &&
                    !mobileMenuBtn.contains(e.target)
                ) {
                    el.shell.classList.remove('mobile-sidebar-open');
                }
            });
        }

        // Sliders
        el.volumeSlider.value = String(state.volume);
        syncSliderVars(el.seekSlider);
        syncSliderVars(el.volumeSlider);
        updateSoundButtonUI();

        el.seekSlider.addEventListener('input', (e) => {
            state.currentTime = Number(e.target.value);
            syncSliderVars(el.seekSlider);
            el.currentTimeLabel.textContent = formatTime(state.currentTime);
            const track = getCurrentTrack();
            if (state.ytReady && state.ytPlayer && track.youtubeId && typeof state.ytPlayer.seekTo === 'function') {
                state.ytPlayer.seekTo(state.currentTime, true);
            } else if (track.audioUrl && Number.isFinite(audioEl.duration)) {
                audioEl.currentTime = state.currentTime;
            }
        });

        el.volumeSlider.addEventListener('input', (e) => {
            state.volume = Number(e.target.value);
            state.isMuted = state.volume === 0;
            try { localStorage.setItem(VOLUME_STORAGE_KEY, String(state.volume)); } catch {}
            syncSliderVars(el.volumeSlider);
            audioEl.muted = state.isMuted;
            audioEl.volume = perceptualVolume(state.volume);
            updateSoundButtonUI();
            if (state.ytReady && state.ytPlayer && typeof state.ytPlayer.setVolume === 'function') {
                if (!state.isMuted && typeof state.ytPlayer.unMute === 'function') state.ytPlayer.unMute();
                state.ytPlayer.setVolume(state.volume);
            }
        });

        el.muteBtn.addEventListener('click', () => {
            state.isMuted = !state.isMuted;
            const targetVol = state.isMuted ? 0 : (state.volume || 35);
            el.volumeSlider.value = String(targetVol);
            syncSliderVars(el.volumeSlider);
            audioEl.muted = state.isMuted;
            audioEl.volume = perceptualVolume(targetVol);
            updateSoundButtonUI();
            if (state.ytReady && state.ytPlayer && typeof state.ytPlayer.setVolume === 'function') {
                if (state.isMuted && typeof state.ytPlayer.mute === 'function') state.ytPlayer.mute();
                else if (!state.isMuted && typeof state.ytPlayer.unMute === 'function') state.ytPlayer.unMute();
                state.ytPlayer.setVolume(targetVol);
            }
        });

        audioEl.addEventListener('ended', playNext);

        // Now Playing show/hide (hidden by default; opens when clicking progress bar track trigger)
        if (el.playerTrackTrigger) el.playerTrackTrigger.addEventListener('click', openNowPlaying);
        if (el.openNowPlayingBtn) el.openNowPlayingBtn.addEventListener('click', toggleNowPlaying);
        if (el.closeNowPlayingBtn) el.closeNowPlayingBtn.addEventListener('click', closeNowPlaying);

        // Context menu actions
        el.trackContextMenu.querySelectorAll('button[data-action]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const tid = state.contextTrackId;
                const action = btn.dataset.action;
                closeContextMenu();
                if (!tid) return;
                if (action === 'play') {
                    selectTrack(tid, true);
                } else if (action === 'nowplaying') {
                    selectTrack(tid, true);
                    openNowPlaying();
                } else if (action === 'like') {
                    toggleLike(tid);
                } else if (action === 'addplaylist') {
                    addTrackToPlaylist(tid);
                }
            });
        });

        if (el.playlistContextMenu) {
            el.playlistContextMenu.querySelectorAll('button[data-pl-action]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const pid = state.contextPlaylistId;
                    const action = btn.dataset.plAction;
                    closeContextMenu();
                    if (!pid) return;
                    const plIdx = PLAYLISTS.findIndex((p) => p.id === pid);
                    const pl = PLAYLISTS[plIdx];
                    if (!pl) return;
                    if (action === 'play') {
                        if (pl.tracks.length > 0) {
                            if (!TRACKS.some((t) => t.id === pl.tracks[0].id)) TRACKS.unshift(pl.tracks[0]);
                            selectTrack(pl.tracks[0].id, true);
                        } else {
                            showToast('Playlist has no songs yet');
                        }
                    } else if (action === 'addsongs') {
                        state.activePlaylistId = pid;
                        applyNavSnapshot({ view: 'home', libView: 'playlists', category: state.activeCategory }, true);
                        showToast('Click "..." → Add to Playlist on any song');
                    } else if (action === 'delete') {
                        PLAYLISTS.splice(plIdx, 1);
                        if (state.activePlaylistId === pid) state.activePlaylistId = null;
                        savePlaylists();
                        renderPlaylists();
                        renderHomeDashboard();
                        renderLibraryView();
                        showToast(`Deleted "${pl.name}"`);
                    }
                });
            });
        }

        document.addEventListener('click', (e) => {
            if (
                !el.trackContextMenu.contains(e.target) &&
                (!el.playlistContextMenu || !el.playlistContextMenu.contains(e.target))
            ) {
                closeContextMenu();
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closeContextMenu();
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
            PLAYLISTS.unshift({
                id: `pl-${Date.now()}`,
                name,
                category: state.activeCategory,
                gradient: 'linear-gradient(135deg, #6366f1, #ec4899)',
                tracks: [],
            });
            savePlaylists();
            el.playlistNameInput.value = '';
            el.newPlaylistDialog.close();
            renderPlaylists();
            renderLibraryView();
        });
    }

    function refreshIcons() {
        if (window.lucide && typeof window.lucide.createIcons === 'function') {
            window.lucide.createIcons();
        }
    }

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
                    state.ytPlayer.setVolume(getEffectiveVolume());
                    const targetVid = state.pendingYtTrackId || (getCurrentTrack() && getCurrentTrack().youtubeId);
                    if (targetVid && targetVid !== vid) {
                        if (state.isPlaying) state.ytPlayer.loadVideoById(targetVid);
                        else state.ytPlayer.cueVideoById(targetVid);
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
                            state.ytPlayer.setVolume(getEffectiveVolume());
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
                        playNext();
                    }
                },
                onError: async () => {
                    const track = getCurrentTrack();
                    if (!track || !track.youtubeId) return;
                    const vidErr = track.youtubeId;
                    track.youtubeId = '';

                    const streamUrl = `${API_BASE}/api/music/stream?video_id=${encodeURIComponent(vidErr)}`;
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

                    const ok = await fallbackToItunesAudio(track);
                    if (!ok) {
                        state.isPlaying = false;
                        stopTimer();
                        renderTracks();
                        renderNowPlaying();
                    }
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

                const targetAmp = state.isPlaying && !reducedMotion.matches
                    ? Math.min(4.0, Math.max(2.0, (bpm / 120) * 3.0))
                    : 0.5;
                waveAmp += (targetAmp - waveAmp) * 0.12;

                if (state.isPlaying && !reducedMotion.matches) {
                    wavePhase += (bpm / 60) * 0.055;
                }

                ctx.beginPath();
                ctx.moveTo(splitX, midY);
                ctx.lineTo(pad + usableW, midY);
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
                ctx.lineWidth = 3;
                ctx.lineCap = 'round';
                ctx.stroke();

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

                ctx.beginPath();
                ctx.arc(splitX, midY, 5, 0, Math.PI * 2);
                ctx.fillStyle = '#ffffff';
                ctx.shadowColor = 'rgba(236, 72, 153, 0.65)';
                ctx.shadowBlur = 8;
                ctx.fill();
                ctx.shadowBlur = 0;
            }
        }
        window.requestAnimationFrame(drawWavyProgress);
    }

    // Account & Cloud Sync Wiring
    function initCloudAccount() {
        const accountBtn = document.getElementById('accountBtn');
        const authDialog = document.getElementById('authDialog');
        const closeAuthBtn = document.getElementById('closeAuthDialogBtn');
        const signedOutView = document.getElementById('authSignedOutView');
        const signedInView = document.getElementById('authSignedInView');
        const googleBtn = document.getElementById('googleSignInBtn');
        const tabSignIn = document.getElementById('authTabSignIn');
        const tabSignUp = document.getElementById('authTabSignUp');
        const emailForm = document.getElementById('emailAuthForm');
        const nameInput = document.getElementById('authNameInput');
        const emailInput = document.getElementById('authEmailInput');
        const passInput = document.getElementById('authPasswordInput');
        const errorText = document.getElementById('authErrorText');
        const submitBtn = document.getElementById('emailAuthSubmitBtn');
        const signOutBtn = document.getElementById('signOutBtn');
        const profileName = document.getElementById('authProfileName');
        const profileEmail = document.getElementById('authProfileEmail');
        const profileAvatar = document.getElementById('authProfileAvatar');

        let isSignUpMode = false;
        const setAuthMode = (signUp) => {
            isSignUpMode = signUp;
            tabSignIn.classList.toggle('active', !signUp);
            tabSignUp.classList.toggle('active', signUp);
            tabSignIn.setAttribute('aria-selected', String(!signUp));
            tabSignUp.setAttribute('aria-selected', String(signUp));
            nameInput.classList.toggle('hidden', !signUp);
            submitBtn.textContent = signUp ? 'Create Account' : 'Sign In';
            errorText.classList.add('hidden');
        };

        if (accountBtn && authDialog) {
            accountBtn.addEventListener('click', () => authDialog.showModal());
            closeAuthBtn.addEventListener('click', () => authDialog.close());
            tabSignIn.addEventListener('click', () => setAuthMode(false));
            tabSignUp.addEventListener('click', () => setAuthMode(true));

            googleBtn.addEventListener('click', async () => {
                errorText.classList.add('hidden');
                try {
                    await window.ClipOwnCloud.signInWithGoogle();
                    authDialog.close();
                    showToast('Signed in with Google');
                } catch (err) {
                    errorText.textContent = err.message || 'Google sign-in failed.';
                    errorText.classList.remove('hidden');
                }
            });

            emailForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                errorText.classList.add('hidden');
                try {
                    if (isSignUpMode) {
                        await window.ClipOwnCloud.signUpWithEmail(
                            emailInput.value.trim(),
                            passInput.value,
                            nameInput.value.trim()
                        );
                    } else {
                        await window.ClipOwnCloud.signInWithEmail(
                            emailInput.value.trim(),
                            passInput.value
                        );
                    }
                    authDialog.close();
                    showToast('Signed in to ClipOwn Account');
                } catch (err) {
                    errorText.textContent = err.message || 'Authentication failed.';
                    errorText.classList.remove('hidden');
                }
            });

            signOutBtn.addEventListener('click', async () => {
                await window.ClipOwnCloud.signOutUser();
                authDialog.close();
                showToast('Signed out');
            });
        }

        if (window.ClipOwnCloud) {
            window.ClipOwnCloud.init(async (user) => {
                if (user) {
                    signedOutView.classList.add('hidden');
                    signedInView.classList.remove('hidden');
                    const display = user.displayName || user.email || 'User';
                    profileName.textContent = display;
                    profileEmail.textContent = user.email || '';
                    profileAvatar.textContent = display.charAt(0).toUpperCase();
                    if (accountBtn) accountBtn.title = `Signed in as ${display}`;

                    const cloudData = await window.ClipOwnCloud.loadUserData(user.uid);
                    if (cloudData) {
                        const { profile, library } = cloudData;
                        let needsInitialUpload = false;
                        if (profile.preferredLang) {
                            localStorage.setItem(PREFERRED_LANG_KEY, profile.preferredLang);
                        } else {
                            needsInitialUpload = true;
                        }
                        if (Array.isArray(library.playlists) && library.playlists.length > 0) {
                            PLAYLISTS = library.playlists;
                            localStorage.setItem(PLAYLISTS_STORAGE_KEY, JSON.stringify(PLAYLISTS));
                            renderPlaylists();
                            renderHomeDashboard();
                        } else {
                            needsInitialUpload = true;
                        }
                        if (Array.isArray(library.recentlyPlayed) && library.recentlyPlayed.length > 0) {
                            localStorage.setItem(RECENTLY_PLAYED_KEY, JSON.stringify(library.recentlyPlayed));
                            renderHomeDashboard();
                        } else if (getRecentlyPlayed().length > 0) {
                            needsInitialUpload = true;
                        }
                        if (Array.isArray(library.likedTracks) && library.likedTracks.length > 0) {
                            const cloudLikedIds = new Set(library.likedTracks.map((t) => t.id));
                            TRACKS.forEach((t) => {
                                if (cloudLikedIds.has(t.id)) t.liked = true;
                            });
                            renderTracks();
                            renderHomeDashboard();
                            updateLikedBadge();
                        }
                        // First-time sign-in / Create Account: upload local playlists, history & prefs to Firestore
                        if (needsInitialUpload) {
                            syncPrefsToCloud();
                            syncLibraryToCloud();
                        }
                    }
                } else {
                    signedOutView.classList.remove('hidden');
                    signedInView.classList.add('hidden');
                    if (accountBtn) accountBtn.title = 'Account & Cloud Sync';
                }
            });
        }
    }

    // Init
    bindEvents();
    initCloudAccount();
    updateHistoryButtons();
    renderPlaylists();
    renderTracks();
    renderNowPlaying();
    loadFeed('all');
    window.requestAnimationFrame(drawWavyProgress);
})();
