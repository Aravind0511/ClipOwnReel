/**
 * ClipOwn Reusable PDF.js Preview, Thumbnail Grid, Signature Pad & Interactive Canvas
 */
(function (global) {
    'use strict';

    const PDFJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    let pdfjsPromise = null;

    function loadPdfJs() {
        if (global.pdfjsLib) return Promise.resolve(global.pdfjsLib);
        if (pdfjsPromise) return pdfjsPromise;
        pdfjsPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = PDFJS_CDN;
            s.onload = () => {
                if (global.pdfjsLib) {
                    global.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
                    resolve(global.pdfjsLib);
                } else {
                    reject(new Error('PDF.js failed to initialize.'));
                }
            };
            s.onerror = () => reject(new Error('Unable to load PDF.js renderer.'));
            document.head.appendChild(s);
        });
        return pdfjsPromise;
    }

    async function openPdfDocument(file) {
        const pdfjs = await loadPdfJs();
        const buf = await file.arrayBuffer();
        return pdfjs.getDocument({ data: buf }).promise;
    }

    async function renderPageToCanvas(pdfDoc, pageNum, canvas, targetWidth = 220) {
        const page = await pdfDoc.getPage(pageNum);
        const vp1 = page.getViewport({ scale: 1 });
        const scale = targetWidth / vp1.width;
        const viewport = page.getViewport({ scale });
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');
        await page.render({ canvasContext: ctx, viewport }).promise;
        return { pageWidthPt: vp1.width, pageHeightPt: vp1.height, scale };
    }

    async function extractPageTextItems(pdfDoc, pageNum) {
        const pdfjs = await loadPdfJs();
        const page = await pdfDoc.getPage(pageNum);
        const vp1 = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const items = [];
        for (const item of content.items || []) {
            if (!item.str || !item.str.trim()) continue;
            const tx = pdfjs.Util.transform(vp1.transform, item.transform);
            const fontSize = Math.max(6, Math.hypot(tx[0], tx[1]) || item.height || 12);
            const x = tx[4];
            const y = tx[5];
            const width = Math.max(8, item.width || (item.str.length * fontSize * 0.5));
            const height = Math.max(fontSize * 1.15, item.height || fontSize);
            items.push({
                str: item.str,
                x,
                y,
                fontSize,
                x1: x - 1,
                y1: y - fontSize * 0.88,
                x2: x + width + 2,
                y2: y + fontSize * 0.25,
                width,
                height,
            });
        }
        return items;
    }

    global.ClipOwnPDFPreview = Object.freeze({
        loadPdfJs,
        openPdfDocument,
        renderPageToCanvas,
        extractPageTextItems,
    });
})(window);
