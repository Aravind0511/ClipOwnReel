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

    global.ClipOwnPDFPreview = Object.freeze({
        loadPdfJs,
        openPdfDocument,
        renderPageToCanvas,
    });
})(window);
