/**
 * ClipOwn Homepage Controller
 * Handles automatic URL detection, example chips, clipboard paste, and Launch routing.
 */
(function () {
    'use strict';

    document.addEventListener('DOMContentLoaded', () => {
        if (window.lucide) {
            window.lucide.createIcons();
        }

        const form = document.getElementById('homeLaunchForm');
        const input = document.getElementById('homeLaunchInput');
        const pasteBtn = document.getElementById('homePasteBtn');
        const clearBtn = document.getElementById('homeClearBtn');
        const launchBtn = document.getElementById('homeLaunchBtn');
        const detectionBar = document.getElementById('homeDetectionBar');
        const detectionText = document.getElementById('homeDetectionText');
        const detectionRoute = document.getElementById('homeDetectionRoute');
        const exampleChips = document.querySelectorAll('.example-chip[data-sample]');

        const detector = window.ClipOwnURLDetector;
        if (!form || !input || !detector) return;

        let lastDetection = null;

        function updateDetectionUI() {
            const val = input.value.trim();
            if (clearBtn) {
                clearBtn.hidden = !val;
            }

            if (!val) {
                lastDetection = null;
                if (detectionBar) detectionBar.hidden = true;
                return;
            }

            const result = detector.detect(val);
            lastDetection = result;

            if (!detectionBar || !detectionText || !detectionRoute) return;

            detectionBar.hidden = false;
            detectionBar.classList.remove('is-valid', 'is-search', 'is-error');

            if (result.valid && result.isSearch) {
                detectionBar.classList.add('is-search');
                detectionText.textContent = `Search phrase detected — open in ClipOwn Music`;
                detectionRoute.textContent = `→ ${result.route}`;
            } else if (result.valid) {
                detectionBar.classList.add('is-valid');
                detectionText.textContent = `${result.label} detected`;
                detectionRoute.textContent = `→ ${result.route}`;
            } else {
                detectionBar.classList.add('is-error');
                detectionText.textContent = result.error || 'Unsupported link';
                detectionRoute.textContent = '';
            }
        }

        function handleLaunch() {
            const val = input.value.trim();
            const result = detector.detect(val);
            lastDetection = result;
            updateDetectionUI();

            if (!result.valid) {
                input.focus();
                return;
            }

            const targetUrl = detector.buildTargetUrl(result);
            if (targetUrl) {
                window.location.href = targetUrl;
            }
        }

        input.addEventListener('input', updateDetectionUI);

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            handleLaunch();
        });

        if (launchBtn) {
            launchBtn.addEventListener('click', (e) => {
                e.preventDefault();
                handleLaunch();
            });
        }

        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                input.value = '';
                updateDetectionUI();
                input.focus();
            });
        }

        if (pasteBtn) {
            pasteBtn.addEventListener('click', async () => {
                try {
                    const clip = await navigator.clipboard.readText();
                    if (clip) {
                        input.value = clip.trim();
                        updateDetectionUI();
                    }
                } catch (_) {
                    input.focus();
                }
            });
        }

        exampleChips.forEach((chip) => {
            chip.addEventListener('click', () => {
                const sample = chip.getAttribute('data-sample') || '';
                input.value = sample;
                updateDetectionUI();
                input.focus();
            });
        });
    });
})();
