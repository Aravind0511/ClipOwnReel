/**
 * ClipOwn PDF Navigation & Mega-Popover Controller
 * Provides quick-access PDF tool switching and a searchable "All PDF Tools"
 * mega-popover across /pdf and all /pdf/<slug> tool pages.
 */
(function () {
    'use strict';

    // Conditionally load Popover API polyfill only when native support is missing
    if (typeof HTMLElement !== 'undefined' && !Object.hasOwn(HTMLElement.prototype, 'popover')) {
        const script = document.createElement('script');
        script.src = 'https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js';
        script.defer = true;
        document.head.appendChild(script);
    }

    const CATEGORY_GROUPS = [
        {
            id: 'organize',
            title: 'Organize PDF',
            icon: 'layers',
            accent: 'org',
            match: (t) => t.category === 'organize',
        },
        {
            id: 'edit',
            title: 'Edit & Sign',
            icon: 'edit-3',
            accent: 'edit',
            match: (t) => t.category === 'edit',
        },
        {
            id: 'core-power',
            title: 'Optimize, Security & OCR',
            icon: 'shield-check',
            accent: 'sec',
            match: (t) => t.category === 'optimize' || t.category === 'security' || t.category === 'intelligence',
        },
        {
            id: 'to-pdf',
            title: 'Convert to PDF',
            icon: 'file-plus',
            accent: 'word',
            match: (t) => t.category === 'to-pdf',
        },
        {
            id: 'from-pdf',
            title: 'Convert from PDF',
            icon: 'file-output',
            accent: 'ppt',
            match: (t) => t.category === 'from-pdf',
        },
    ];

    function getCurrentSlug() {
        const bodySlug = document.body ? document.body.getAttribute('data-pdf-tool') : '';
        if (bodySlug) return bodySlug.trim().toLowerCase();
        const m = window.location.pathname.match(/\/pdf\/([^/?#]+?)(?:\.html)?$/i);
        return m ? m[1].toLowerCase() : '';
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function buildToolItemHtml(tool, currentSlug) {
        const isCurrent = tool.slug === currentSlug;
        const currentAttr = isCurrent ? ' aria-current="page"' : '';
        const activeClass = isCurrent ? ' is-current' : '';
        return `
            <a href="/pdf/${escapeHtml(tool.slug)}"
               class="pdf-mega-item${activeClass}"
               data-search="${escapeHtml((tool.title + ' ' + tool.description + ' ' + tool.slug).toLowerCase())}"${currentAttr}>
                <span class="pdf-mega-icon" data-color="${escapeHtml(tool.color || 'org')}" aria-hidden="true">
                    <i data-lucide="${escapeHtml(tool.icon || 'file-text')}"></i>
                </span>
                <span class="pdf-mega-label">${escapeHtml(tool.title)}</span>
            </a>
        `;
    }

    function populateAllToolsMenu(menuEl, toolsList, currentSlug) {
        const bodyEl = menuEl.querySelector('#coPdfMegaBody');
        const countEl = menuEl.querySelector('#coPdfMegaCount');
        if (!bodyEl) return;

        if (countEl) {
            countEl.textContent = `${toolsList.length} Tools`;
        }

        const sectionsHtml = CATEGORY_GROUPS.map((group) => {
            const items = toolsList.filter(group.match);
            if (!items.length) return '';
            return `
                <section class="pdf-mega-col" data-group="${escapeHtml(group.id)}">
                    <h3 class="pdf-mega-col-title">
                        <span class="pdf-mega-col-dot" data-color="${escapeHtml(group.accent)}" aria-hidden="true"></span>
                        <span>${escapeHtml(group.title)}</span>
                    </h3>
                    <div class="pdf-mega-list">
                        ${items.map((t) => buildToolItemHtml(t, currentSlug)).join('')}
                    </div>
                </section>
            `;
        }).join('');

        bodyEl.innerHTML = sectionsHtml;
    }

    function populateConvertMenu(menuEl, toolsList, currentSlug) {
        const toPdf = toolsList.filter((t) => t.category === 'to-pdf');
        const fromPdf = toolsList.filter((t) => t.category === 'from-pdf');
        menuEl.innerHTML = `
            <div class="pdf-convert-grid">
                <section class="pdf-mega-col">
                    <h3 class="pdf-mega-col-title">
                        <span class="pdf-mega-col-dot" data-color="word" aria-hidden="true"></span>
                        <span>Convert to PDF</span>
                    </h3>
                    <div class="pdf-mega-list">
                        ${toPdf.map((t) => buildToolItemHtml(t, currentSlug)).join('')}
                    </div>
                </section>
                <section class="pdf-mega-col">
                    <h3 class="pdf-mega-col-title">
                        <span class="pdf-mega-col-dot" data-color="ppt" aria-hidden="true"></span>
                        <span>Convert from PDF</span>
                    </h3>
                    <div class="pdf-mega-list">
                        ${fromPdf.map((t) => buildToolItemHtml(t, currentSlug)).join('')}
                    </div>
                </section>
            </div>
        `;
    }

    function positionPopoverFallback(trigger, popover, alignCenter) {
        if (!trigger || !popover) return;
        const tRect = trigger.getBoundingClientRect();
        const pRect = popover.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const margin = 12;

        let top = tRect.bottom + 8;
        if (top + pRect.height > vh - margin && tRect.top - pRect.height - 8 >= margin) {
            top = tRect.top - pRect.height - 8;
        }
        top = Math.max(margin, Math.min(top, vh - pRect.height - margin));

        let left;
        if (alignCenter) {
            left = (vw - pRect.width) / 2;
        } else {
            left = tRect.left;
        }
        left = Math.max(margin, Math.min(left, vw - pRect.width - margin));

        popover.style.top = `${Math.round(top)}px`;
        popover.style.left = `${Math.round(left)}px`;
    }

    function wirePopover(triggerId, menuId, options = {}) {
        const trigger = document.getElementById(triggerId);
        const menu = document.getElementById(menuId);
        if (!trigger || !menu) return;

        const supportsAnchor = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('position-area', 'block-end');

        menu.addEventListener('toggle', (event) => {
            const isOpen = event.newState === 'open';
            trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
            trigger.classList.toggle('is-open', isOpen);

            if (isOpen && !supportsAnchor) {
                requestAnimationFrame(() => {
                    positionPopoverFallback(trigger, menu, Boolean(options.alignCenter));
                });
            }

            if (isOpen && typeof options.onOpen === 'function') {
                options.onOpen();
            }
        });
    }

    function initSearchFilter(menuEl) {
        const input = menuEl.querySelector('#coPdfToolSearch');
        const clearBtn = menuEl.querySelector('#coPdfToolSearchClear');
        const emptyEl = menuEl.querySelector('#coPdfMegaEmpty');
        if (!input) return;

        function applyFilter() {
            const q = input.value.trim().toLowerCase();
            if (clearBtn) clearBtn.hidden = !q;

            let visibleCount = 0;
            const cols = menuEl.querySelectorAll('.pdf-mega-col');
            cols.forEach((col) => {
                let colVisible = 0;
                col.querySelectorAll('.pdf-mega-item').forEach((item) => {
                    const hay = item.getAttribute('data-search') || '';
                    const match = !q || hay.includes(q);
                    item.hidden = !match;
                    if (match) {
                        colVisible += 1;
                        visibleCount += 1;
                    }
                });
                col.hidden = colVisible === 0;
            });

            if (emptyEl) {
                emptyEl.hidden = visibleCount > 0;
            }
        }

        input.addEventListener('input', applyFilter);
        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                input.value = '';
                applyFilter();
                input.focus();
            });
        }
    }

    function markActiveQuickLinks(currentSlug) {
        if (!currentSlug) return;
        document.querySelectorAll('.pdf-quick-link[data-tool-slug]').forEach((link) => {
            const slug = link.getAttribute('data-tool-slug');
            if (slug === currentSlug) {
                link.setAttribute('aria-current', 'page');
                link.classList.add('is-active');
            } else {
                link.removeAttribute('aria-current');
                link.classList.remove('is-active');
            }
        });

        const tools = window.ClipOwnPDFTools || {};
        const activeTool = tools[currentSlug];
        const convertTrigger = document.getElementById('coPdfConvertTrigger');
        if (convertTrigger && activeTool && (activeTool.category === 'to-pdf' || activeTool.category === 'from-pdf')) {
            convertTrigger.classList.add('is-active');
        }
    }

    function initPdfNav() {
        const toolsObj = window.ClipOwnPDFTools || {};
        const toolsList = Object.values(toolsObj);
        if (!toolsList.length) return;

        const currentSlug = getCurrentSlug();
        const allToolsMenu = document.getElementById('coPdfAllToolsMenu');
        const convertMenu = document.getElementById('coPdfConvertMenu');

        if (allToolsMenu) {
            populateAllToolsMenu(allToolsMenu, toolsList, currentSlug);
            initSearchFilter(allToolsMenu);
            wirePopover('coPdfAllToolsTrigger', 'coPdfAllToolsMenu', {
                alignCenter: true,
                onOpen: () => {
                    const searchInput = allToolsMenu.querySelector('#coPdfToolSearch');
                    if (searchInput && window.matchMedia('(hover: hover)').matches) {
                        requestAnimationFrame(() => searchInput.focus());
                    }
                },
            });
        }

        if (convertMenu) {
            populateConvertMenu(convertMenu, toolsList, currentSlug);
            wirePopover('coPdfConvertTrigger', 'coPdfConvertMenu', {
                alignCenter: false,
            });
        }

        markActiveQuickLinks(currentSlug);

        if (window.lucide) {
            window.lucide.createIcons();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initPdfNav);
    } else {
        initPdfNav();
    }
})();
