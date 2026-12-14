/**
 * ClipOwn Shared Navigation & Products Dropdown Controller
 * State-aware active route highlighting, accessible keyboard & mobile menu behavior.
 */
(function () {
    'use strict';

    function normalizePath(pathname) {
        const p = String(pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
        if (p.endsWith('.html')) {
            const stripped = p.slice(0, -5);
            return stripped === '/index' ? '/' : stripped;
        }
        return p;
    }

    function initSharedNav() {
        const navList = document.getElementById('coNavList');
        const mobileToggle = document.getElementById('coMobileToggle');
        const productsTrigger = document.getElementById('coProductsTrigger');
        const productsMenu = document.getElementById('coProductsMenu');

        if (!navList) return;

        // 1. State-aware current-page highlighting
        const currentPath = normalizePath(window.location.pathname);
        const navLinks = document.querySelectorAll('.co-nav-link[data-route], .co-product-item[data-route]');
        let productRouteActive = false;

        navLinks.forEach((el) => {
            const route = normalizePath(el.getAttribute('data-route'));
            if (route === currentPath) {
                el.setAttribute('aria-current', 'page');
                el.classList.add('is-active');
                if (el.classList.contains('co-product-item')) {
                    productRouteActive = true;
                }
            } else {
                el.removeAttribute('aria-current');
                el.classList.remove('is-active');
            }
        });

        if (productsTrigger && productRouteActive) {
            productsTrigger.classList.add('is-active');
        }

        // 2. Products dropdown toggle
        function setDropdownOpen(open) {
            if (!productsTrigger || !productsMenu) return;
            productsTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
            productsMenu.hidden = !open;
        }

        if (productsTrigger && productsMenu) {
            productsTrigger.addEventListener('click', (e) => {
                e.stopPropagation();
                const isOpen = productsTrigger.getAttribute('aria-expanded') === 'true';
                setDropdownOpen(!isOpen);
            });

            document.addEventListener('click', (e) => {
                if (!productsMenu.hidden && !productsMenu.contains(e.target) && !productsTrigger.contains(e.target)) {
                    setDropdownOpen(false);
                }
            });
        }

        // 3. Mobile menu toggle
        function setMobileMenuOpen(open) {
            if (!mobileToggle) return;
            mobileToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            navList.classList.toggle('is-collapsed', !open);
        }

        if (mobileToggle) {
            // Start collapsed on narrow viewports
            setMobileMenuOpen(false);
            mobileToggle.addEventListener('click', () => {
                const isOpen = mobileToggle.getAttribute('aria-expanded') === 'true';
                setMobileMenuOpen(!isOpen);
            });
        }

        // 4. Escape key closes dropdown or mobile menu and restores focus
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            if (productsMenu && !productsMenu.hidden) {
                setDropdownOpen(false);
                if (productsTrigger) productsTrigger.focus();
                return;
            }
            if (mobileToggle && mobileToggle.getAttribute('aria-expanded') === 'true') {
                setMobileMenuOpen(false);
                mobileToggle.focus();
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSharedNav);
    } else {
        initSharedNav();
    }
})();
