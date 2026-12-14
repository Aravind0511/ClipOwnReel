/**
 * ClipOwn - Modern Instagram Downloader Client Application
 * Phase 2: Live Extractor Integration, Streaming Downloads & Settings Modal
 */

document.addEventListener('DOMContentLoaded', () => {
    // --------------------------------------------------------------------------
    // Initialize Icons & DOM Elements
    // --------------------------------------------------------------------------
    if (window.lucide) {
        window.lucide.createIcons();
    }

    const videoUrlInput = document.getElementById('videoUrlInput');
    const pasteBtn = document.getElementById('pasteBtn');
    const clearBtn = document.getElementById('clearBtn');
    const fetchBtn = document.getElementById('fetchBtn');
    const sampleLinkBtn = document.getElementById('sampleLinkBtn');

    const loadingState = document.getElementById('loadingState');
    const resultState = document.getElementById('resultState');
    const authNoticeBanner = document.getElementById('authNoticeBanner');
    const openSettingsLink = document.getElementById('openSettingsLink');
    const closeResultBtn = document.getElementById('closeResultBtn');
    const downloadAnotherBtn = document.getElementById('downloadAnotherBtn');
    const copyDirectLinkBtn = document.getElementById('copyDirectLinkBtn');

    // Result Card Elements
    const previewThumbnail = document.getElementById('previewThumbnail');
    const previewDuration = document.getElementById('previewDuration');
    const creatorAvatar = document.getElementById('creatorAvatar');
    const creatorName = document.getElementById('creatorName');
    const videoCaption = document.getElementById('videoCaption');
    const specFormat = document.getElementById('specFormat');
    const specResolution = document.getElementById('specResolution');
    const specSize = document.getElementById('specSize');

    const btnDownloadHD = document.getElementById('btnDownloadHD');
    const btnDownloadSD = document.getElementById('btnDownloadSD');
    const btnDownloadAudio = document.getElementById('btnDownloadAudio');
    const btnDownloadImage = document.getElementById('btnDownloadImage');
    const downloadActionsGrid = document.getElementById('downloadActionsGrid');
    const sourceTagText = document.getElementById('sourceTagText');

    // Carousel Elements
    const carouselSection = document.getElementById('carouselSection');
    const carouselItemCountBadge = document.getElementById('carouselItemCountBadge');
    const btnCarouselSelectAll = document.getElementById('btnCarouselSelectAll');
    const btnCarouselDeselectAll = document.getElementById('btnCarouselDeselectAll');
    const btnCarouselDownloadSelected = document.getElementById('btnCarouselDownloadSelected');
    const carouselSelectedCount = document.getElementById('carouselSelectedCount');
    const btnCarouselDownloadAll = document.getElementById('btnCarouselDownloadAll');
    const carouselItemsGrid = document.getElementById('carouselItemsGrid');

    // Carousel Audio Elements
    const carouselAudioSection = document.getElementById('carouselAudioSection');
    const carouselAudioTitle = document.getElementById('carouselAudioTitle');
    const carouselAudioSubtitle = document.getElementById('carouselAudioSubtitle');
    const btnCarouselAudioPreview = document.getElementById('btnCarouselAudioPreview');
    const btnCarouselAudioDownload = document.getElementById('btnCarouselAudioDownload');
    const carouselAudioPlayer = document.getElementById('carouselAudioPlayer');
    const carouselAudioPreviewIcon = document.getElementById('carouselAudioPreviewIcon');
    const carouselAudioPreviewText = document.getElementById('carouselAudioPreviewText');

    // Full-Size Image Viewer (Lightbox) Elements
    const imageViewerModal = document.getElementById('imageViewerModal');
    const imageViewerBackdrop = document.getElementById('imageViewerBackdrop');
    const imageViewerCounter = document.getElementById('imageViewerCounter');
    const btnImageViewerDownload = document.getElementById('btnImageViewerDownload');
    const closeImageViewerBtn = document.getElementById('closeImageViewerBtn');
    const imageViewerStage = document.getElementById('imageViewerStage');
    const btnImageViewerPrev = document.getElementById('btnImageViewerPrev');
    const btnImageViewerNext = document.getElementById('btnImageViewerNext');
    const imageViewerImgWrap = document.getElementById('imageViewerImgWrap');
    const imageViewerImg = document.getElementById('imageViewerImg');
    const imageViewerLoader = document.getElementById('imageViewerLoader');

    // Download Progress & Status Elements
    const downloadProgressContainer = document.getElementById('downloadProgressContainer');
    const progressCard = downloadProgressContainer ? downloadProgressContainer.querySelector('.progress-card') : null;
    const progressIconBadge = document.getElementById('progressIconBadge');
    const progressHeaderIcon = document.getElementById('progressHeaderIcon');
    const progressLabel = document.getElementById('progressLabel');
    const progressFilename = document.getElementById('progressFilename');
    const progressPercent = document.getElementById('progressPercent');
    const btnProgressCancel = document.getElementById('btnProgressCancel');
    const progressBarFill = document.getElementById('progressBarFill');
    const progressStatusDot = document.getElementById('progressStatusDot');
    const progressStatusMessage = document.getElementById('progressStatusMessage');
    const progressBytes = document.getElementById('progressBytes');
    const progressSpeed = document.getElementById('progressSpeed');
    const progressStatsInfo = document.getElementById('progressStatsInfo');
    const progressErrorView = document.getElementById('progressErrorView');
    const progressErrorMessage = document.getElementById('progressErrorMessage');
    const btnProgressRetry = document.getElementById('btnProgressRetry');
    const btnProgressDismiss = document.getElementById('btnProgressDismiss');

    // Settings Modal Elements
    const settingsBtn = document.getElementById('settingsBtn');
    const settingsModal = document.getElementById('settingsModal');
    const closeSettingsBtn = document.getElementById('closeSettingsBtn');
    const cancelSettingsBtn = document.getElementById('cancelSettingsBtn');
    const saveCookieBtn = document.getElementById('saveCookieBtn');
    const clearCookieBtn = document.getElementById('clearCookieBtn');
    const cookieInput = document.getElementById('cookieInput');

    // Privacy & Terms Modal Elements
    const privacyTermsModal = document.getElementById('privacyTermsModal');
    const closePolicyBtn = document.getElementById('closePolicyBtn');
    const agreePolicyBtn = document.getElementById('agreePolicyBtn');
    const tabPrivacyBtn = document.getElementById('tabPrivacyBtn');
    const tabTermsBtn = document.getElementById('tabTermsBtn');
    const privacyTabContent = document.getElementById('privacyTabContent');
    const termsTabContent = document.getElementById('termsTabContent');
    const openPrivacyBtn = document.getElementById('openPrivacyBtn');
    const openTermsBtn = document.getElementById('openTermsBtn');
    const legalPrivacyBtn = document.getElementById('legalPrivacyBtn');
    const legalTermsBtn = document.getElementById('legalTermsBtn');

    // Video Player & Trimmer Elements
    const previewVideo = document.getElementById('previewVideo');
    const playOverlayBtn = document.getElementById('playOverlayBtn');
    const trimToolSection = document.getElementById('trimToolSection');
    const toggleTrimBtn = document.getElementById('toggleTrimBtn');
    const trimControlsArea = document.getElementById('trimControlsArea');
    const trimToggleLabel = document.getElementById('trimToggleLabel');
    const trimChevronIcon = document.getElementById('trimChevronIcon');
    const trimStartVal = document.getElementById('trimStartVal');
    const trimEndVal = document.getElementById('trimEndVal');
    const trimDurationVal = document.getElementById('trimDurationVal');
    const trimStartRange = document.getElementById('trimStartRange');
    const trimEndRange = document.getElementById('trimEndRange');
    const timelineHighlight = document.getElementById('timelineHighlight');
    const previewSegmentBtn = document.getElementById('previewSegmentBtn');
    const previewSegmentIcon = document.getElementById('previewSegmentIcon');
    const previewSegmentText = document.getElementById('previewSegmentText');
    const btnDownloadTrimmedVideo = document.getElementById('btnDownloadTrimmedVideo');
    const btnDownloadTrimmedAudio = document.getElementById('btnDownloadTrimmedAudio');
    const trimVideoSubtext = document.getElementById('trimVideoSubtext');
    const trimAudioSubtext = document.getElementById('trimAudioSubtext');
    const trimVideoLoader = document.getElementById('trimVideoLoader');
    const trimAudioLoader = document.getElementById('trimAudioLoader');
    const presetChips = document.querySelectorAll('.preset-chip');

    // Current fetched media object
    let currentMedia = null;

    function getSavedCookie() {
        return (localStorage.getItem('clipown_ig_cookie') || '').trim();
    }

    function normalizeCookieInput(rawValue) {
        let val = String(rawValue || '').trim();
        if (!val) return '';
        val = val.replace(/^cookie:\s*/i, '').trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1).trim();
        }
        if (!val.includes('=') && !val.includes(';') && val.length > 15) {
            val = `sessionid=${val}`;
        }
        return val;
    }

    function isLikelyValidCookie(cookieVal) {
        if (!cookieVal) return false;
        return cookieVal.includes('sessionid=') || (!cookieVal.includes('=') && cookieVal.length > 15);
    }

    function getCookieHeaders(extraHeaders = {}) {
        const headers = { ...extraHeaders };
        const clientCookie = getSavedCookie();
        if (clientCookie) {
            headers['X-IG-Cookie'] = clientCookie;
        }
        return headers;
    }

    function clearStoredCookieUI() {
        localStorage.removeItem('clipown_ig_cookie');
        if (cookieInput) {
            cookieInput.value = '';
            delete cookieInput.dataset.masked;
        }
    }

    function setMaskedCookieUI() {
        if (cookieInput) {
            cookieInput.value = '••••••••••••••••••••';
            cookieInput.dataset.masked = 'true';
        }
    }

    function buildBrandedFilename(media, suffix, ext) {
        const raw = (media && (media.title || media.caption || media.creator_username || media.shortcode)) || 'reel';
        const cleaned = String(raw)
            .replace(/[\r\n]+/g, ' ')
            .replace(/[\\/:*?"<>|]+/g, '')
            .replace(/\s+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 48)
            .replace(/_+$/g, '');
        const base = cleaned || (media && media.shortcode) || 'reel';
        return suffix ? `${base}_${suffix}_ClipOwn.${ext}` : `${base}_ClipOwn.${ext}`;
    }

    function buildMediaQuery(basePath, { url, filename, mediaType, shortcode, audioUrl, audioStart, audioStartOffset, duration, start, end } = {}) {
        const params = new URLSearchParams();
        if (url != null) params.set('url', url);
        if (start != null) params.set('start', start);
        if (end != null) params.set('end', end);
        if (filename != null) params.set('filename', filename);
        if (mediaType != null) params.set('media_type', mediaType);
        params.set('shortcode', shortcode || '');
        if (audioUrl) params.set('audio_url', audioUrl);
        if (audioStart != null) params.set('audio_start', audioStart);
        if (audioStartOffset != null) params.set('audio_start_offset', audioStartOffset);
        if (duration != null) params.set('duration', duration);
        return `${basePath}?${params.toString()}`;
    }

    // Load saved cookie preference & auto-sync to backend
    const savedCookie = getSavedCookie();
    if (savedCookie) {
        const normalizedSavedCookie = normalizeCookieInput(savedCookie);
        if (!isLikelyValidCookie(normalizedSavedCookie)) {
            clearStoredCookieUI();
        } else {
            if (normalizedSavedCookie !== savedCookie) {
                localStorage.setItem('clipown_ig_cookie', normalizedSavedCookie);
            }
            setMaskedCookieUI();
            fetch(getEndpointUrl('/api/settings/cookie'), {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
                body: JSON.stringify({ cookie: normalizedSavedCookie })
            }).then(res => (res.ok ? res.json() : null)).then(data => {
                if (data && !data.success) {
                    clearStoredCookieUI();
                }
            }).catch(() => {});
        }
    }

    if (cookieInput) {
        cookieInput.addEventListener('focus', () => {
            if (cookieInput.dataset.masked === 'true') {
                cookieInput.value = '';
                delete cookieInput.dataset.masked;
            }
        });
    }

    // --------------------------------------------------------------------------
    // Toast Notification System
    // --------------------------------------------------------------------------
    function showToast(message, type = 'info', duration = 3500) {
        const container = document.getElementById('toastContainer');
        if (!container) return;

        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;

        let iconName = 'info';
        if (type === 'success') iconName = 'check-circle';
        if (type === 'error') iconName = 'alert-circle';
        if (type === 'warning') iconName = 'alert-triangle';

        const iconEl = document.createElement('i');
        iconEl.setAttribute('data-lucide', iconName);
        const textSpan = document.createElement('span');
        textSpan.textContent = message;

        toast.appendChild(iconEl);
        toast.appendChild(textSpan);

        container.appendChild(toast);
        if (window.lucide) window.lucide.createIcons({ root: toast });

        setTimeout(() => {
            toast.classList.add('toast-hide');
            setTimeout(() => {
                toast.remove();
            }, 300);
        }, duration);
    }

    // --------------------------------------------------------------------------
    // Clipboard & Input Management
    // --------------------------------------------------------------------------
    function toggleClearButton() {
        if (videoUrlInput.value.trim().length > 0) {
            clearBtn.classList.remove('hidden');
        } else {
            clearBtn.classList.add('hidden');
        }
    }

    videoUrlInput.addEventListener('input', toggleClearButton);

    clearBtn.addEventListener('click', () => {
        videoUrlInput.value = '';
        toggleClearButton();
        videoUrlInput.focus();
    });

    pasteBtn.addEventListener('click', async () => {
        try {
            if (!navigator.clipboard || !navigator.clipboard.readText) {
                showToast('Clipboard API not supported in this browser. Please use Ctrl+V', 'error');
                videoUrlInput.focus();
                return;
            }

            const text = await navigator.clipboard.readText();
            if (text && text.trim()) {
                videoUrlInput.value = text.trim();
                toggleClearButton();
                showToast('Link pasted from clipboard!', 'success');
                if (isInstagramUrl(videoUrlInput.value)) {
                    triggerMediaFetch(videoUrlInput.value);
                }
            } else {
                showToast('Clipboard is empty', 'info');
            }
        } catch (err) {
            console.warn('Clipboard read error:', err);
            showToast('Unable to read clipboard. Please paste manually (Ctrl+V).', 'info');
            videoUrlInput.focus();
        }
    });

    // --------------------------------------------------------------------------
    // Sample Link Demo Feature
    // --------------------------------------------------------------------------
    sampleLinkBtn.addEventListener('click', () => {
        const sampleUrl = 'https://www.instagram.com/reel/Dcp3JkzJTA6/';
        videoUrlInput.value = sampleUrl;
        toggleClearButton();
        showToast('Sample Reel link loaded!', 'info');
        triggerMediaFetch(sampleUrl);
    });

    // --------------------------------------------------------------------------
    // Instagram URL Validation
    // --------------------------------------------------------------------------
    function isInstagramUrl(url) {
        if (!url) return false;
        const candidate = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
        try {
            const host = new URL(candidate).hostname.toLowerCase();
            return host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am' || host.endsWith('.instagr.am');
        } catch (_) {
            const igRegex = /(?:https?:\/\/)?(?:www\.)?(?:instagram\.com)\/(?:share\/)?(?:p|reels?|tv|stories)\/([A-Za-z0-9_-]+)/i;
            return igRegex.test(url);
        }
    }

    // --------------------------------------------------------------------------
    // Fetch & Preview Logic
    // --------------------------------------------------------------------------
    fetchBtn.addEventListener('click', () => {
        const url = videoUrlInput.value.trim();
        if (!url) {
            showToast('Please paste an Instagram link first', 'error');
            videoUrlInput.focus();
            return;
        }

        if (!isInstagramUrl(url)) {
            showToast('Please enter a valid Instagram Reel, Video, or Post URL', 'error');
            return;
        }

        triggerMediaFetch(url);
    });

    videoUrlInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            fetchBtn.click();
        }
    });

    async function triggerMediaFetch(url) {
        // UI State: Loading
        setLoadingState(true);
        resultState.classList.add('hidden');
        loadingState.classList.remove('hidden');

        // Smooth scroll to loading section
        loadingState.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

        try {
            const apiUrl = getEndpointUrl(`/api/fetch-info?url=${encodeURIComponent(url)}`);

            let mediaData = null;
            try {
                const response = await fetch(apiUrl, {
                    headers: getCookieHeaders()
                });
                mediaData = await response.json();
                if (response.status === 401 || (mediaData && mediaData.session_expired)) {
                    clearStoredCookieUI();
                    const expiredMsg = (mediaData && mediaData.message) || 'Instagram session expired or invalid. Please update your session.';
                    showToast(expiredMsg, 'error', 6000);
                    openModal();
                    return;
                }
            } catch (netErr) {
                console.warn('Backend fetch failed, checking demo fallback:', netErr);
            }

            if (!mediaData || !mediaData.success) {
                // If running on GitHub Pages (static host), fallback to interactive demo reel
                if (window.location.hostname.includes('github.io')) {
                    mediaData = {
                        success: true,
                        is_mock: true,
                        shortcode: 'Dcp3JkzJTA6',
                        title: 'ClipOwn Demo Reel • Instagram Video Downloader & Trimmer',
                        author: 'aravind_k0504',
                        author_avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
                        thumbnail: 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=800&auto=format&fit=crop&q=80',
                        duration: '0:30',
                        duration_seconds: 30.0,
                        format: 'MP4 (H.264)',
                        resolution: '1080 x 1920',
                        size: '~ 18.5 MB',
                        download_url_hd: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
                        download_url_sd: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
                        download_url_audio: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
                        direct_link: url,
                        source: 'demo_preview'
                    };
                    showToast('GitHub Pages Demo Mode: Live preview active! Run the backend locally or deploy it to Google Cloud Run for full Instagram downloads.', 'info', 6000);
                } else {
                    throw new Error((mediaData && mediaData.message) || 'Failed to extract video.');
                }
            }

            renderMediaResult(mediaData);
            if (!mediaData.is_mock) {
                showToast('Instagram media retrieved successfully!', 'success');
            }
        } catch (err) {
            console.error('Error fetching media:', err);
            showToast(err.message || 'Failed to retrieve media. Please check link.', 'error');
        } finally {
            setLoadingState(false);
            loadingState.classList.add('hidden');
        }
    }

    function setLoadingState(isLoading) {
        const btnText = fetchBtn.querySelector('.btn-text');
        const btnIcon = fetchBtn.querySelector('.btn-icon-right');
        const btnLoader = fetchBtn.querySelector('.btn-loader');

        if (isLoading) {
            fetchBtn.disabled = true;
            btnText.classList.add('hidden');
            btnIcon.classList.add('hidden');
            btnLoader.classList.remove('hidden');
        } else {
            fetchBtn.disabled = false;
            btnText.classList.remove('hidden');
            btnIcon.classList.remove('hidden');
            btnLoader.classList.add('hidden');
        }
    }

    function renderMediaResult(data) {
        currentMedia = data;

        const authorName = (data.author || 'User').replace(/^@/, '');
        const rawAvatar = data.author_avatar;
        const initial = authorName.charAt(0).toUpperCase() || 'U';
        const fallbackAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(initial)}&background=e1306c&color=fff&size=128&bold=true`;

        if (creatorAvatar) {
            creatorAvatar.setAttribute('referrerpolicy', 'no-referrer');
            creatorAvatar.onerror = function() {
                this.onerror = null;
                this.src = fallbackAvatar;
            };
            if (rawAvatar && rawAvatar.startsWith('http')) {
                creatorAvatar.src = getEndpointUrl(`/api/proxy-image?url=${encodeURIComponent(rawAvatar)}`);
            } else {
                creatorAvatar.src = fallbackAvatar;
            }
        }

        creatorName.textContent = `@${data.author || 'instagram_user'}`;
        videoCaption.textContent = data.title || 'Instagram Media';

        // Toggle authentication notice banner
        if (data.auth_required && authNoticeBanner) {
            authNoticeBanner.classList.remove('hidden');
        } else if (authNoticeBanner) {
            authNoticeBanner.classList.add('hidden');
        }

        const isCarousel = (data.media_type === 'carousel');
        const isImage = (data.media_type === 'image');

        if (isCarousel) {
            renderCarouselView(data);
        } else if (isImage) {
            renderImageView(data);
        } else {
            renderVideoView(data);
        }

        resultState.classList.remove('hidden');
        if (window.lucide) window.lucide.createIcons({ root: resultState });

        resultState.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function renderCarouselView(data) {
        const items = data.carousel_items || data.items || [];
        const total = items.length;

        if (sourceTagText) {
            sourceTagText.textContent = `Instagram Carousel (${total} items)`;
        }

        specFormat.textContent = 'Mixed / ZIP';
        specResolution.textContent = `${total} Items`;
        specSize.textContent = data.size || `~ ${(total * 2.2).toFixed(1)} MB`;

        // Main preview thumbnail displays the first carousel item
        const firstItem = items[0] || {};
        const firstThumb = firstItem.thumbnail || firstItem.image_url || data.thumbnail;
        if (previewThumbnail) {
            previewThumbnail.setAttribute('referrerpolicy', 'no-referrer');
            previewThumbnail.style.cursor = '';
            previewThumbnail.title = '';
            if (firstThumb) {
                previewThumbnail.src = firstThumb;
                previewThumbnail.classList.remove('hidden');
            }
        }
        if (previewVideo) {
            previewVideo.pause();
            previewVideo.classList.add('hidden');
        }
        if (playOverlayBtn) playOverlayBtn.classList.add('hidden');
        if (previewDuration) previewDuration.classList.add('hidden');

        // Hide standard download actions grid & trimmer for carousels
        if (downloadActionsGrid) downloadActionsGrid.classList.add('hidden');
        if (trimToolSection) trimToolSection.classList.add('hidden');

        // Show Carousel gallery & toolbar
        if (carouselSection) carouselSection.classList.remove('hidden');
        if (carouselItemCountBadge) {
            carouselItemCountBadge.textContent = `Carousel • ${total} items`;
        }

        // Handle Carousel Audio Section
        if (carouselAudioSection) {
            if (data.has_audio && (data.download_url_audio || data.separate_audio_url)) {
                carouselAudioSection.classList.remove('hidden');
                if (carouselAudioTitle) {
                    carouselAudioTitle.textContent = data.audio_title || 'Carousel Audio Track';
                }
                if (carouselAudioSubtitle) {
                    carouselAudioSubtitle.textContent = data.audio_artist ? `Original audio by ${data.audio_artist}` : 'Original background audio / music track';
                }
                if (carouselAudioPlayer) {
                    carouselAudioPlayer.pause();
                    carouselAudioPlayer.currentTime = 0;
                    carouselAudioPlayer.src = '';
                }
                setCarouselAudioPlayingUI(false);
            } else {
                carouselAudioSection.classList.add('hidden');
                if (carouselAudioPlayer) {
                    carouselAudioPlayer.pause();
                    carouselAudioPlayer.src = '';
                }
            }
        }

        renderCarouselGrid(items);
    }

    function renderImageView(data) {
        if (sourceTagText) {
            sourceTagText.textContent = 'Instagram Post';
        }

        specFormat.textContent = data.format || 'JPG';
        specResolution.textContent = data.resolution || 'High-Res';
        specSize.textContent = data.size || '~ 2.5 MB';

        const imgSrc = data.download_url_hd || data.url || data.image_url || data.thumbnail;
        if (previewThumbnail) {
            previewThumbnail.setAttribute('referrerpolicy', 'no-referrer');
            if (imgSrc) {
                previewThumbnail.src = imgSrc;
                previewThumbnail.classList.remove('hidden');
                previewThumbnail.style.cursor = 'zoom-in';
                previewThumbnail.title = 'Click to view full size';
            }
        }
        if (previewVideo) {
            previewVideo.pause();
            previewVideo.classList.add('hidden');
        }
        if (playOverlayBtn) playOverlayBtn.classList.add('hidden');
        if (previewDuration) previewDuration.classList.add('hidden');

        // Show download actions grid with only Image button
        if (downloadActionsGrid) downloadActionsGrid.classList.remove('hidden');
        if (btnDownloadHD) btnDownloadHD.classList.add('hidden');
        if (btnDownloadSD) btnDownloadSD.classList.add('hidden');
        if (btnDownloadAudio) btnDownloadAudio.classList.add('hidden');
        if (btnDownloadImage) btnDownloadImage.classList.remove('hidden');

        // Hide trimmer & carousel section
        if (trimToolSection) trimToolSection.classList.add('hidden');
        if (carouselSection) carouselSection.classList.add('hidden');
        if (carouselAudioSection) carouselAudioSection.classList.add('hidden');
    }

    function renderVideoView(data) {
        const isPost = (data.direct_link && data.direct_link.includes('/p/'));
        if (sourceTagText) {
            sourceTagText.textContent = isPost ? 'Instagram Video Post' : 'Instagram Reel';
        }

        specFormat.textContent = data.format || 'MP4';
        specResolution.textContent = data.resolution || '1080 x 1920';
        specSize.textContent = data.size || '18.5 MB';

        if (previewThumbnail) {
            previewThumbnail.setAttribute('referrerpolicy', 'no-referrer');
            previewThumbnail.style.cursor = '';
            previewThumbnail.title = '';
            if (data.thumbnail) {
                previewThumbnail.src = data.thumbnail;
                previewThumbnail.classList.remove('hidden');
            }
        }
        if (playOverlayBtn) playOverlayBtn.classList.remove('hidden');
        if (previewDuration) {
            previewDuration.classList.remove('hidden');
            previewDuration.textContent = data.duration || '0:30';
        }

        // Show download actions grid with Video & Audio buttons, hide Image button
        if (downloadActionsGrid) downloadActionsGrid.classList.remove('hidden');
        if (btnDownloadHD) btnDownloadHD.classList.remove('hidden');
        if (btnDownloadSD) btnDownloadSD.classList.remove('hidden');
        if (btnDownloadAudio) btnDownloadAudio.classList.remove('hidden');
        if (btnDownloadImage) btnDownloadImage.classList.add('hidden');

        // Show trimmer, hide carousel sections
        if (trimToolSection) trimToolSection.classList.remove('hidden');
        if (carouselSection) carouselSection.classList.add('hidden');
        if (carouselAudioSection) carouselAudioSection.classList.add('hidden');

        // Initialize Trimmer & Video Preview
        initTrimmer(data);
    }

    const selectedCarouselIndices = new Set();

    function renderCarouselGrid(items) {
        if (!carouselItemsGrid) return;
        carouselItemsGrid.innerHTML = '';
        selectedCarouselIndices.clear();

        items.forEach((item, idx) => {
            const itemNum = idx + 1;
            selectedCarouselIndices.add(idx);

            const isVideo = (item.media_type === 'video');
            const thumbUrl = item.thumbnail || item.image_url || '';

            const card = document.createElement('div');
            card.className = 'carousel-item-card is-selected';
            card.dataset.index = idx.toString();

            card.innerHTML = `
                <div class="carousel-thumb-wrapper" title="${isVideo ? 'Click to preview video' : 'Image preview'}">
                    <img class="carousel-thumb-img" src="${thumbUrl}" alt="Carousel Item ${itemNum}" referrerpolicy="no-referrer" loading="lazy">
                    <span class="carousel-badge-top-left">${itemNum} of ${items.length}</span>
                    <span class="carousel-badge-top-right ${isVideo ? 'badge-video' : 'badge-image'}">
                        <i data-lucide="${isVideo ? 'video' : 'image'}"></i>
                        ${isVideo ? 'Video' : 'Image'}
                    </span>
                    ${isVideo ? `
                    <div class="carousel-video-play-hint">
                        <i data-lucide="play"></i>
                    </div>` : ''}
                </div>
                <div class="carousel-item-footer">
                    <label class="carousel-checkbox-label">
                        <input type="checkbox" class="carousel-item-checkbox" data-index="${idx}" checked>
                        <span>Select</span>
                    </label>
                    <button type="button" class="btn-carousel-single-dl" data-index="${idx}" title="Download Item ${itemNum}">
                        <i data-lucide="download"></i> Download
                    </button>
                </div>
            `;

            const checkbox = card.querySelector('.carousel-item-checkbox');
            checkbox.addEventListener('change', (e) => {
                if (e.target.checked) {
                    selectedCarouselIndices.add(idx);
                    card.classList.add('is-selected');
                } else {
                    selectedCarouselIndices.delete(idx);
                    card.classList.remove('is-selected');
                }
                updateCarouselSelectedCount();
            });

            const singleDlBtn = card.querySelector('.btn-carousel-single-dl');
            singleDlBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                downloadSingleCarouselItem(item, itemNum);
            });

            const thumbWrapper = card.querySelector('.carousel-thumb-wrapper');
            thumbWrapper.addEventListener('click', () => {
                if (previewThumbnail) {
                    previewThumbnail.src = thumbUrl;
                    previewThumbnail.classList.remove('hidden');
                }
                if (isVideo) {
                    if (previewVideo) {
                        const streamEndpoint = buildMediaQuery('/api/stream', {
                            url: item.video_url || item.url,
                            shortcode: item.shortcode || currentMedia?.shortcode,
                            audioUrl: item.separate_audio_url || item.download_url_audio,
                            audioStart: item.audio_start_offset,
                            duration: item.duration_seconds,
                        });
                        previewVideo.src = getEndpointUrl(streamEndpoint);
                        previewVideo.classList.remove('hidden');
                        previewThumbnail.classList.add('hidden');
                        previewVideo.play().catch(() => {});
                    }
                } else {
                    if (previewVideo) {
                        previewVideo.pause();
                        previewVideo.classList.add('hidden');
                    }
                    // Open full-size Lightbox Image Viewer for carousel images
                    const imageGallery = items
                        .map((it, i) => ({
                            item: it,
                            originalIndex: i + 1,
                            isVideo: (it.media_type === 'video'),
                            url: it.download_url_hd || it.url || it.image_url || it.thumbnail,
                            filename: `ClipOwn_Carousel_${String(i + 1).padStart(2, '0')}.jpg`
                        }))
                        .filter(it => !it.isVideo);

                    const clickedIdx = imageGallery.findIndex(g => g.item === item);
                    if (imageGallery.length > 0) {
                        openImageViewer(imageGallery, clickedIdx >= 0 ? clickedIdx : 0);
                    }
                }
            });

            carouselItemsGrid.appendChild(card);
        });

        updateCarouselSelectedCount();
        if (window.lucide) window.lucide.createIcons({ root: carouselItemsGrid });
    }

    function updateCarouselSelectedCount() {
        if (carouselSelectedCount) {
            carouselSelectedCount.textContent = selectedCarouselIndices.size.toString();
        }
        if (btnCarouselDownloadSelected) {
            btnCarouselDownloadSelected.disabled = (selectedCarouselIndices.size === 0);
        }
    }

    // --------------------------------------------------------------------------
    // Full-Size Image Viewer (Lightbox Modal) System
    // --------------------------------------------------------------------------
    let viewerImages = [];
    let viewerCurrentIndex = 0;

    function openImageViewer(imagesList, startIndex = 0) {
        if (!imagesList || !imagesList.length) return;
        viewerImages = imagesList;
        viewerCurrentIndex = Math.max(0, Math.min(startIndex, imagesList.length - 1));

        if (imageViewerModal) {
            imageViewerModal.classList.remove('hidden');
            document.body.style.overflow = 'hidden';
            renderViewerImage();
            if (window.lucide) window.lucide.createIcons({ root: imageViewerModal });
        }
    }

    function closeImageViewer() {
        if (imageViewerModal) {
            imageViewerModal.classList.add('hidden');
            document.body.style.overflow = '';
        }
        if (imageViewerImg) {
            imageViewerImg.src = '';
        }
    }

    function renderViewerImage() {
        if (!viewerImages || !viewerImages.length) return;
        const current = viewerImages[viewerCurrentIndex];
        if (!current) return;

        if (imageViewerCounter) {
            imageViewerCounter.textContent = `${viewerCurrentIndex + 1} of ${viewerImages.length}`;
        }

        if (btnImageViewerPrev && btnImageViewerNext) {
            if (viewerImages.length <= 1) {
                btnImageViewerPrev.classList.add('hidden');
                btnImageViewerNext.classList.add('hidden');
            } else {
                btnImageViewerPrev.classList.remove('hidden');
                btnImageViewerNext.classList.remove('hidden');
            }
        }

        if (imageViewerImg) {
            if (imageViewerLoader) imageViewerLoader.classList.remove('hidden');
            imageViewerImg.classList.add('loading');

            imageViewerImg.onload = () => {
                if (imageViewerLoader) imageViewerLoader.classList.add('hidden');
                imageViewerImg.classList.remove('loading');
            };
            imageViewerImg.onerror = () => {
                if (imageViewerLoader) imageViewerLoader.classList.add('hidden');
                imageViewerImg.classList.remove('loading');
            };
            imageViewerImg.src = current.url;
        }
    }

    function prevViewerImage() {
        if (!viewerImages || viewerImages.length <= 1) return;
        viewerCurrentIndex = (viewerCurrentIndex - 1 + viewerImages.length) % viewerImages.length;
        renderViewerImage();
    }

    function nextViewerImage() {
        if (!viewerImages || viewerImages.length <= 1) return;
        viewerCurrentIndex = (viewerCurrentIndex + 1) % viewerImages.length;
        renderViewerImage();
    }

    // Lightbox Controls Listeners
    if (closeImageViewerBtn) {
        closeImageViewerBtn.addEventListener('click', closeImageViewer);
    }
    if (imageViewerBackdrop) {
        imageViewerBackdrop.addEventListener('click', closeImageViewer);
    }
    if (btnImageViewerPrev) {
        btnImageViewerPrev.addEventListener('click', (e) => {
            e.stopPropagation();
            prevViewerImage();
        });
    }
    if (btnImageViewerNext) {
        btnImageViewerNext.addEventListener('click', (e) => {
            e.stopPropagation();
            nextViewerImage();
        });
    }

    if (btnImageViewerDownload) {
        btnImageViewerDownload.addEventListener('click', () => {
            if (!viewerImages || !viewerImages.length) return;
            const current = viewerImages[viewerCurrentIndex];
            if (!current) return;
            if (current.item) {
                downloadSingleCarouselItem(current.item, current.originalIndex || (viewerCurrentIndex + 1));
            } else {
                const fn = current.filename || `ClipOwn_Post_${currentMedia?.shortcode || 'image'}.jpg`;
                startProgressDownload({
                    url: getEndpointUrl(`/api/download?url=${encodeURIComponent(current.url)}&filename=${encodeURIComponent(fn)}&media_type=image`),
                    filename: fn,
                    label: 'Downloading Image (HD)',
                    icon: 'image',
                    mediaType: 'image'
                });
            }
        });
    }

    // Single Post Preview Thumbnail Click -> Open Lightbox
    if (previewThumbnail) {
        previewThumbnail.addEventListener('click', () => {
            if (!currentMedia) return;
            if (currentMedia.media_type === 'image') {
                const bestImg = currentMedia.download_url_hd || currentMedia.url || currentMedia.image_url || currentMedia.thumbnail;
                openImageViewer([{
                    url: bestImg,
                    filename: `ClipOwn_Post_${currentMedia.shortcode || 'image'}.jpg`
                }], 0);
            }
        });
    }

    // Keyboard Navigation: Esc, ArrowLeft, ArrowRight
    window.addEventListener('keydown', (e) => {
        if (!imageViewerModal || imageViewerModal.classList.contains('hidden')) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            closeImageViewer();
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            prevViewerImage();
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            nextViewerImage();
        }
    });

    // Touch Swipe Navigation for Mobile Lightbox
    let touchStartX = 0;
    let touchStartY = 0;
    if (imageViewerStage) {
        imageViewerStage.addEventListener('touchstart', (e) => {
            if (e.touches && e.touches.length === 1) {
                touchStartX = e.touches[0].clientX;
                touchStartY = e.touches[0].clientY;
            }
        }, { passive: true });

        imageViewerStage.addEventListener('touchend', (e) => {
            if (e.changedTouches && e.changedTouches.length === 1) {
                const diffX = e.changedTouches[0].clientX - touchStartX;
                const diffY = e.changedTouches[0].clientY - touchStartY;
                if (Math.abs(diffX) > 45 && Math.abs(diffY) < 100) {
                    if (diffX < 0) {
                        nextViewerImage();
                    } else {
                        prevViewerImage();
                    }
                }
            }
        }, { passive: true });
    }

    // Carousel Audio Preview & Download Handlers
    function setCarouselAudioPlayingUI(isPlaying) {
        if (btnCarouselAudioPreview) {
            btnCarouselAudioPreview.classList.toggle('is-playing', isPlaying);
        }
        if (carouselAudioPreviewIcon) {
            carouselAudioPreviewIcon.setAttribute('data-lucide', isPlaying ? 'pause' : 'play');
        }
        if (carouselAudioPreviewText) {
            carouselAudioPreviewText.textContent = isPlaying ? 'Pause' : 'Preview';
        }
        if (window.lucide && btnCarouselAudioPreview) {
            window.lucide.createIcons({ root: btnCarouselAudioPreview });
        }
    }

    if (btnCarouselAudioPreview) {
        btnCarouselAudioPreview.addEventListener('click', () => {
            if (!currentMedia || !currentMedia.has_audio) return;
            const audioSrc = currentMedia.download_url_audio || currentMedia.separate_audio_url;
            if (!audioSrc || !carouselAudioPlayer) return;

            if (carouselAudioPlayer.paused || carouselAudioPlayer.src !== audioSrc) {
                if (carouselAudioPlayer.src !== audioSrc) {
                    carouselAudioPlayer.src = audioSrc;
                }
                carouselAudioPlayer.play().then(() => {
                    setCarouselAudioPlayingUI(true);
                }).catch(err => {
                    console.warn('Audio playback prevented or error:', err);
                });
            } else {
                carouselAudioPlayer.pause();
                setCarouselAudioPlayingUI(false);
            }
        });
    }

    if (carouselAudioPlayer) {
        carouselAudioPlayer.addEventListener('ended', () => setCarouselAudioPlayingUI(false));
        carouselAudioPlayer.addEventListener('pause', () => setCarouselAudioPlayingUI(false));
    }

    if (btnCarouselAudioDownload) {
        btnCarouselAudioDownload.addEventListener('click', () => {
            if (!currentMedia || !currentMedia.has_audio) return;
            const audioSrc = currentMedia.download_url_audio || currentMedia.separate_audio_url;
            if (!audioSrc) return;

            showToast('Initiating Carousel Audio download (MP3)...', 'success');
            const audioFn = buildBrandedFilename(currentMedia, 'Carousel_Audio', 'mp3');
            const downloadPath = buildMediaQuery('/api/download', {
                url: audioSrc,
                filename: audioFn,
                mediaType: 'audio',
                shortcode: currentMedia.shortcode,
                audioStart: currentMedia.audio_start_offset,
            });
            startProgressDownload({
                url: getEndpointUrl(downloadPath),
                filename: audioFn,
                label: 'Downloading Carousel Audio (MP3)',
                icon: 'music',
                mediaType: 'audio',
                sourceButton: btnCarouselAudioDownload
            });
        });
    }

    // --------------------------------------------------------------------------
    // Download Action Handlers & Real-Time Progress System
    // --------------------------------------------------------------------------
    function getEndpointUrl(path) {
        const configuredBase = (window.__CLIPOWN_CONFIG__ && window.__CLIPOWN_CONFIG__.API_BASE_URL) || '';
        const storedOverride = localStorage.getItem('clipown_backend_url') || '';
        const apiBase = (configuredBase || storedOverride).trim();
        return apiBase ? `${apiBase.replace(/\/+$/, '')}${path}` : path;
    }

    function triggerBrowserDownload(url) {
        const a = document.createElement('a');
        a.href = url;
        a.download = '';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    let activeDownloadAbortController = null;
    let activeDownloadRetryFn = null;
    let preparationTimer = null;
    let autoDismissTimer = null;
    let isDownloadInProgress = false;

    function resetDownloadProgressUI() {
        if (preparationTimer) {
            clearInterval(preparationTimer);
            preparationTimer = null;
        }
        if (autoDismissTimer) {
            clearTimeout(autoDismissTimer);
            autoDismissTimer = null;
        }
        if (progressCard) {
            progressCard.classList.remove('state-complete', 'state-error');
        }
        if (progressBarFill) {
            progressBarFill.style.width = '0%';
        }
        if (progressPercent) {
            progressPercent.textContent = '0%';
        }
        if (progressStatsInfo) {
            progressStatsInfo.classList.remove('hidden');
        }
        if (progressErrorView) {
            progressErrorView.classList.add('hidden');
        }
    }

    function hideDownloadProgress(abortCurrent = false) {
        if (abortCurrent && activeDownloadAbortController) {
            activeDownloadAbortController.abort();
            activeDownloadAbortController = null;
        }
        resetDownloadProgressUI();
        if (downloadProgressContainer) {
            downloadProgressContainer.classList.add('hidden');
        }
        isDownloadInProgress = false;
        enableAllDownloadButtons();
    }

    function setAllDownloadButtonsDisabled(disabled) {
        const buttons = [
            btnDownloadHD,
            btnDownloadSD,
            btnDownloadAudio,
            btnDownloadImage,
            btnDownloadTrimmedVideo,
            btnDownloadTrimmedAudio,
            btnCarouselDownloadSelected,
            btnCarouselDownloadAll
        ];
        buttons.forEach(btn => {
            if (btn) btn.disabled = disabled;
        });
    }

    function enableAllDownloadButtons() {
        setAllDownloadButtonsDisabled(false);
        if (trimVideoLoader) trimVideoLoader.classList.add('hidden');
        if (trimAudioLoader) trimAudioLoader.classList.add('hidden');
    }

    if (btnProgressCancel) {
        btnProgressCancel.addEventListener('click', () => {
            hideDownloadProgress(true);
            showToast('Download cancelled', 'info');
        });
    }

    if (btnProgressDismiss) {
        btnProgressDismiss.addEventListener('click', () => {
            hideDownloadProgress(false);
        });
    }

    if (btnProgressRetry) {
        btnProgressRetry.addEventListener('click', () => {
            if (activeDownloadRetryFn) {
                activeDownloadRetryFn();
            }
        });
    }

    async function startProgressDownload({
        url,
        filename,
        label = 'Downloading Video',
        icon = 'download',
        mediaType = 'video',
        sourceButton = null,
        sourceLoader = null
    }) {
        if (isDownloadInProgress && activeDownloadAbortController) {
            activeDownloadAbortController.abort();
            activeDownloadAbortController = null;
        }

        resetDownloadProgressUI();
        isDownloadInProgress = true;
        setAllDownloadButtonsDisabled(true);
        if (sourceLoader) sourceLoader.classList.remove('hidden');

        activeDownloadRetryFn = () => startProgressDownload({ url, filename, label, icon, mediaType, sourceButton, sourceLoader });

        if (downloadProgressContainer) {
            downloadProgressContainer.classList.remove('hidden');
            downloadProgressContainer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }

        if (progressLabel) progressLabel.textContent = label;
        if (progressFilename) progressFilename.textContent = filename;
        if (progressIconBadge) {
            progressIconBadge.innerHTML = `<i data-lucide="${icon}"></i>`;
            if (window.lucide) window.lucide.createIcons({ root: progressIconBadge });
        }

        if (progressStatusMessage) {
            progressStatusMessage.textContent = 'Preparing video...';
        }
        if (progressBytes) progressBytes.textContent = '0.0 MB / --';
        if (progressSpeed) progressSpeed.textContent = '-- MB/s';

        // Animated Preparation Phase (0% - 25%)
        let prepPercent = 0;
        const startTime = Date.now();
        preparationTimer = setInterval(() => {
            const elapsed = Date.now() - startTime;
            if (elapsed < 1200) {
                prepPercent = Math.min(10, prepPercent + 2);
                if (progressStatusMessage) progressStatusMessage.textContent = 'Connecting to media server...';
            } else if (elapsed < 2600) {
                prepPercent = Math.min(18, prepPercent + 1.5);
                if (progressStatusMessage) progressStatusMessage.textContent = 'Analyzing stream tracks...';
            } else {
                prepPercent = Math.min(25, prepPercent + 1);
                if (progressStatusMessage) {
                    if (label.includes('Trim')) {
                        progressStatusMessage.textContent = 'Trimming media segment with synchronized audio...';
                    } else if (mediaType === 'audio') {
                        progressStatusMessage.textContent = 'Extracting authentic MP3 audio...';
                    } else {
                        progressStatusMessage.textContent = 'Muxing DASH video & audio streams...';
                    }
                }
            }
            if (progressBarFill) progressBarFill.style.width = `${Math.round(prepPercent)}%`;
            if (progressPercent) progressPercent.textContent = `${Math.round(prepPercent)}%`;
        }, 220);

        try {
            activeDownloadAbortController = new AbortController();

            const response = await fetch(url, {
                headers: getCookieHeaders(),
                signal: activeDownloadAbortController.signal
            });

            if (preparationTimer) {
                clearInterval(preparationTimer);
                preparationTimer = null;
            }

            if (!response.ok) {
                let errorDetail = '';
                try {
                    const errData = await response.json();
                    errorDetail = errData.detail || errData.message || '';
                } catch (_) {
                    errorDetail = response.statusText || 'Server responded with an error.';
                }
                throw new Error(errorDetail || `HTTP Error ${response.status}`);
            }

            // Extract resolved output filename from header if present
            const disposition = response.headers.get('Content-Disposition') || '';
            let resolvedFilename = filename;
            const filenameMatch = disposition.match(/filename=["']?([^"';]+)["']?/i);
            if (filenameMatch && filenameMatch[1]) {
                resolvedFilename = filenameMatch[1].trim();
                if (progressFilename) progressFilename.textContent = resolvedFilename;
            }

            const contentLengthHeader = response.headers.get('Content-Length') || response.headers.get('X-File-Size');
            const parsedLength = contentLengthHeader ? parseInt(contentLengthHeader, 10) : NaN;
            const totalBytes = Number.isFinite(parsedLength) && parsedLength > 0 ? parsedLength : null;

            if (progressStatusMessage) {
                progressStatusMessage.textContent = (mediaType === 'audio') ? 'Downloading MP3 audio...' : 'Downloading video...';
            }

            // Stream reading with ReadableStream
            let receivedBytes = 0;
            const chunks = [];
            let lastSpeedTime = Date.now();
            let lastSpeedBytes = 0;
            let currentSpeed = 0;

            if (response.body && response.body.getReader) {
                const reader = response.body.getReader();
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (value) {
                        chunks.push(value);
                        receivedBytes += value.length;

                        // Speed calculation
                        const now = Date.now();
                        const timeDiff = (now - lastSpeedTime) / 1000;
                        if (timeDiff >= 0.25) {
                            const bytesDiff = receivedBytes - lastSpeedBytes;
                            currentSpeed = (bytesDiff / timeDiff) / (1024 * 1024);
                            lastSpeedTime = now;
                            lastSpeedBytes = receivedBytes;
                        }

                        // Progress percentage calculation
                        let progressVal = 25;
                        if (totalBytes && totalBytes > 0) {
                            const ratio = Math.min(1, receivedBytes / totalBytes);
                            progressVal = Math.min(98, Math.round(25 + ratio * 73));
                            const recMB = (receivedBytes / (1024 * 1024)).toFixed(1);
                            const totMB = (totalBytes / (1024 * 1024)).toFixed(1);
                            if (progressBytes) progressBytes.textContent = `${recMB} MB / ${totMB} MB`;
                        } else {
                            const recMB = (receivedBytes / (1024 * 1024)).toFixed(1);
                            progressVal = Math.min(95, Math.round(25 + (receivedBytes / (15 * 1024 * 1024)) * 70));
                            if (progressBytes) progressBytes.textContent = `${recMB} MB downloaded`;
                        }

                        if (progressBarFill) progressBarFill.style.width = `${progressVal}%`;
                        if (progressPercent) progressPercent.textContent = `${progressVal}%`;
                        if (progressSpeed) {
                            progressSpeed.textContent = currentSpeed > 0.05 
                                ? `${currentSpeed.toFixed(1)} MB/s` 
                                : `${Math.round(currentSpeed * 1024)} KB/s`;
                        }
                    }
                }
            } else {
                // Fallback if ReadableStream is absent
                const blobData = await response.blob();
                chunks.push(blobData);
                receivedBytes = blobData.size;
            }

            // Assemble Blob and trigger browser save
            const contentType = response.headers.get('Content-Type') || (mediaType === 'audio' ? 'audio/mpeg' : 'video/mp4');
            const finalBlob = new Blob(chunks, { type: contentType });
            const blobUrl = URL.createObjectURL(finalBlob);

            const downloadAnchor = document.createElement('a');
            downloadAnchor.href = blobUrl;
            downloadAnchor.download = resolvedFilename;
            document.body.appendChild(downloadAnchor);
            downloadAnchor.click();
            document.body.removeChild(downloadAnchor);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 20000);

            // Phase 3: Completion State
            if (progressBarFill) progressBarFill.style.width = '100%';
            if (progressPercent) progressPercent.textContent = '100%';
            if (progressStatusMessage) progressStatusMessage.textContent = 'Download Complete! Saved to your device 🎉';
            if (progressSpeed) progressSpeed.textContent = 'Saved';
            if (progressCard) progressCard.classList.add('state-complete');
            if (progressIconBadge) {
                progressIconBadge.innerHTML = `<i data-lucide="check-circle"></i>`;
                if (window.lucide) window.lucide.createIcons({ root: progressIconBadge });
            }

            showToast(`${label} completed successfully!`, 'success');
            enableAllDownloadButtons();
            isDownloadInProgress = false;
            activeDownloadAbortController = null;

            // Auto-dismiss after 6 seconds
            autoDismissTimer = setTimeout(() => {
                if (!isDownloadInProgress && progressCard && progressCard.classList.contains('state-complete')) {
                    hideDownloadProgress();
                }
            }, 6000);

        } catch (err) {
            if (preparationTimer) {
                clearInterval(preparationTimer);
                preparationTimer = null;
            }

            if (err.name === 'AbortError') {
                hideDownloadProgress();
                return;
            }

            console.error('Download progress error:', err);

            // Check if network error warrants direct fallback (Chrome/Safari/Firefox)
            if (err instanceof TypeError) {
                console.warn('Direct fetch failed, falling back to browser attachment download.');
                triggerBrowserDownload(url);
                showToast('Download started via browser download manager!', 'success');
                hideDownloadProgress();
                return;
            }

            // Display error state in progress card
            if (progressCard) progressCard.classList.add('state-error');
            if (progressPercent) progressPercent.textContent = 'Failed';
            if (progressStatusMessage) progressStatusMessage.textContent = 'Download error';
            if (progressErrorMessage) {
                progressErrorMessage.textContent = err.message || 'Unable to download media stream. Please try again.';
            }
            if (progressErrorView) progressErrorView.classList.remove('hidden');
            if (progressStatsInfo) progressStatsInfo.classList.add('hidden');
            if (progressIconBadge) {
                progressIconBadge.innerHTML = `<i data-lucide="alert-circle"></i>`;
                if (window.lucide) window.lucide.createIcons({ root: progressIconBadge });
            }

            showToast(err.message || 'Failed to download file', 'error', 5000);
            enableAllDownloadButtons();
            isDownloadInProgress = false;
            activeDownloadAbortController = null;
        }
    }

    btnDownloadHD.addEventListener('click', () => {
        if (!currentMedia) return;
        showToast('Initiating 1080p HD Video download (with synchronized audio)...', 'success');
        const isPost = (currentMedia.direct_link && currentMedia.direct_link.includes('/p/'));
        const filename = buildBrandedFilename(currentMedia, isPost ? '' : '1080p', 'mp4');
        const audioToUse = currentMedia.download_url_audio || currentMedia.separate_audio_url;
        const downloadPath = buildMediaQuery('/api/download', {
            url: currentMedia.download_url_hd || currentMedia.direct_link,
            filename,
            mediaType: 'video',
            shortcode: currentMedia.shortcode,
            audioUrl: audioToUse,
            audioStart: currentMedia.audio_start_offset,
            duration: currentMedia.duration_seconds,
        });
        startProgressDownload({
            url: getEndpointUrl(downloadPath),
            filename,
            label: 'Downloading Video HD (1080p)',
            icon: 'download',
            mediaType: 'video',
            sourceButton: btnDownloadHD
        });
    });

    btnDownloadSD.addEventListener('click', () => {
        if (!currentMedia) return;
        showToast('Initiating 720p Video download (with synchronized audio)...', 'success');
        const isPost = (currentMedia.direct_link && currentMedia.direct_link.includes('/p/'));
        const filename = buildBrandedFilename(currentMedia, '720p', 'mp4');
        const sdVideoSrc = currentMedia.download_url_sd || currentMedia.direct_link;
        const audioToUse = currentMedia.separate_audio_url || currentMedia.sd_audio_url || currentMedia.download_url_audio;
        const downloadPath = buildMediaQuery('/api/download', {
            url: sdVideoSrc,
            filename,
            mediaType: 'video',
            shortcode: currentMedia.shortcode,
            audioUrl: (audioToUse && audioToUse !== sdVideoSrc) ? audioToUse : null,
            audioStart: currentMedia.audio_start_offset,
            duration: currentMedia.duration_seconds,
        });
        startProgressDownload({
            url: getEndpointUrl(downloadPath),
            filename,
            label: 'Downloading Video (720p)',
            icon: 'download',
            mediaType: 'video',
            sourceButton: btnDownloadSD
        });
    });

    btnDownloadAudio.addEventListener('click', () => {
        if (!currentMedia) return;
        if (currentMedia.auth_required && !currentMedia.download_url_audio) {
            showToast('Audio stream unavailable. Click "Add Cookie" in Settings to configure an authenticated session.', 'warning', 5000);
            openModal();
            return;
        }
        showToast('Initiating MP3 Audio download (converting with FFmpeg)...', 'success');
        const audioSrc = currentMedia.download_url_audio || currentMedia.preview_url || currentMedia.download_url_sd || currentMedia.separate_audio_url || currentMedia.direct_link;
        const filename = buildBrandedFilename(currentMedia, 'audio', 'mp3');
        const downloadPath = buildMediaQuery('/api/download', {
            url: audioSrc,
            filename,
            mediaType: 'audio',
            shortcode: currentMedia.shortcode,
            audioStart: currentMedia.audio_start_offset,
            duration: currentMedia.duration_seconds,
        });
        startProgressDownload({
            url: getEndpointUrl(downloadPath),
            filename,
            label: 'Downloading Audio Only (MP3)',
            icon: 'music',
            mediaType: 'audio',
            sourceButton: btnDownloadAudio
        });
    });

    // Single Image Post Download Handler
    if (btnDownloadImage) {
        btnDownloadImage.addEventListener('click', () => {
            if (!currentMedia) return;
            showToast('Initiating HD Image download...', 'success');
            const filename = `ClipOwn_Post_${currentMedia.shortcode || 'image'}.jpg`;
            const imgSrc = currentMedia.download_url_hd || currentMedia.image_url || currentMedia.url || currentMedia.thumbnail || currentMedia.direct_link;
            startProgressDownload({
                url: getEndpointUrl(`/api/download?url=${encodeURIComponent(imgSrc)}&filename=${encodeURIComponent(filename)}&media_type=image`),
                filename,
                label: 'Downloading Image (HD)',
                icon: 'image',
                mediaType: 'image',
                sourceButton: btnDownloadImage
            });
        });
    }

    // Carousel Download Handlers
    function downloadSingleCarouselItem(item, itemIndex) {
        const numStr = String(itemIndex).padStart(2, '0');
        const isVideo = (item.media_type === 'video');
        const ext = isVideo ? 'mp4' : 'jpg';
        const filename = `ClipOwn_Carousel_${numStr}.${ext}`;

        if (isVideo) {
            const q = buildMediaQuery('/api/download', {
                url: item.video_url || item.url,
                filename,
                mediaType: 'video',
                shortcode: item.shortcode || currentMedia?.shortcode,
                audioUrl: item.separate_audio_url || item.download_url_audio,
                audioStart: item.audio_start_offset,
                duration: item.duration_seconds,
            });
            startProgressDownload({
                url: getEndpointUrl(q),
                filename,
                label: `Downloading Carousel Item ${itemIndex}`,
                icon: 'download',
                mediaType: 'video'
            });
        } else {
            const imgSrc = item.image_url || item.url || item.thumbnail;
            startProgressDownload({
                url: getEndpointUrl(`/api/download?url=${encodeURIComponent(imgSrc)}&filename=${encodeURIComponent(filename)}&media_type=image`),
                filename,
                label: `Downloading Carousel Item ${itemIndex}`,
                icon: 'image',
                mediaType: 'image'
            });
        }
    }

    async function downloadCarouselArchive(itemsToDownload, includeAudio = false) {
        if (!itemsToDownload || itemsToDownload.length === 0) {
            showToast('Please select at least one item to download', 'warning');
            return;
        }

        // When a single item is downloaded without audio, download the direct file (not in a ZIP)
        if (itemsToDownload.length === 1 && !includeAudio) {
            const single = itemsToDownload[0];
            downloadSingleCarouselItem(single.item, single.index);
            return;
        }

        const total = itemsToDownload.length;
        const hasAudioTrack = includeAudio && currentMedia?.has_audio && (currentMedia.download_url_audio || currentMedia.separate_audio_url);
        const totalItemsCount = total + (hasAudioTrack ? 1 : 0);

        if (isDownloadInProgress && activeDownloadAbortController) {
            activeDownloadAbortController.abort();
            activeDownloadAbortController = null;
        }

        resetDownloadProgressUI();
        isDownloadInProgress = true;
        setAllDownloadButtonsDisabled(true);

        activeDownloadRetryFn = () => downloadCarouselArchive(itemsToDownload, includeAudio);

        if (downloadProgressContainer) {
            downloadProgressContainer.classList.remove('hidden');
            downloadProgressContainer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }

        if (progressLabel) progressLabel.textContent = 'Downloading Carousel';
        if (progressFilename) progressFilename.textContent = `ClipOwn_Carousel.zip (${totalItemsCount} files)`;
        if (progressIconBadge) {
            progressIconBadge.innerHTML = `<i data-lucide="archive"></i>`;
            if (window.lucide) window.lucide.createIcons({ root: progressIconBadge });
        }

        const succeededItems = [];
        const failedItems = [];
        const zip = (window.JSZip) ? new window.JSZip() : null;
        activeDownloadAbortController = new AbortController();

        for (let i = 0; i < total; i++) {
            if (activeDownloadAbortController.signal.aborted) {
                hideDownloadProgress();
                return;
            }

            const { item, index } = itemsToDownload[i];
            const numStr = String(index).padStart(2, '0');
            const isVideo = (item.media_type === 'video');
            const ext = isVideo ? 'mp4' : 'jpg';
            const itemFilename = `ClipOwn_Carousel_${numStr}.${ext}`;

            const currentNum = i + 1;
            const currentPct = Math.round(((currentNum - 1) / totalItemsCount) * 88);

            if (progressLabel) progressLabel.textContent = `Downloading Carousel (Item ${currentNum} of ${totalItemsCount})`;
            if (progressFilename) progressFilename.textContent = `${itemFilename} • Item ${currentNum} of ${totalItemsCount}`;
            if (progressBarFill) progressBarFill.style.width = `${currentPct}%`;
            if (progressPercent) progressPercent.textContent = `${currentPct}%`;
            if (progressStatusMessage) progressStatusMessage.textContent = `Fetching item ${currentNum} of ${totalItemsCount} (${isVideo ? 'Video' : 'Image'})...`;

            try {
                let itemDownloadUrl = '';
                let rawSourceUrl = '';
                let itemAudioUrl = null;
                const itemShortcode = item.shortcode || currentMedia?.shortcode || null;
                if (isVideo) {
                    rawSourceUrl = item.video_url || item.url;
                    itemAudioUrl = item.separate_audio_url || item.download_url_audio || null;
                    const q = buildMediaQuery('/api/download', {
                        url: rawSourceUrl,
                        filename: itemFilename,
                        mediaType: 'video',
                        shortcode: itemShortcode,
                        audioUrl: itemAudioUrl,
                        audioStart: item.audio_start_offset,
                        duration: item.duration_seconds,
                    });
                    itemDownloadUrl = getEndpointUrl(q);
                } else {
                    rawSourceUrl = item.image_url || item.url || item.thumbnail;
                    itemDownloadUrl = getEndpointUrl(`/api/download?url=${encodeURIComponent(rawSourceUrl)}&filename=${encodeURIComponent(itemFilename)}&media_type=image`);
                }

                const res = await fetch(itemDownloadUrl, {
                    headers: getCookieHeaders(),
                    signal: activeDownloadAbortController.signal
                });

                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const blobData = await res.blob();
                if (zip) {
                    zip.file(itemFilename, blobData);
                }
                succeededItems.push({
                    filename: itemFilename,
                    blob: blobData,
                    url: rawSourceUrl,
                    media_type: isVideo ? 'video' : 'image',
                    audio_url: isVideo ? itemAudioUrl : null,
                    audio_start: isVideo ? (item.audio_start_offset ?? 0.0) : 0.0,
                    duration: isVideo ? (item.duration_seconds ?? null) : null,
                    shortcode: itemShortcode,
                });
            } catch (fetchErr) {
                if (fetchErr.name === 'AbortError') {
                    hideDownloadProgress();
                    return;
                }
                console.warn(`Failed to fetch carousel item ${index}:`, fetchErr);
                failedItems.push(index);
            }
        }

        // Fetch Carousel Audio Track if requested and available
        if (hasAudioTrack) {
            if (activeDownloadAbortController.signal.aborted) {
                hideDownloadProgress();
                return;
            }
            const audioFn = 'ClipOwn_Carousel_Audio.mp3';
            if (progressLabel) progressLabel.textContent = 'Downloading Carousel Audio';
            if (progressFilename) progressFilename.textContent = `${audioFn} • Original Music Track`;
            if (progressBarFill) progressBarFill.style.width = '90%';
            if (progressPercent) progressPercent.textContent = '90%';
            if (progressStatusMessage) progressStatusMessage.textContent = 'Extracting and converting carousel audio track (MP3)...';

            try {
                const audioSource = currentMedia.download_url_audio || currentMedia.separate_audio_url;
                const audioUrl = buildMediaQuery('/api/download', {
                    url: audioSource,
                    filename: audioFn,
                    mediaType: 'audio',
                    shortcode: currentMedia.shortcode,
                    audioStart: currentMedia.audio_start_offset,
                });
                const audioRes = await fetch(getEndpointUrl(audioUrl), {
                    headers: getCookieHeaders(),
                    signal: activeDownloadAbortController.signal
                });
                if (audioRes.ok) {
                    const audioBlob = await audioRes.blob();
                    if (zip) {
                        zip.file(audioFn, audioBlob);
                    }
                    succeededItems.push({
                        filename: audioFn,
                        blob: audioBlob,
                        url: audioSource,
                        media_type: 'audio',
                        audio_url: null,
                        audio_start: currentMedia.audio_start_offset ?? 0.0,
                        duration: currentMedia.duration_seconds ?? null,
                        shortcode: currentMedia.shortcode || null,
                    });
                }
            } catch (audioErr) {
                if (audioErr.name === 'AbortError') {
                    hideDownloadProgress();
                    return;
                }
                console.warn('Failed to fetch carousel audio for zip:', audioErr);
            }
        }

        if (succeededItems.length === 0) {
            if (progressCard) progressCard.classList.add('state-error');
            if (progressPercent) progressPercent.textContent = 'Failed';
            if (progressStatusMessage) progressStatusMessage.textContent = 'Carousel download failed';
            if (progressErrorMessage) progressErrorMessage.textContent = 'Could not access carousel items.';
            if (progressErrorView) progressErrorView.classList.remove('hidden');
            showToast('Failed to download carousel items', 'error');
            enableAllDownloadButtons();
            isDownloadInProgress = false;
            return;
        }

        // Package ZIP
        if (progressStatusMessage) progressStatusMessage.textContent = 'Packaging ZIP archive...';
        if (progressBarFill) progressBarFill.style.width = '95%';
        if (progressPercent) progressPercent.textContent = '95%';

        try {
            let zipBlob = null;
            if (zip) {
                zipBlob = await zip.generateAsync({ type: 'blob' }, (metadata) => {
                    if (metadata.percent) {
                        const pct = Math.min(99, Math.round(95 + (metadata.percent * 0.04)));
                        if (progressBarFill) progressBarFill.style.width = `${pct}%`;
                        if (progressPercent) progressPercent.textContent = `${pct}%`;
                    }
                });
            } else {
                const zipPayload = {
                    shortcode: currentMedia?.shortcode || 'Carousel',
                    zip_filename: 'ClipOwn_Carousel.zip',
                    items: succeededItems.map(s => ({
                        url: s.url,
                        filename: s.filename,
                        media_type: s.media_type || (s.filename.endsWith('.mp4') ? 'video' : (s.filename.endsWith('.mp3') ? 'audio' : 'image')),
                        audio_url: s.audio_url || null,
                        audio_start: s.audio_start ?? 0.0,
                        duration: s.duration ?? null,
                        shortcode: s.shortcode || currentMedia?.shortcode || null,
                    }))
                };
                const zipRes = await fetch(getEndpointUrl('/api/download-zip'), {
                    method: 'POST',
                    headers: getCookieHeaders({ 'Content-Type': 'text/plain;charset=UTF-8' }),
                    body: JSON.stringify(zipPayload),
                    signal: activeDownloadAbortController.signal
                });
                if (!zipRes.ok) throw new Error('ZIP bundling failed');
                zipBlob = await zipRes.blob();
            }

            const zipBlobUrl = URL.createObjectURL(zipBlob);
            const a = document.createElement('a');
            a.href = zipBlobUrl;
            a.download = 'ClipOwn_Carousel.zip';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(zipBlobUrl), 25000);

            if (progressBarFill) progressBarFill.style.width = '100%';
            if (progressPercent) progressPercent.textContent = '100%';
            if (progressCard) progressCard.classList.add('state-complete');
            if (progressIconBadge) {
                progressIconBadge.innerHTML = `<i data-lucide="check-circle"></i>`;
                if (window.lucide) window.lucide.createIcons({ root: progressIconBadge });
            }

            if (failedItems.length > 0) {
                if (progressStatusMessage) progressStatusMessage.textContent = `Downloaded ${succeededItems.length} of ${totalItemsCount} items. Some media could not be accessed.`;
                showToast('Some carousel media could not be accessed.', 'warning', 6000);
            } else {
                if (progressStatusMessage) progressStatusMessage.textContent = 'Carousel ZIP archive ready & saved! 🎉';
                showToast('ClipOwn_Carousel.zip downloaded successfully!', 'success');
            }

            enableAllDownloadButtons();
            isDownloadInProgress = false;

            autoDismissTimer = setTimeout(() => {
                if (!isDownloadInProgress && progressCard && progressCard.classList.contains('state-complete')) {
                    hideDownloadProgress();
                }
            }, 6000);

        } catch (zipErr) {
            if (zipErr.name === 'AbortError') {
                hideDownloadProgress();
                return;
            }
            console.error('ZIP generation error:', zipErr);
            showToast('Error generating ZIP file', 'error');
            hideDownloadProgress();
        }
    }

    // Carousel Toolbar Button Listeners
    if (btnCarouselSelectAll) {
        btnCarouselSelectAll.addEventListener('click', () => {
            const items = currentMedia?.carousel_items || currentMedia?.items;
            if (!items) return;
            selectedCarouselIndices.clear();
            const checkboxes = carouselItemsGrid?.querySelectorAll('.carousel-item-checkbox') || [];
            checkboxes.forEach((cb, idx) => {
                cb.checked = true;
                selectedCarouselIndices.add(idx);
            });
            const cards = carouselItemsGrid?.querySelectorAll('.carousel-item-card') || [];
            cards.forEach(card => card.classList.add('is-selected'));
            updateCarouselSelectedCount();
        });
    }

    if (btnCarouselDeselectAll) {
        btnCarouselDeselectAll.addEventListener('click', () => {
            selectedCarouselIndices.clear();
            const checkboxes = carouselItemsGrid?.querySelectorAll('.carousel-item-checkbox') || [];
            checkboxes.forEach(cb => cb.checked = false);
            const cards = carouselItemsGrid?.querySelectorAll('.carousel-item-card') || [];
            cards.forEach(card => card.classList.remove('is-selected'));
            updateCarouselSelectedCount();
        });
    }

    if (btnCarouselDownloadSelected) {
        btnCarouselDownloadSelected.addEventListener('click', () => {
            const items = currentMedia?.carousel_items || currentMedia?.items;
            if (!items) return;
            const toDownload = [];
            items.forEach((item, idx) => {
                if (selectedCarouselIndices.has(idx)) {
                    toDownload.push({ item, index: idx + 1 });
                }
            });
            downloadCarouselArchive(toDownload);
        });
    }

    if (btnCarouselDownloadAll) {
        btnCarouselDownloadAll.addEventListener('click', () => {
            const items = currentMedia?.carousel_items || currentMedia?.items;
            if (!items) return;
            const toDownload = items.map((item, idx) => ({ item, index: idx + 1 }));
            downloadCarouselArchive(toDownload, true);
        });
    }

    copyDirectLinkBtn.addEventListener('click', async () => {
        if (!currentMedia || !currentMedia.direct_link) return;
        try {
            await navigator.clipboard.writeText(currentMedia.direct_link);
            showToast('Instagram URL copied to clipboard!', 'success');
        } catch (e) {
            showToast('Failed to copy link', 'error');
        }
    });

    function resetResult() {
        hideDownloadProgress(true);
        closeImageViewer();
        if (carouselAudioPlayer) {
            carouselAudioPlayer.pause();
            carouselAudioPlayer.currentTime = 0;
            carouselAudioPlayer.src = '';
        }
        setCarouselAudioPlayingUI(false);
        if (carouselAudioSection) carouselAudioSection.classList.add('hidden');
        resultState.classList.add('hidden');
        videoUrlInput.value = '';
        toggleClearButton();
        cleanupTrimmer();
        if (carouselSection) carouselSection.classList.add('hidden');
        if (carouselItemsGrid) carouselItemsGrid.innerHTML = '';
        selectedCarouselIndices.clear();
        currentMedia = null;
        document.getElementById('downloader').scrollIntoView({ behavior: 'smooth' });
    }

    closeResultBtn.addEventListener('click', resetResult);
    downloadAnotherBtn.addEventListener('click', resetResult);

    // --------------------------------------------------------------------------
    // Video & Audio Trimmer Controller
    // --------------------------------------------------------------------------
    function formatSeconds(sec) {
        if (isNaN(sec) || sec < 0) return '00:00';
        const total = Math.floor(sec);
        const m = Math.floor(total / 60);
        const s = total % 60;
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }

    function initTrimmer(data) {
        if (!trimToolSection) return;
        const duration = data.duration_seconds || 30.0;

        if (trimStartRange && trimEndRange) {
            trimStartRange.min = '0';
            trimStartRange.max = duration.toString();
            trimStartRange.step = '0.5';
            trimStartRange.value = '0';

            trimEndRange.min = '0';
            trimEndRange.max = duration.toString();
            trimEndRange.step = '0.5';
            trimEndRange.value = duration.toString();
        }

        // Reset preset chips
        presetChips.forEach(chip => {
            if (chip.dataset.preset === 'full') {
                chip.classList.add('active');
            } else {
                chip.classList.remove('active');
            }
        });

        updateTrimUI();

        // Setup preview video stream (guarantee synchronized sound)
        if (previewVideo) {
            previewVideo.muted = false;
            previewVideo.volume = 1.0;
            const videoSource = data.preview_url || data.download_url_sd || data.download_url_hd || data.direct_link;
            const audioSource = data.separate_audio_url || data.sd_audio_url || (data.download_url_audio && data.download_url_audio !== videoSource ? data.download_url_audio : null);
            const streamEndpoint = buildMediaQuery('/api/stream', {
                url: videoSource,
                shortcode: data.shortcode,
                audioUrl: audioSource,
                audioStart: data.audio_start_offset,
                duration: data.duration_seconds,
            });
            previewVideo.src = getEndpointUrl(streamEndpoint);
            previewVideo.onloadedmetadata = () => {
                if (!currentMedia) return;
                if (previewVideo.duration && isFinite(previewVideo.duration) && previewVideo.duration > 1) {
                    const accurateDur = Math.round(previewVideo.duration * 10) / 10;
                    if (!currentMedia.duration_seconds || Math.abs(currentMedia.duration_seconds - accurateDur) > 1.5) {
                        currentMedia.duration_seconds = accurateDur;
                        if (trimStartRange && trimEndRange) {
                            trimStartRange.max = accurateDur.toString();
                            trimEndRange.max = accurateDur.toString();
                            if (parseFloat(trimEndRange.value) > accurateDur || trimEndRange.value === '30') {
                                trimEndRange.value = accurateDur.toString();
                            }
                            updateTrimUI();
                        }
                        if (previewDuration) {
                            previewDuration.textContent = formatSeconds(accurateDur);
                        }
                    }
                }
            };
            previewVideo.load();
            previewVideo.classList.add('hidden');
        }
        if (previewThumbnail) previewThumbnail.classList.remove('hidden');
        if (playOverlayBtn) playOverlayBtn.classList.remove('hidden');

        resetPreviewSegmentBtn();
    }

    function updateTrimUI() {
        if (!trimStartRange || !trimEndRange) return;
        let start = parseFloat(trimStartRange.value) || 0;
        let end = parseFloat(trimEndRange.value) || 0;
        const maxVal = parseFloat(trimStartRange.max) || 30;

        if (start >= end - 0.5) {
            start = Math.max(0, end - 0.5);
            trimStartRange.value = start.toString();
        }

        const duration = Math.max(0.5, end - start);

        if (trimStartVal) trimStartVal.textContent = formatSeconds(start);
        if (trimEndVal) trimEndVal.textContent = formatSeconds(end);
        if (trimDurationVal) trimDurationVal.textContent = formatSeconds(duration);

        if (timelineHighlight) {
            const leftPct = (start / maxVal) * 100;
            const widthPct = (duration / maxVal) * 100;
            timelineHighlight.style.left = `${leftPct}%`;
            timelineHighlight.style.width = `${widthPct}%`;
        }

        const rangeStr = `${formatSeconds(start)} - ${formatSeconds(end)} (${Math.round(duration)}s)`;
        if (trimVideoSubtext) {
            trimVideoSubtext.innerHTML = `MP4 with Audio • <span class="range-preview-text">${rangeStr}</span>`;
        }
        if (trimAudioSubtext) {
            trimAudioSubtext.innerHTML = `Audio Only • <span class="range-preview-text">${rangeStr}</span>`;
        }
    }

    function cleanupTrimmer() {
        if (previewVideo) {
            previewVideo.pause();
            previewVideo.removeAttribute('src');
            previewVideo.load();
            previewVideo.classList.add('hidden');
        }
        if (previewThumbnail) previewThumbnail.classList.remove('hidden');
        if (playOverlayBtn) playOverlayBtn.classList.remove('hidden');
        resetPreviewSegmentBtn();
    }

    function clearActivePresets() {
        presetChips.forEach(c => c.classList.remove('active'));
    }

    function syncVideoTime(sec) {
        if (previewVideo && isFinite(sec)) {
            if (!previewVideo.paused) {
                previewVideo.pause();
                resetPreviewSegmentBtn();
            }
            previewVideo.currentTime = sec;
        }
    }

    // Toggle Trimmer Section
    if (toggleTrimBtn) {
        toggleTrimBtn.addEventListener('click', () => {
            const isCollapsed = trimControlsArea.classList.toggle('collapsed');
            if (trimToggleLabel) {
                trimToggleLabel.textContent = isCollapsed ? 'Expand' : 'Collapse';
            }
            if (trimChevronIcon) {
                trimChevronIcon.setAttribute('data-lucide', isCollapsed ? 'chevron-down' : 'chevron-up');
                if (window.lucide) window.lucide.createIcons({ root: toggleTrimBtn });
            }
        });
    }

    // Sliders input handling
    if (trimStartRange) {
        trimStartRange.addEventListener('input', () => {
            const start = parseFloat(trimStartRange.value);
            const end = parseFloat(trimEndRange.value);
            if (start >= end - 0.5) {
                trimStartRange.value = (end - 0.5).toString();
            }
            clearActivePresets();
            updateTrimUI();
            syncVideoTime(parseFloat(trimStartRange.value));
        });
    }

    if (trimEndRange) {
        trimEndRange.addEventListener('input', () => {
            const start = parseFloat(trimStartRange.value);
            const end = parseFloat(trimEndRange.value);
            if (end <= start + 0.5) {
                trimEndRange.value = (start + 0.5).toString();
            }
            clearActivePresets();
            updateTrimUI();
            syncVideoTime(parseFloat(trimEndRange.value));
        });
    }

    // Presets
    presetChips.forEach(chip => {
        chip.addEventListener('click', () => {
            if (!currentMedia) return;
            const total = currentMedia.duration_seconds || 30.0;
            const preset = chip.dataset.preset;

            clearActivePresets();
            chip.classList.add('active');

            if (preset === 'full') {
                trimStartRange.value = '0';
                trimEndRange.value = total.toString();
            } else if (preset === 'first15') {
                trimStartRange.value = '0';
                trimEndRange.value = Math.min(15, total).toString();
            } else if (preset === 'first30') {
                trimStartRange.value = '0';
                trimEndRange.value = Math.min(30, total).toString();
            } else if (preset === 'last15') {
                trimStartRange.value = Math.max(0, total - 15).toString();
                trimEndRange.value = total.toString();
            }
            updateTrimUI();
            syncVideoTime(parseFloat(trimStartRange.value));
        });
    });

    // Preview clip playback
    let isAuditioning = false;

    function resetPreviewSegmentBtn() {
        isAuditioning = false;
        if (previewSegmentText) previewSegmentText.textContent = 'Play Clip';
        if (previewSegmentIcon) {
            previewSegmentIcon.setAttribute('data-lucide', 'play');
            if (window.lucide && previewSegmentBtn) window.lucide.createIcons({ root: previewSegmentBtn });
        }
    }

    function startClipAudition() {
        if (!previewVideo) return;
        const start = parseFloat(trimStartRange.value) || 0;

        previewVideo.muted = false;
        previewVideo.volume = 1.0;
        previewVideo.classList.remove('hidden');
        if (previewThumbnail) previewThumbnail.classList.add('hidden');
        if (playOverlayBtn) playOverlayBtn.classList.add('hidden');

        previewVideo.currentTime = start;
        previewVideo.play().then(() => {
            isAuditioning = true;
            if (previewSegmentText) previewSegmentText.textContent = 'Pause Clip';
            if (previewSegmentIcon) {
                previewSegmentIcon.setAttribute('data-lucide', 'pause');
                if (window.lucide && previewSegmentBtn) window.lucide.createIcons({ root: previewSegmentBtn });
            }
        }).catch(err => {
            console.warn('Playback error:', err);
        });
    }

    function stopClipAudition() {
        if (previewVideo) previewVideo.pause();
        resetPreviewSegmentBtn();
    }

    if (previewSegmentBtn) {
        previewSegmentBtn.addEventListener('click', () => {
            if (isAuditioning && previewVideo && !previewVideo.paused) {
                stopClipAudition();
            } else {
                startClipAudition();
            }
        });
    }

    if (playOverlayBtn) {
        playOverlayBtn.addEventListener('click', () => {
            startClipAudition();
        });
    }

    if (previewVideo) {
        previewVideo.addEventListener('timeupdate', () => {
            if (isAuditioning) {
                const end = parseFloat(trimEndRange.value) || 0;
                if (previewVideo.currentTime >= end) {
                    previewVideo.pause();
                    previewVideo.currentTime = parseFloat(trimStartRange.value) || 0;
                    resetPreviewSegmentBtn();
                }
            }
        });

        previewVideo.addEventListener('pause', () => {
            if (isAuditioning && previewVideo.currentTime < parseFloat(trimEndRange.value)) {
                resetPreviewSegmentBtn();
            }
        });
    }

    // Trimmed Downloads
    async function executeTrimDownload(mediaType) {
        if (!currentMedia) return;

        const isVideo = (mediaType === 'video');
        if (!isVideo && currentMedia.auth_required && !currentMedia.download_url_audio) {
            showToast('Instagram restricted audio on cloud servers. Click "Add Cookie" in Settings to enable audio trimming.', 'warning', 5000);
            openModal();
            return;
        }

        const start = parseFloat(trimStartRange.value) || 0;
        const end = parseFloat(trimEndRange.value) || 0;
        const sourceUrl = isVideo 
            ? (currentMedia.preview_url || currentMedia.download_url_sd || currentMedia.download_url_hd || currentMedia.direct_link) 
            : (currentMedia.download_url_audio || currentMedia.preview_url || currentMedia.download_url_sd || currentMedia.separate_audio_url || currentMedia.direct_link);

        const btn = isVideo ? btnDownloadTrimmedVideo : btnDownloadTrimmedAudio;
        const loader = isVideo ? trimVideoLoader : trimAudioLoader;
        const ext = isVideo ? 'mp4' : 'mp3';
        const label = isVideo ? 'Trimmed Video HD (with Audio)' : 'Trimmed Audio MP3';
        const filename = buildBrandedFilename(currentMedia, `trim_${Math.round(start)}s_to_${Math.round(end)}s`, ext);

        if (btn) btn.disabled = true;
        if (loader) loader.classList.remove('hidden');
        showToast(`Preparing ${label}... Cutting with synchronized sound!`, 'info', 3000);

        const trimDownloadPath = buildMediaQuery('/api/trim-download', {
            url: sourceUrl,
            start,
            end,
            mediaType,
            filename,
            shortcode: currentMedia.shortcode,
            audioUrl: currentMedia.download_url_audio || currentMedia.separate_audio_url,
            audioStartOffset: currentMedia.audio_start_offset,
        });

        startProgressDownload({
            url: getEndpointUrl(trimDownloadPath),
            filename,
            label,
            icon: isVideo ? 'film' : 'music',
            mediaType,
            sourceButton: btn,
            sourceLoader: loader
        });
    }

    if (btnDownloadTrimmedVideo) {
        btnDownloadTrimmedVideo.addEventListener('click', () => executeTrimDownload('video'));
    }

    if (btnDownloadTrimmedAudio) {
        btnDownloadTrimmedAudio.addEventListener('click', () => executeTrimDownload('audio'));
    }

    // --------------------------------------------------------------------------
    // Settings & Cookie Modal Handlers
    // --------------------------------------------------------------------------
    let isSavingCookie = false;
    let isClearingCookie = false;

    function openModal() {
        if (!settingsModal) return;
        if (getSavedCookie()) {
            setMaskedCookieUI();
        } else if (cookieInput) {
            cookieInput.value = '';
            delete cookieInput.dataset.masked;
        }
        settingsModal.classList.remove('hidden');
        if (window.lucide) window.lucide.createIcons({ root: settingsModal });
        if (!getSavedCookie() && cookieInput) {
            setTimeout(() => cookieInput.focus(), 0);
        }
    }

    function closeModal() {
        if (settingsModal) {
            settingsModal.classList.add('hidden');
        }
    }

    if (settingsBtn) settingsBtn.addEventListener('click', openModal);
    if (openSettingsLink) openSettingsLink.addEventListener('click', openModal);
    if (closeSettingsBtn) closeSettingsBtn.addEventListener('click', closeModal);
    if (cancelSettingsBtn) cancelSettingsBtn.addEventListener('click', closeModal);

    if (settingsModal) {
        settingsModal.addEventListener('click', (e) => {
            if (e.target === settingsModal) {
                closeModal();
            }
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && settingsModal && !settingsModal.classList.contains('hidden')) {
            closeModal();
        }
    });

    if (saveCookieBtn) {
        saveCookieBtn.addEventListener('click', async () => {
            if (isSavingCookie) return;
            if (cookieInput && cookieInput.dataset.masked === 'true' && cookieInput.value.startsWith('••••')) {
                closeModal();
                return;
            }
            const cookieVal = normalizeCookieInput(cookieInput ? cookieInput.value : '');
            if (!cookieVal) {
                showToast('Please enter a valid Instagram cookie or sessionid.', 'error');
                if (cookieInput) cookieInput.focus();
                return;
            }
            if (!isLikelyValidCookie(cookieVal)) {
                showToast('Cookie must include "sessionid". Please paste your full cookie string or sessionid token.', 'error');
                if (cookieInput) cookieInput.focus();
                return;
            }

            isSavingCookie = true;
            saveCookieBtn.disabled = true;
            try {
                const res = await fetch(getEndpointUrl('/api/settings/cookie'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
                    body: JSON.stringify({ cookie: cookieVal })
                });
                let result = null;
                try {
                    result = await res.json();
                } catch (_) {
                    result = null;
                }
                if (res.ok && result && result.success) {
                    localStorage.setItem('clipown_ig_cookie', cookieVal);
                    setMaskedCookieUI();
                    showToast('Cookie saved! Full audio extraction is now active.', 'success');
                    closeModal();
                    if (videoUrlInput && videoUrlInput.value.trim() && isInstagramUrl(videoUrlInput.value.trim())) {
                        triggerMediaFetch(videoUrlInput.value.trim());
                    }
                } else {
                    const errMsg = (result && result.message) || `Server returned HTTP ${res.status}`;
                    showToast('Failed to save cookie: ' + errMsg, 'error');
                }
            } catch (err) {
                showToast('Error saving cookie. Please check backend connection.', 'error');
            } finally {
                isSavingCookie = false;
                saveCookieBtn.disabled = false;
            }
        });
    }

    if (clearCookieBtn) {
        clearCookieBtn.addEventListener('click', async () => {
            if (isClearingCookie) return;
            isClearingCookie = true;
            clearCookieBtn.disabled = true;
            clearStoredCookieUI();
            try {
                await fetch(getEndpointUrl('/api/settings/cookie'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
                    body: JSON.stringify({ cookie: '' })
                });
                showToast('Cookie cleared', 'info');
            } catch (_) {
                showToast('Local cookie cleared', 'info');
            } finally {
                isClearingCookie = false;
                clearCookieBtn.disabled = false;
            }
        });
    }

    // --------------------------------------------------------------------------
    // FAQ Accordion Toggle
    // --------------------------------------------------------------------------
    const faqItems = document.querySelectorAll('.faq-item');
    faqItems.forEach(item => {
        const questionBtn = item.querySelector('.faq-question');
        questionBtn.addEventListener('click', () => {
            const isActive = item.classList.contains('active');
            faqItems.forEach(otherItem => {
                if (otherItem !== item) {
                    otherItem.classList.remove('active');
                }
            });
            if (isActive) {
                item.classList.remove('active');
            } else {
                item.classList.add('active');
            }
        });
    });

    // --------------------------------------------------------------------------
    // Privacy Policy & Terms Modal Handlers
    // --------------------------------------------------------------------------
    function switchPolicyTab(tab) {
        if (tab === 'privacy') {
            tabPrivacyBtn?.classList.add('active');
            tabTermsBtn?.classList.remove('active');
            privacyTabContent?.classList.remove('hidden');
            termsTabContent?.classList.add('hidden');
        } else {
            tabTermsBtn?.classList.add('active');
            tabPrivacyBtn?.classList.remove('active');
            termsTabContent?.classList.remove('hidden');
            privacyTabContent?.classList.add('hidden');
        }
        if (window.lucide && privacyTermsModal) {
            window.lucide.createIcons({ root: privacyTermsModal });
        }
    }

    function openPolicyModal(tab = 'privacy') {
        if (privacyTermsModal) {
            switchPolicyTab(tab);
            privacyTermsModal.classList.remove('hidden');
            if (window.lucide) window.lucide.createIcons({ root: privacyTermsModal });
        }
    }

    function closePolicyModal() {
        if (privacyTermsModal) {
            privacyTermsModal.classList.add('hidden');
        }
    }

    // Modal triggers from footer
    if (openPrivacyBtn) openPrivacyBtn.addEventListener('click', () => openPolicyModal('privacy'));
    if (legalPrivacyBtn) legalPrivacyBtn.addEventListener('click', () => openPolicyModal('privacy'));
    if (openTermsBtn) openTermsBtn.addEventListener('click', () => openPolicyModal('terms'));
    if (legalTermsBtn) legalTermsBtn.addEventListener('click', () => openPolicyModal('terms'));

    // Tab buttons inside modal
    if (tabPrivacyBtn) tabPrivacyBtn.addEventListener('click', () => switchPolicyTab('privacy'));
    if (tabTermsBtn) tabTermsBtn.addEventListener('click', () => switchPolicyTab('terms'));

    // Close actions
    if (closePolicyBtn) closePolicyBtn.addEventListener('click', closePolicyModal);
    if (agreePolicyBtn) agreePolicyBtn.addEventListener('click', () => {
        closePolicyModal();
        showToast('Privacy & Terms accepted', 'info');
    });

    if (privacyTermsModal) {
        privacyTermsModal.addEventListener('click', (e) => {
            if (e.target === privacyTermsModal) {
                closePolicyModal();
            }
        });
    }

    // Escape key closes open modals
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeModal();
            closePolicyModal();
        }
    });

    // Auto-populate and trigger extraction if navigated from ClipOwn Homepage (?url=...)
    try {
        const params = new URLSearchParams(window.location.search);
        const passedUrl = (params.get('url') || '').trim();
        if (passedUrl && videoUrlInput && fetchBtn) {
            videoUrlInput.value = passedUrl;
            if (clearBtn) clearBtn.classList.remove('hidden');
            setTimeout(() => {
                fetchBtn.click();
            }, 120);
        }
    } catch (_) {}
});
