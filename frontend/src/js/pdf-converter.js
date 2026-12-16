/**
 * ClipOwn PDF Tools — Unified Client Controller
 * Supports all 18 PDF operations (/api/pdf/*) and 15 conversions (/api/convert/*).
 */
(function () {
    'use strict';

    const MAX_BYTES = 50 * 1024 * 1024;

    function getApiBase() {
        const cfg = window.__CLIPOWN_CONFIG__ || {};
        return String(cfg.PDF_API_BASE_URL || cfg.API_BASE_URL || '').replace(/\/+$/, '');
    }

    function formatBytes(bytes) {
        if (!bytes) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB'];
        const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
        return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
    }

    let pdfLibPromise = null;
    function loadPdfLib() {
        if (window.PDFLib) return Promise.resolve(window.PDFLib);
        if (pdfLibPromise) return pdfLibPromise;
        pdfLibPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js';
            s.onload = () => (window.PDFLib ? resolve(window.PDFLib) : reject(new Error('pdf-lib failed to load.')));
            s.onerror = () => reject(new Error('Unable to load PDF editor library.'));
            document.head.appendChild(s);
        });
        return pdfLibPromise;
    }

    function hexToRgbTuple(hex) {
        const clean = String(hex || '#111827').replace('#', '');
        const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
        const n = parseInt(full, 16);
        return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }

    async function applyReplaceTextClientSide(file, replaceOps) {
        const PDFLib = await loadPdfLib();
        const buf = await file.arrayBuffer();
        const pdfDoc = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
        const helv = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);
        const pages = pdfDoc.getPages();

        for (const op of replaceOps) {
            const pageIdx = Math.max(0, Math.min(pages.length - 1, (Number(op.page) || 1) - 1));
            const page = pages[pageIdx];
            if (!page) continue;
            const { height } = page.getSize();
            const rectW = Math.max(6, (Number(op.x2) || 0) - (Number(op.x1) || 0));
            const rectH = Math.max(6, (Number(op.y2) || 0) - (Number(op.y1) || 0));
            const rectY = height - (Number(op.y2) || 0);
            const [br, bg, bb] = hexToRgbTuple(op.bg_color || '#ffffff');
            page.drawRectangle({
                x: Number(op.x1) || 0,
                y: rectY,
                width: rectW,
                height: rectH,
                color: PDFLib.rgb(br, bg, bb),
            });
            const newText = String(op.text || '').trim();
            if (newText) {
                const [tr, tg, tb] = hexToRgbTuple(op.color || '#111827');
                const safeText = newText.replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
                page.drawText(safeText, {
                    x: Number(op.x) || Number(op.x1) || 0,
                    y: height - (Number(op.y) || Number(op.y2) || 0),
                    size: Math.max(6, Math.min(96, Number(op.font_size) || 12)),
                    font: helv,
                    color: PDFLib.rgb(tr, tg, tb),
                });
            }
        }

        const savedBytes = await pdfDoc.save({ useObjectStreams: false });
        return new File([savedBytes], file.name, { type: 'application/pdf' });
    }

    async function mergePdfsClientSide(files) {
        const PDFLib = await loadPdfLib();
        const mergedPdf = await PDFLib.PDFDocument.create();
        for (const f of files) {
            const buf = await f.arrayBuffer();
            const srcDoc = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
            const copiedPages = await mergedPdf.copyPages(srcDoc, srcDoc.getPageIndices());
            copiedPages.forEach((p) => mergedPdf.addPage(p));
        }
        const savedBytes = await mergedPdf.save({ useObjectStreams: false });
        const stem = (files[0]?.name || 'merged').replace(/\.pdf$/i, '');
        return new File([savedBytes], `${stem}_merged.pdf`, { type: 'application/pdf' });
    }

    document.addEventListener('DOMContentLoaded', () => {
        if (window.lucide) window.lucide.createIcons();

        const slug = document.body.getAttribute('data-pdf-tool');
        const tools = window.ClipOwnPDFTools || {};
        const tool = tools[slug];
        if (!tool) return;

        const dropzone = document.getElementById('pdfDropzone');
        const fileInput = document.getElementById('pdfFileInput');
        const browseBtn = document.getElementById('pdfBrowseBtn');
        const splitLayout = document.getElementById('pdfSplitLayout');
        const previewCol = document.getElementById('pdfPreviewCol');
        const fileCountEl = document.getElementById('pdfFileCount');
        const fileListEl = document.getElementById('pdfFileList');
        const clearAllBtn = document.getElementById('pdfClearAllBtn');
        const settingsPanel = document.getElementById('pdfSettingsPanel');
        const interactivePanel = document.getElementById('pdfInteractivePanel');
        const convertBtn = document.getElementById('pdfConvertBtn');
        const actionLabel = document.getElementById('pdfActionLabel');
        const progressBox = document.getElementById('pdfProgressBox');
        const progressStage = document.getElementById('pdfProgressStage');
        const progressFill = document.getElementById('pdfProgressFill');
        const cancelBtn = document.getElementById('pdfCancelBtn');
        const resultBox = document.getElementById('pdfResultBox');
        const resultName = document.getElementById('pdfResultName');
        const resultSize = document.getElementById('pdfResultSize');
        const statsContainer = document.getElementById('pdfStatsContainer');
        const downloadBtn = document.getElementById('pdfDownloadBtn');
        const previewResultBtn = document.getElementById('pdfPreviewResultBtn');
        const resultPreviewPanel = document.getElementById('pdfResultPreviewPanel');
        const resultPreviewTitle = document.getElementById('pdfResultPreviewTitle');
        const resultPreviewControls = document.getElementById('pdfResultPreviewControls');
        const resultPreviewBody = document.getElementById('pdfResultPreviewBody');
        const resultPreviewClose = document.getElementById('pdfResultPreviewClose');
        const convertAnotherBtn = document.getElementById('pdfConvertAnotherBtn');
        const errorBox = document.getElementById('pdfErrorBox');

        if (actionLabel) {
            actionLabel.textContent = tool.apiType === 'convert' ? 'Convert Now' : tool.title;
        }

        let selectedFiles = [];
        let activeJobId = null;
        let pollTimer = null;
        let isProcessing = false;

        // Interactive PDF state
        let pdfDoc = null;
        let pageItems = []; // [{ page: 1, rotate: 0, selected: false }]
        let currentPage = 1;
        let viewerZoom = 1.15;
        let viewerScale = 1;
        let editorOps = [];
        let redoOps = [];
        let activeDrawTool = 'text';
        let extraUploadFile = null; // image for add-images or sign-pdf
        let uploadedSigImg = null;
        let sigPadCanvas = null;
        let sigHasInk = false;
        let latestResultUrl = '';
        let latestResultName = '';
        let previewPdfDoc = null;
        let previewPage = 1;
        let previewZoom = 1;

        if (fileInput) {
            fileInput.accept = tool.accept;
            fileInput.multiple = Boolean(tool.multiple);
        }

        function showError(msg) {
            if (!errorBox) return;
            errorBox.hidden = !msg;
            errorBox.textContent = msg || '';
        }

        function updateCompressSizeDisplay() {
            const rangeEl = document.getElementById('optCompressRange');
            const levelEl = document.getElementById('optLevel');
            const badgeEl = document.getElementById('optCompressBadge');
            const estEl = document.getElementById('optCompressEstimate');
            if (!rangeEl || !levelEl) return;

            const pct = Number(rangeEl.value || 55);
            let level = 'recommended';
            let label = 'Recommended';
            if (pct <= 35) {
                level = 'low';
                label = 'Low (High Quality)';
            } else if (pct >= 70) {
                level = 'high';
                label = 'High (Smallest Size)';
            }
            levelEl.value = level;
            if (badgeEl) badgeEl.textContent = `${pct}% — ${label}`;

            if (estEl) {
                const origFile = selectedFiles[0];
                if (!origFile) {
                    estEl.innerHTML = '<span>Select a PDF file to preview estimated output size</span>';
                } else {
                    const estBytes = Math.max(1024, Math.round(origFile.size * (1 - pct / 100)));
                    estEl.innerHTML = `
                        <span>Original: <strong>${formatBytes(origFile.size)}</strong></span>
                        <span>Estimated PDF Size: <strong>~${formatBytes(estBytes)}</strong> (${pct}% smaller)</span>
                    `;
                }
            }
        }

        let tesseractPromise = null;
        function loadTesseract() {
            if (window.Tesseract) return Promise.resolve(window.Tesseract);
            if (tesseractPromise) return tesseractPromise;
            tesseractPromise = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
                s.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('Tesseract.js failed to load.')));
                s.onerror = () => reject(new Error('Unable to load OCR engine.'));
                document.head.appendChild(s);
            });
            return tesseractPromise;
        }

        async function extractOcrTextClientSide(file, lang) {
            const doc = await window.ClipOwnPDFPreview.openPdfDocument(file);
            const total = doc.numPages;
            const chunks = [];
            let tesseractWorker = null;

            for (let p = 1; p <= total; p++) {
                if (progressStage) progressStage.textContent = `Extracting text from page ${p} of ${total}...`;
                if (progressFill) progressFill.style.inlineSize = `${Math.min(92, Math.round((p / total) * 85))}%`;

                const page = await doc.getPage(p);
                const content = await page.getTextContent();
                const pageText = (content.items || []).map((it) => it.str || '').join(' ').replace(/\s+/g, ' ').trim();

                if (pageText.length >= 10) {
                    chunks.push(`--- Page ${p} ---\n${pageText}`);
                } else {
                    if (progressStage) progressStage.textContent = `Running OCR scan on page ${p} of ${total}...`;
                    const tmpCanvas = document.createElement('canvas');
                    await window.ClipOwnPDFPreview.renderPageToCanvas(doc, p, tmpCanvas, 1200);
                    const Tesseract = await loadTesseract();
                    if (!tesseractWorker) {
                        tesseractWorker = await Tesseract.createWorker(lang || 'eng');
                    }
                    const { data } = await tesseractWorker.recognize(tmpCanvas);
                    const scanned = (data && data.text ? data.text : '').trim();
                    chunks.push(`--- Page ${p} (OCR) ---\n${scanned || '[No text detected on this page]'}`);
                }
            }

            if (tesseractWorker) {
                try { await tesseractWorker.terminate(); } catch (_) {}
            }
            return chunks.join('\n\n');
        }

        function renderOcrOutputPanel(extractedText, baseFilename) {
            if (!statsContainer) return;
            const safeText = String(extractedText || '').trim();
            statsContainer.innerHTML = `
                <div class="pdf-ocr-box">
                    <div class="pdf-ocr-header">
                        <strong>Extracted Text (${safeText.length} characters)</strong>
                        <div class="pdf-ocr-actions">
                            <button type="button" id="pdfOcrCopyBtn" class="pdf-btn-ghost">Copy Text</button>
                            <button type="button" id="pdfOcrTxtBtn" class="pdf-btn-ghost">Download .TXT</button>
                        </div>
                    </div>
                    <textarea id="pdfOcrOutput" class="pdf-ocr-textarea" readonly>${safeText.replace(/</g, '&lt;')}</textarea>
                </div>
            `;
            const copyBtn = document.getElementById('pdfOcrCopyBtn');
            const txtBtn = document.getElementById('pdfOcrTxtBtn');
            if (copyBtn) {
                copyBtn.addEventListener('click', async () => {
                    try {
                        await navigator.clipboard.writeText(safeText);
                        copyBtn.textContent = 'Copied!';
                        setTimeout(() => { copyBtn.textContent = 'Copy Text'; }, 1600);
                    } catch (_) {}
                });
            }
            if (txtBtn) {
                txtBtn.addEventListener('click', () => {
                    const blob = new Blob([safeText], { type: 'text/plain;charset=utf-8' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = `${(baseFilename || 'ocr_output').replace(/\.pdf$/i, '')}_extracted.txt`;
                    a.click();
                });
            }
        }

        async function renderPreviewPage() {
            if (!previewPdfDoc || !resultPreviewBody) return;
            const totalPages = previewPdfDoc.numPages;
            resultPreviewBody.innerHTML = '<div id="pdfPreviewScrollStack" class="pdf-preview-scroll-stack"></div>';
            const stack = document.getElementById('pdfPreviewScrollStack');
            if (!stack) return;

            if (resultPreviewControls) {
                resultPreviewControls.innerHTML = `
                    <span class="pdf-page-badge">${totalPages} ${totalPages === 1 ? 'Page' : 'Pages'}</span>
                    <button type="button" id="rpZoomOut" class="pdf-tool-btn">-</button>
                    <span class="pdf-zoom-badge">${Math.round(previewZoom * 100)}%</span>
                    <button type="button" id="rpZoomIn" class="pdf-tool-btn">+</button>
                `;
                const ziBtn = document.getElementById('rpZoomIn');
                const zoBtn = document.getElementById('rpZoomOut');
                if (zoBtn) zoBtn.addEventListener('click', () => { previewZoom = Math.max(0.6, +(previewZoom - 0.15).toFixed(2)); renderPreviewPage(); });
                if (ziBtn) ziBtn.addEventListener('click', () => { previewZoom = Math.min(2.0, +(previewZoom + 0.15).toFixed(2)); renderPreviewPage(); });
            }

            const targetW = Math.round(680 * previewZoom);
            for (let p = 1; p <= totalPages; p++) {
                const wrap = document.createElement('div');
                wrap.className = 'pdf-preview-canvas-wrap';
                const label = document.createElement('div');
                label.className = 'pdf-preview-page-label';
                label.textContent = `Page ${p} of ${totalPages}`;
                const canvas = document.createElement('canvas');
                wrap.appendChild(label);
                wrap.appendChild(canvas);
                stack.appendChild(wrap);
                await window.ClipOwnPDFPreview.renderPageToCanvas(previewPdfDoc, p, canvas, targetW);
            }
        }

        async function openResultPreview() {
            if (!latestResultUrl || !resultPreviewPanel || !resultPreviewBody) return;
            resultPreviewPanel.hidden = false;
            if (resultPreviewTitle) resultPreviewTitle.textContent = `Preview: ${latestResultName}`;
            if (resultPreviewControls) resultPreviewControls.innerHTML = '';
            resultPreviewBody.innerHTML = '<p class="pdf-preview-loading">Loading preview...</p>';

            const lower = (latestResultName || '').toLowerCase();
            try {
                if (lower.endsWith('.pdf')) {
                    const resp = await fetch(latestResultUrl);
                    const buf = await resp.arrayBuffer();
                    const pdfjs = await window.ClipOwnPDFPreview.loadPdfJs();
                    previewPdfDoc = await pdfjs.getDocument({ data: buf }).promise;
                    previewPage = 1;
                    previewZoom = 1;
                    await renderPreviewPage();
                } else if (/\.(png|jpg|jpeg|webp)$/.test(lower)) {
                    resultPreviewBody.innerHTML = `<img src="${latestResultUrl}" alt="${latestResultName}" class="pdf-result-preview-img">`;
                } else if (lower.endsWith('.txt')) {
                    const resp = await fetch(latestResultUrl);
                    const txt = await resp.text();
                    resultPreviewBody.innerHTML = `<pre class="pdf-result-preview-text"></pre>`;
                    const pre = resultPreviewBody.querySelector('pre');
                    if (pre) pre.textContent = txt;
                } else {
                    resultPreviewBody.innerHTML = `<p class="pdf-preview-note">Preview is available for PDF, image, and text files. Click <strong>Download File</strong> above to open <strong>${latestResultName}</strong>.</p>`;
                }
            } catch (e) {
                resultPreviewBody.innerHTML = `<p class="pdf-preview-note">Unable to render preview (${e.message || 'error'}). You can still download the file above.</p>`;
            }
        }

        if (previewResultBtn) {
            previewResultBtn.addEventListener('click', () => {
                if (resultPreviewPanel && !resultPreviewPanel.hidden) {
                    resultPreviewPanel.hidden = true;
                } else {
                    openResultPreview();
                }
            });
        }
        if (resultPreviewClose) {
            resultPreviewClose.addEventListener('click', () => {
                if (resultPreviewPanel) resultPreviewPanel.hidden = true;
            });
        }

        function setResultReady({ url, filename, size, statsHtml, ocrText }) {
            isProcessing = false;
            if (progressBox) progressBox.hidden = true;
            if (resultBox) resultBox.hidden = false;
            if (resultPreviewPanel) resultPreviewPanel.hidden = true;
            latestResultUrl = url;
            latestResultName = filename || 'output.pdf';
            if (resultName) resultName.textContent = latestResultName;
            if (resultSize) resultSize.textContent = formatBytes(size || 0);
            if (downloadBtn) {
                downloadBtn.href = latestResultUrl;
                downloadBtn.download = latestResultName;
            }
            if (previewResultBtn) previewResultBtn.hidden = false;
            if (ocrText !== undefined) {
                renderOcrOutputPanel(ocrText, latestResultName);
            } else if (statsContainer) {
                statsContainer.innerHTML = statsHtml || '';
            }
            if (window.lucide) window.lucide.createIcons();
            renderFiles();
        }

        function renderSettings() {
            if (!settingsPanel) return;
            const ui = tool.uiType || tool.settingsType;

            if (ui === 'image-to-pdf') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optPageSize">Page Size</label><select id="optPageSize"><option value="a4" selected>A4</option><option value="a3">A3</option><option value="letter">Letter</option><option value="original">Original</option></select></div>
                    <div class="pdf-field"><label for="optOrientation">Orientation</label><select id="optOrientation"><option value="portrait" selected>Portrait</option><option value="landscape">Landscape</option></select></div>
                    <div class="pdf-field"><label for="optMargin">Margins</label><select id="optMargin"><option value="none">None</option><option value="small" selected>Small</option><option value="large">Large</option></select></div>
                    <div class="pdf-field"><label for="optFit">Fit Image to Page</label><select id="optFit"><option value="true" selected>Yes</option><option value="false">No</option></select></div>
                `;
            } else if (ui === 'pdf-to-image') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optDpi">Resolution (DPI)</label><select id="optDpi"><option value="100">100 DPI</option><option value="150" selected>150 DPI</option><option value="220">220 DPI</option><option value="300">300 DPI</option></select></div>
                    <div class="pdf-field"><label for="optQuality">Quality</label><select id="optQuality"><option value="75">75%</option><option value="85" selected>85%</option><option value="95">95%</option></select></div>
                    <div class="pdf-field"><label for="optPages">Pages</label><input type="text" id="optPages" value="all" placeholder="all or 1-3,5"></div>
                `;
            } else if (ui === 'split') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optSplitMode">Split Mode</label><select id="optSplitMode"><option value="every" selected>Split every page</option><option value="ranges">Custom page ranges</option></select></div>
                    <div class="pdf-field"><label for="optSplitRanges">Page Ranges (for Custom)</label><input type="text" id="optSplitRanges" placeholder="e.g. 1-2, 3-5"></div>
                `;
            } else if (ui === 'page-select') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optPages">Selected Pages (click thumbnails or type)</label><input type="text" id="optPages" value="1" placeholder="e.g. 1,3-5"></div>
                `;
            } else if (ui === 'rotate') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optAngle">Rotation Angle</label><select id="optAngle"><option value="90" selected>90° Clockwise</option><option value="180">180°</option><option value="270">270° (90° CCW)</option></select></div>
                    <div class="pdf-field"><label for="optPages">Apply to Pages</label><input type="text" id="optPages" value="all" placeholder="all or 1,2"></div>
                `;
            } else if (ui === 'compress') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field pdf-field-full">
                        <div class="pdf-compress-header">
                            <label for="optCompressRange">Compression Level</label>
                            <span id="optCompressBadge" class="pdf-compress-badge">55% — Recommended</span>
                        </div>
                        <input type="range" id="optCompressRange" class="pdf-range-slider" min="10" max="90" step="5" value="55">
                        <input type="hidden" id="optLevel" value="recommended">
                        <div class="pdf-compress-ticks">
                            <span>Low (High Quality)</span>
                            <span>Recommended</span>
                            <span>High (Smallest Size)</span>
                        </div>
                        <div id="optCompressEstimate" class="pdf-compress-estimate"></div>
                    </div>
                `;
                const rangeEl = document.getElementById('optCompressRange');
                if (rangeEl) {
                    rangeEl.addEventListener('input', updateCompressSizeDisplay);
                    updateCompressSizeDisplay();
                }
            } else if (ui === 'page-numbers') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optPos">Position</label><select id="optPos"><option value="bottom" selected>Bottom</option><option value="top">Top</option></select></div>
                    <div class="pdf-field"><label for="optAlign">Alignment</label><select id="optAlign"><option value="left">Left</option><option value="center" selected>Center</option><option value="right">Right</option></select></div>
                    <div class="pdf-field"><label for="optStartNum">Start Number</label><input type="number" id="optStartNum" value="1" min="1"></div>
                    <div class="pdf-field"><label for="optFmt">Format</label><select id="optFmt"><option value="{n}" selected>1, 2, 3...</option><option value="Page {n}">Page 1, Page 2...</option><option value="Page {n} of {total}">Page 1 of N</option></select></div>
                    <div class="pdf-field"><label for="optFontSize">Font Size</label><input type="number" id="optFontSize" value="11" min="6" max="48"></div>
                    <div class="pdf-field"><label for="optPages">Pages</label><input type="text" id="optPages" value="all"></div>
                `;
            } else if (ui === 'add-text') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optText">Text</label><input type="text" id="optText" placeholder="Enter text to add..."></div>
                    <div class="pdf-field"><label for="optFontSize">Font Size</label><input type="number" id="optFontSize" value="18" min="6" max="96"></div>
                    <div class="pdf-field"><label for="optColor">Color</label><input type="color" id="optColor" value="#111827"></div>
                    <div class="pdf-field"><label for="optPages">Page(s)</label><input type="text" id="optPages" value="1"></div>
                    <div class="pdf-field"><label for="optX">X (pt)</label><input type="number" id="optX" value="72"></div>
                    <div class="pdf-field"><label for="optY">Y (pt)</label><input type="number" id="optY" value="96"></div>
                `;
            } else if (ui === 'add-images') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optExtraImg">Image File (PNG/JPG/WEBP)</label><input type="file" id="optExtraImg" accept=".png,.jpg,.jpeg,.webp"></div>
                    <div class="pdf-field"><label for="optPages">Page(s)</label><input type="text" id="optPages" value="1"></div>
                    <div class="pdf-field"><label for="optX">X (pt)</label><input type="number" id="optX" value="72"></div>
                    <div class="pdf-field"><label for="optY">Y (pt)</label><input type="number" id="optY" value="72"></div>
                    <div class="pdf-field"><label for="optW">Width (pt)</label><input type="number" id="optW" value="200"></div>
                    <div class="pdf-field"><label for="optH">Height (pt)</label><input type="number" id="optH" value="150"></div>
                `;
                document.getElementById('optExtraImg').addEventListener('change', (e) => {
                    extraUploadFile = e.target.files[0] || null;
                });
            } else if (ui === 'crop') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optCropL">Left Margin (%)</label><input type="number" id="optCropL" value="5" min="0" max="45"></div>
                    <div class="pdf-field"><label for="optCropT">Top Margin (%)</label><input type="number" id="optCropT" value="5" min="0" max="45"></div>
                    <div class="pdf-field"><label for="optCropR">Right Margin (%)</label><input type="number" id="optCropR" value="5" min="0" max="45"></div>
                    <div class="pdf-field"><label for="optCropB">Bottom Margin (%)</label><input type="number" id="optCropB" value="5" min="0" max="45"></div>
                    <div class="pdf-field"><label for="optPages">Pages</label><input type="text" id="optPages" value="all"></div>
                `;
            } else if (ui === 'protect') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optPwd">Password</label><input type="password" id="optPwd" placeholder="Min 3 characters"></div>
                    <div class="pdf-field"><label for="optPwd2">Confirm Password</label><input type="password" id="optPwd2" placeholder="Re-enter password"></div>
                `;
            } else if (ui === 'ocr') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optOcrLang">OCR Language</label><select id="optOcrLang"><option value="eng" selected>English (eng)</option><option value="hin">Hindi (hin)</option><option value="tam">Tamil (tam)</option><option value="spa">Spanish (spa)</option><option value="fra">French (fra)</option><option value="deu">German (deu)</option></select></div>
                `;
            } else if (ui === 'sign') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field"><label for="optExtraImg">Or Upload Signature Image</label><input type="file" id="optExtraImg" accept=".png,.jpg,.jpeg"></div>
                    <div class="pdf-field"><label for="optPages">Page(s)</label><input type="text" id="optPages" value="1" placeholder="1 or all"></div>
                    <div class="pdf-field"><label for="optX">X (pt)</label><input type="number" id="optX" value="72"></div>
                    <div class="pdf-field"><label for="optY">Y (pt)</label><input type="number" id="optY" value="560"></div>
                    <div class="pdf-field"><label for="optSigW">Signature Width (pt)</label><input type="range" id="optSigW" class="pdf-range-slider" min="60" max="360" step="10" value="160"></div>
                `;
                document.getElementById('optExtraImg').addEventListener('change', (e) => {
                    extraUploadFile = e.target.files[0] || null;
                    uploadedSigImg = null;
                    if (extraUploadFile) {
                        const img = new Image();
                        img.onload = () => {
                            uploadedSigImg = img;
                            window.dispatchEvent(new CustomEvent('clipown-sig-updated'));
                        };
                        img.src = URL.createObjectURL(extraUploadFile);
                    } else {
                        window.dispatchEvent(new CustomEvent('clipown-sig-updated'));
                    }
                });
                ['optPages', 'optX', 'optY', 'optSigW'].forEach((id) => {
                    const el = document.getElementById(id);
                    if (el) el.addEventListener('input', () => window.dispatchEvent(new CustomEvent('clipown-sig-updated')));
                });
            } else {
                settingsPanel.hidden = true;
                settingsPanel.innerHTML = '';
            }
        }

        async function renderInteractiveWorkspace() {
            if (!interactivePanel || !selectedFiles.length) {
                if (interactivePanel) interactivePanel.hidden = true;
                return;
            }
            const ui = tool.uiType;
            const firstFile = selectedFiles[0];
            if (!firstFile.name.toLowerCase().endsWith('.pdf') || !window.ClipOwnPDFPreview) {
                interactivePanel.hidden = true;
                return;
            }

            try {
                pdfDoc = await window.ClipOwnPDFPreview.openPdfDocument(firstFile);
            } catch (_) {
                interactivePanel.hidden = true;
                return;
            }

            if (['split', 'page-select', 'organize-grid', 'reorder-grid', 'rotate'].includes(ui)) {
                interactivePanel.hidden = false;
                pageItems = Array.from({ length: pdfDoc.numPages }, (_, i) => ({
                    page: i + 1,
                    rotate: 0,
                    selected: false,
                }));
                await drawThumbnailGrid(ui);
            } else if (['canvas-editor', 'canvas-highlight', 'sign', 'add-text', 'add-images'].includes(ui)) {
                interactivePanel.hidden = false;
                currentPage = 1;
                editorOps = [];
                redoOps = [];
                activeDrawTool = ui === 'canvas-highlight' ? 'highlight' : (ui === 'canvas-editor' ? 'edit-text' : 'text');
                await drawInteractiveCanvas(ui);
            } else {
                interactivePanel.hidden = true;
            }
        }

        async function drawThumbnailGrid(ui) {
            interactivePanel.innerHTML = `
                <div class="pdf-preview-header">
                    <span>${pdfDoc.numPages} Page(s) — ${ui.includes('grid') ? 'Drag to reorder, rotate or delete' : 'Click pages to select'}</span>
                </div>
                <div id="pdfThumbGrid" class="pdf-thumb-grid"></div>
            `;
            const grid = document.getElementById('pdfThumbGrid');
            for (let idx = 0; idx < pageItems.length; idx++) {
                const item = pageItems[idx];
                const card = document.createElement('div');
                card.className = 'pdf-page-card' + (item.selected ? ' is-selected' : '');
                card.draggable = ui === 'organize-grid' || ui === 'reorder-grid';

                const canvas = document.createElement('canvas');
                card.appendChild(canvas);

                const ctrls = document.createElement('div');
                ctrls.className = 'pdf-page-controls';
                ctrls.innerHTML = `<span>Page ${item.page}</span>`;
                if (ui === 'organize-grid') {
                    const btns = document.createElement('div');
                    btns.innerHTML = `<button type="button" class="pdf-btn-ghost" data-rot="${idx}" title="Rotate 90°">↻</button> <button type="button" class="pdf-btn-ghost" data-del="${idx}" title="Delete">×</button>`;
                    ctrls.appendChild(btns);
                }
                card.appendChild(ctrls);

                if (ui === 'page-select') {
                    card.addEventListener('click', () => {
                        item.selected = !item.selected;
                        card.classList.toggle('is-selected', item.selected);
                        const chosen = pageItems.filter((p) => p.selected).map((p) => p.page);
                        const pagesInput = document.getElementById('optPages');
                        if (pagesInput && chosen.length) pagesInput.value = chosen.join(',');
                    });
                }

                if (card.draggable) {
                    card.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', String(idx)));
                    card.addEventListener('dragover', (e) => e.preventDefault());
                    card.addEventListener('drop', (e) => {
                        e.preventDefault();
                        const from = Number(e.dataTransfer.getData('text/plain'));
                        if (Number.isFinite(from) && from !== idx) {
                            const [moved] = pageItems.splice(from, 1);
                            pageItems.splice(idx, 0, moved);
                            drawThumbnailGrid(ui);
                        }
                    });
                }

                grid.appendChild(card);
                await window.ClipOwnPDFPreview.renderPageToCanvas(pdfDoc, item.page, canvas, 140);
                if (item.rotate) canvas.style.transform = `rotate(${item.rotate}deg)`;
            }

            grid.querySelectorAll('[data-rot]').forEach((b) => {
                b.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const i = Number(b.getAttribute('data-rot'));
                    pageItems[i].rotate = (pageItems[i].rotate + 90) % 360;
                    drawThumbnailGrid(ui);
                });
            });
            grid.querySelectorAll('[data-del]').forEach((b) => {
                b.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const i = Number(b.getAttribute('data-del'));
                    if (pageItems.length > 1) {
                        pageItems.splice(i, 1);
                        drawThumbnailGrid(ui);
                    }
                });
            });
        }

        async function drawInteractiveCanvas(ui) {
            const isSign = ui === 'sign';
            const isPlacement = ui === 'add-text' || ui === 'add-images' || isSign;
            const isEditor = ui === 'canvas-editor';
            if (!activeDrawTool) {
                activeDrawTool = ui === 'canvas-highlight' ? 'highlight' : (isEditor ? 'edit-text' : 'text');
            }

            const existingColor = (document.getElementById('edColor') || {}).value || (ui === 'canvas-highlight' ? '#fde047' : '#111827');
            const existingFontSize = (document.getElementById('edFontSize') || {}).value || '14';

            interactivePanel.innerHTML = `
                <div class="pdf-editor-toolbar">
                    <div class="pdf-toolbar-group" aria-label="Page and zoom controls">
                        <button type="button" id="edPrev" class="pdf-tool-btn" title="Previous page">
                            <i data-lucide="chevron-left" aria-hidden="true"></i>
                        </button>
                        <span id="edPageInfo" class="pdf-page-badge">Page ${currentPage} / ${pdfDoc.numPages}</span>
                        <button type="button" id="edNext" class="pdf-tool-btn" title="Next page">
                            <i data-lucide="chevron-right" aria-hidden="true"></i>
                        </button>
                        <span class="pdf-toolbar-sep" aria-hidden="true"></span>
                        <button type="button" id="edZoomOut" class="pdf-tool-btn" title="Zoom out">
                            <i data-lucide="zoom-out" aria-hidden="true"></i>
                        </button>
                        <span class="pdf-zoom-badge">${Math.round(viewerZoom * 100)}%</span>
                        <button type="button" id="edZoomIn" class="pdf-tool-btn" title="Zoom in">
                            <i data-lucide="zoom-in" aria-hidden="true"></i>
                        </button>
                    </div>
                    ${!isPlacement ? `
                        <div class="pdf-toolbar-group" aria-label="Editing tools">
                            ${isEditor ? `
                                <button type="button" class="pdf-tool-btn ${activeDrawTool === 'edit-text' ? 'is-active' : ''}" data-edtool="edit-text" title="Click existing PDF text to edit it in place">
                                    <i data-lucide="text-cursor-input" aria-hidden="true"></i><span>Edit Text</span>
                                </button>
                            ` : ''}
                            <button type="button" class="pdf-tool-btn ${activeDrawTool === 'text' ? 'is-active' : ''}" data-edtool="text" title="Add new text anywhere">
                                <i data-lucide="type" aria-hidden="true"></i><span>Add Text</span>
                            </button>
                            <button type="button" class="pdf-tool-btn ${activeDrawTool === 'highlight' ? 'is-active' : ''}" data-edtool="highlight" title="Highlight region">
                                <i data-lucide="highlighter" aria-hidden="true"></i><span>Highlight</span>
                            </button>
                            <button type="button" class="pdf-tool-btn ${activeDrawTool === 'underline' ? 'is-active' : ''}" data-edtool="underline" title="Underline">
                                <i data-lucide="underline" aria-hidden="true"></i><span>Underline</span>
                            </button>
                            <button type="button" class="pdf-tool-btn ${activeDrawTool === 'strikeout' ? 'is-active' : ''}" data-edtool="strikeout" title="Strikethrough">
                                <i data-lucide="strikethrough" aria-hidden="true"></i><span>Strike</span>
                            </button>
                            <button type="button" class="pdf-tool-btn ${activeDrawTool === 'draw' ? 'is-active' : ''}" data-edtool="draw" title="Freehand draw">
                                <i data-lucide="pen-tool" aria-hidden="true"></i><span>Draw</span>
                            </button>
                            <button type="button" class="pdf-tool-btn ${activeDrawTool === 'rect' ? 'is-active' : ''}" data-edtool="rect" title="Rectangle">
                                <i data-lucide="square" aria-hidden="true"></i><span>Rect</span>
                            </button>
                            <button type="button" class="pdf-tool-btn ${activeDrawTool === 'circle' ? 'is-active' : ''}" data-edtool="circle" title="Circle / Ellipse">
                                <i data-lucide="circle" aria-hidden="true"></i><span>Circle</span>
                            </button>
                            <button type="button" class="pdf-tool-btn ${activeDrawTool === 'arrow' ? 'is-active' : ''}" data-edtool="arrow" title="Arrow">
                                <i data-lucide="arrow-up-right" aria-hidden="true"></i><span>Arrow</span>
                            </button>
                            <button type="button" class="pdf-tool-btn ${activeDrawTool === 'note' ? 'is-active' : ''}" data-edtool="note" title="Sticky note">
                                <i data-lucide="message-square-plus" aria-hidden="true"></i><span>Note</span>
                            </button>
                        </div>
                        <div class="pdf-toolbar-group" aria-label="Style and history">
                            <div class="pdf-color-swatches" role="group" aria-label="Quick colors">
                                <button type="button" class="pdf-swatch" data-swatch="#111827" style="background:#111827" title="Ink Black"></button>
                                <button type="button" class="pdf-swatch" data-swatch="#e5322d" style="background:#e5322d" title="Red"></button>
                                <button type="button" class="pdf-swatch" data-swatch="#2563eb" style="background:#2563eb" title="Blue"></button>
                                <button type="button" class="pdf-swatch" data-swatch="#16a34a" style="background:#16a34a" title="Green"></button>
                                <button type="button" class="pdf-swatch" data-swatch="#fde047" style="background:#fde047" title="Highlight Yellow"></button>
                            </div>
                            <input type="color" id="edColor" class="pdf-color-input" value="${existingColor}" title="Custom color">
                            <select id="edFontSize" class="pdf-font-select" title="Text font size">
                                ${[10, 12, 14, 16, 18, 22, 28, 36].map((sz) => `<option value="${sz}" ${String(sz) === String(existingFontSize) ? 'selected' : ''}>${sz}pt</option>`).join('')}
                            </select>
                            <span class="pdf-toolbar-sep" aria-hidden="true"></span>
                            <button type="button" id="edUndo" class="pdf-tool-btn" title="Undo last edit">
                                <i data-lucide="undo-2" aria-hidden="true"></i><span>Undo</span>
                            </button>
                            <button type="button" id="edRedo" class="pdf-tool-btn" title="Redo">
                                <i data-lucide="redo-2" aria-hidden="true"></i><span>Redo</span>
                            </button>
                            <span id="edCountBadge" class="pdf-edits-badge" title="Total edits queued">${editorOps.length} edits</span>
                        </div>
                    ` : `<span class="pdf-placement-hint">Click anywhere on the page preview below to set X/Y placement</span>`}
                </div>
                ${!isPlacement && isEditor ? `
                    <div id="edModeHint" class="pdf-editor-hint">
                        ${activeDrawTool === 'edit-text'
                            ? '<strong>Edit Text mode:</strong> Click any existing text on the page below to edit or replace it inline.'
                            : '<strong>Annotation mode:</strong> Click or drag on the page below. Switch to <em>Edit Text</em> anytime to modify existing PDF text.'}
                    </div>
                ` : ''}
                ${isSign ? `
                    <div style="margin-block-end:0.85rem;">
                        <p style="font-size:0.82rem;font-weight:600;margin-block-end:0.35rem;">Draw Signature Below (mouse or touch):</p>
                        <canvas id="pdfSigPad" class="pdf-sig-pad" width="420" height="140"></canvas>
                        <div style="margin-block-start:0.35rem;"><button type="button" id="sigClearBtn" class="pdf-btn-ghost">Clear Signature</button></div>
                    </div>
                ` : ''}
                <div class="pdf-studio-viewport">
                    <div id="pdfCanvasStage" class="pdf-canvas-stage">
                        <canvas id="pdfBaseCanvas"></canvas>
                        <canvas id="pdfOverlayCanvas"></canvas>
                        <div id="pdfTextLayer" class="pdf-text-layer ${activeDrawTool === 'edit-text' ? 'is-editable' : ''}"></div>
                        <div id="pdfInlineEditor" class="pdf-inline-editor" hidden>
                            <input type="text" id="pdfInlineInput" class="pdf-inline-input" placeholder="Type text...">
                            <button type="button" id="pdfInlineSave" class="pdf-inline-save" title="Apply (Enter)">Apply</button>
                            <button type="button" id="pdfInlineDelete" class="pdf-inline-delete" title="Delete this text" hidden>Delete</button>
                            <button type="button" id="pdfInlineCancel" class="pdf-inline-cancel" title="Cancel (Esc)">&times;</button>
                        </div>
                    </div>
                </div>
                <div class="pdf-studio-status">
                    <span>Page ${currentPage} of ${pdfDoc.numPages} &bull; Zoom ${Math.round(viewerZoom * 100)}%</span>
                    <span>Tip: Click any text to edit or delete &bull; Ctrl+Z to Undo</span>
                </div>
            `;

            if (window.lucide) window.lucide.createIcons();

            const baseCanvas = document.getElementById('pdfBaseCanvas');
            const overlayCanvas = document.getElementById('pdfOverlayCanvas');
            const textLayer = document.getElementById('pdfTextLayer');
            const inlineEditor = document.getElementById('pdfInlineEditor');
            const inlineInput = document.getElementById('pdfInlineInput');
            const inlineSave = document.getElementById('pdfInlineSave');
            const inlineDelete = document.getElementById('pdfInlineDelete');
            const inlineCancel = document.getElementById('pdfInlineCancel');

            const info = await window.ClipOwnPDFPreview.renderPageToCanvas(pdfDoc, currentPage, baseCanvas, Math.round(700 * viewerZoom));
            viewerScale = info.scale;
            overlayCanvas.width = baseCanvas.width;
            overlayCanvas.height = baseCanvas.height;

            if (isSign) {
                sigPadCanvas = document.getElementById('pdfSigPad');
                const sctx = sigPadCanvas.getContext('2d');
                sctx.strokeStyle = '#111827';
                sctx.lineWidth = 2.5;
                sctx.lineCap = 'round';
                let drawingSig = false;
                const getPos = (e) => {
                    const r = sigPadCanvas.getBoundingClientRect();
                    const pt = e.touches ? e.touches[0] : e;
                    return [pt.clientX - r.left, pt.clientY - r.top];
                };
                const startSig = (e) => { drawingSig = true; sigHasInk = true; const [x, y] = getPos(e); sctx.beginPath(); sctx.moveTo(x, y); };
                const moveSig = (e) => { if (!drawingSig) return; e.preventDefault(); const [x, y] = getPos(e); sctx.lineTo(x, y); sctx.stroke(); };
                const endSig = () => { if (drawingSig) { drawingSig = false; redrawOverlay(); } };
                sigPadCanvas.addEventListener('mousedown', startSig);
                sigPadCanvas.addEventListener('mousemove', moveSig);
                window.addEventListener('mouseup', endSig);
                sigPadCanvas.addEventListener('touchstart', startSig, { passive: false });
                sigPadCanvas.addEventListener('touchmove', moveSig, { passive: false });
                sigPadCanvas.addEventListener('touchend', endSig);
                document.getElementById('sigClearBtn').addEventListener('click', () => {
                    sctx.clearRect(0, 0, sigPadCanvas.width, sigPadCanvas.height);
                    sigHasInk = false;
                    redrawOverlay();
                });
                window.addEventListener('clipown-sig-updated', () => redrawOverlay());
            }

            function drawArrowShape(ctx, x1, y1, x2, y2) {
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.stroke();
                const angle = Math.atan2(y2 - y1, x2 - x1);
                const headLen = Math.max(9, 11 * viewerScale);
                ctx.beginPath();
                ctx.moveTo(x2, y2);
                ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
                ctx.moveTo(x2, y2);
                ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
                ctx.stroke();
            }

            function drawSingleOp(ctx, op) {
                ctx.strokeStyle = op.color || '#e5322d';
                ctx.fillStyle = op.color || '#e5322d';
                ctx.lineWidth = Math.max(1.5, 2 * viewerScale);
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';

                if (op.type === 'replace_text') {
                    const rx = op.x1 * viewerScale;
                    const ry = op.y1 * viewerScale;
                    const rw = Math.max(8, (op.x2 - op.x1) * viewerScale);
                    const rh = Math.max(8, (op.y2 - op.y1) * viewerScale);
                    ctx.fillStyle = op.bg_color || '#ffffff';
                    ctx.fillRect(rx, ry, rw, rh);
                    if (op.text) {
                        ctx.fillStyle = op.color || '#111827';
                        ctx.font = `${Math.round((op.font_size || 12) * viewerScale)}px Helvetica, Arial, sans-serif`;
                        ctx.fillText(op.text, op.x * viewerScale, op.y * viewerScale);
                    }
                } else if (op.type === 'text') {
                    ctx.font = `${Math.round((op.font_size || 16) * viewerScale)}px Helvetica, Arial, sans-serif`;
                    ctx.fillText(op.text, op.x * viewerScale, op.y * viewerScale);
                } else if (op.type === 'note') {
                    const nx = op.x * viewerScale - 8;
                    const ny = op.y * viewerScale - 8;
                    ctx.fillStyle = '#fef08a';
                    ctx.strokeStyle = '#ca8a04';
                    ctx.fillRect(nx, ny, 18, 18);
                    ctx.strokeRect(nx, ny, 18, 18);
                } else if (op.type === 'highlight') {
                    ctx.save();
                    ctx.globalAlpha = 0.35;
                    ctx.fillRect(op.x1 * viewerScale, op.y1 * viewerScale, (op.x2 - op.x1) * viewerScale, (op.y2 - op.y1) * viewerScale);
                    ctx.restore();
                } else if (op.type === 'underline') {
                    const uy = Math.max(op.y1, op.y2) * viewerScale;
                    ctx.beginPath();
                    ctx.moveTo(op.x1 * viewerScale, uy);
                    ctx.lineTo(op.x2 * viewerScale, uy);
                    ctx.stroke();
                } else if (op.type === 'strikeout') {
                    const sy = ((op.y1 + op.y2) / 2) * viewerScale;
                    ctx.beginPath();
                    ctx.moveTo(op.x1 * viewerScale, sy);
                    ctx.lineTo(op.x2 * viewerScale, sy);
                    ctx.stroke();
                } else if (op.type === 'rect') {
                    ctx.strokeRect(op.x1 * viewerScale, op.y1 * viewerScale, (op.x2 - op.x1) * viewerScale, (op.y2 - op.y1) * viewerScale);
                } else if (op.type === 'circle') {
                    const cx = ((op.x1 + op.x2) / 2) * viewerScale;
                    const cy = ((op.y1 + op.y2) / 2) * viewerScale;
                    const rx = Math.abs(op.x2 - op.x1) * viewerScale / 2;
                    const ry = Math.abs(op.y2 - op.y1) * viewerScale / 2;
                    ctx.beginPath();
                    ctx.ellipse(cx, cy, Math.max(2, rx), Math.max(2, ry), 0, 0, Math.PI * 2);
                    ctx.stroke();
                } else if (op.type === 'arrow') {
                    drawArrowShape(ctx, op.x1 * viewerScale, op.y1 * viewerScale, op.x2 * viewerScale, op.y2 * viewerScale);
                } else if (op.type === 'draw' && op.points && op.points.length >= 2) {
                    ctx.beginPath();
                    ctx.moveTo(op.points[0][0] * viewerScale, op.points[0][1] * viewerScale);
                    op.points.slice(1).forEach((p) => ctx.lineTo(p[0] * viewerScale, p[1] * viewerScale));
                    ctx.stroke();
                }
            }

            function updateEditorCounts() {
                const badge = document.getElementById('edCountBadge');
                if (badge) badge.textContent = `${editorOps.length} ${editorOps.length === 1 ? 'edit' : 'edits'}`;
                const uBtn = document.getElementById('edUndo');
                const rBtn = document.getElementById('edRedo');
                if (uBtn) uBtn.disabled = editorOps.length === 0;
                if (rBtn) rBtn.disabled = redoOps.length === 0;
            }

            function isPageTargeted(pagesStr, pageNum) {
                const clean = String(pagesStr || '1').trim().toLowerCase();
                if (!clean || clean === 'all') return true;
                return clean.split(',').some((part) => {
                    const p = part.trim();
                    if (p.includes('-')) {
                        const [a, b] = p.split('-').map(Number);
                        return pageNum >= a && pageNum <= b;
                    }
                    return Number(p) === pageNum;
                });
            }

            function redrawOverlay(previewOp = null) {
                const ctx = overlayCanvas.getContext('2d');
                ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
                editorOps.filter((o) => o.page === currentPage).forEach((op) => drawSingleOp(ctx, op));
                if (previewOp) drawSingleOp(ctx, previewOp);

                if (isSign) {
                    const pagesStr = (document.getElementById('optPages') || {}).value || '1';
                    if (isPageTargeted(pagesStr, currentPage)) {
                        const sx = Number((document.getElementById('optX') || {}).value || 72) * viewerScale;
                        const sy = Number((document.getElementById('optY') || {}).value || 560) * viewerScale;
                        const sw = Number((document.getElementById('optSigW') || {}).value || 160) * viewerScale;
                        const sigSrc = uploadedSigImg || (sigHasInk && sigPadCanvas ? sigPadCanvas : null);
                        const ratio = uploadedSigImg ? (uploadedSigImg.height / Math.max(1, uploadedSigImg.width)) : (140 / 420);
                        const sh = Math.max(24, sw * ratio);

                        ctx.save();
                        ctx.strokeStyle = '#ec4899';
                        ctx.fillStyle = 'rgba(236, 72, 153, 0.06)';
                        ctx.setLineDash([5, 4]);
                        ctx.lineWidth = 1.5;
                        ctx.fillRect(sx, sy, sw, sh);
                        ctx.strokeRect(sx, sy, sw, sh);
                        ctx.setLineDash([]);
                        if (sigSrc) {
                            ctx.drawImage(sigSrc, sx, sy, sw, sh);
                        } else {
                            ctx.fillStyle = '#9d174d';
                            ctx.font = 'bold 11px sans-serif';
                            ctx.fillText('Signature Placement', sx + 6, sy + sh / 2 + 4);
                        }
                        ctx.restore();
                    }
                }
                updateEditorCounts();
            }

            let pendingInlineCommit = null;
            let pendingInlineDelete = null;
            function closeInlineEditor() {
                if (inlineEditor) inlineEditor.hidden = true;
                pendingInlineCommit = null;
                pendingInlineDelete = null;
            }

            function openInlineEditor(leftPx, topPx, initialValue, fontSizePx, onCommit, onDelete = null) {
                if (!inlineEditor || !inlineInput) return;
                pendingInlineCommit = onCommit;
                pendingInlineDelete = onDelete;
                if (inlineDelete) inlineDelete.hidden = typeof onDelete !== 'function';
                inlineInput.value = initialValue || '';
                inlineInput.style.fontSize = `${Math.max(12, Math.min(28, Math.round(fontSizePx)))}px`;
                const maxLeft = Math.max(8, overlayCanvas.width - 280);
                const maxTop = Math.max(8, overlayCanvas.height - 46);
                inlineEditor.style.left = `${Math.max(6, Math.min(leftPx, maxLeft))}px`;
                inlineEditor.style.top = `${Math.max(6, Math.min(topPx, maxTop))}px`;
                inlineEditor.hidden = false;
                requestAnimationFrame(() => {
                    inlineInput.focus();
                    inlineInput.select();
                });
            }

            if (inlineSave) {
                inlineSave.addEventListener('click', () => {
                    if (pendingInlineCommit) pendingInlineCommit(inlineInput.value);
                    closeInlineEditor();
                });
            }
            if (inlineDelete) {
                inlineDelete.addEventListener('click', () => {
                    if (pendingInlineDelete) pendingInlineDelete();
                    closeInlineEditor();
                });
            }
            if (inlineCancel) {
                inlineCancel.addEventListener('click', closeInlineEditor);
            }
            if (inlineInput) {
                inlineInput.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        if (pendingInlineCommit) pendingInlineCommit(inlineInput.value);
                        closeInlineEditor();
                    } else if (e.key === 'Escape') {
                        e.preventDefault();
                        closeInlineEditor();
                    }
                });
            }

            // Populate interactive PDF text layer for editing existing text
            if (isEditor && textLayer && window.ClipOwnPDFPreview.extractPageTextItems) {
                try {
                    const textItems = await window.ClipOwnPDFPreview.extractPageTextItems(pdfDoc, currentPage);
                    textItems.forEach((item, idx) => {
                        const btn = document.createElement('button');
                        btn.type = 'button';
                        btn.className = 'pdf-text-span';
                        btn.title = 'Click to edit text';
                        btn.style.left = `${(item.x1 * viewerScale).toFixed(1)}px`;
                        btn.style.top = `${(item.y1 * viewerScale).toFixed(1)}px`;
                        btn.style.width = `${Math.max(10, (item.x2 - item.x1) * viewerScale).toFixed(1)}px`;
                        btn.style.height = `${Math.max(10, (item.y2 - item.y1) * viewerScale).toFixed(1)}px`;
                        btn.setAttribute('aria-label', `Edit text: ${item.str}`);
                        btn.addEventListener('click', (e) => {
                            e.stopPropagation();
                            const existingOp = [...editorOps].reverse().find(
                                (o) => o.type === 'replace_text' && o.page === currentPage && o._spanIdx === idx
                            );
                            const currentVal = existingOp ? existingOp.text : item.str;
                            openInlineEditor(
                                item.x1 * viewerScale,
                                item.y1 * viewerScale - 4,
                                currentVal,
                                item.fontSize * viewerScale,
                                (newText) => {
                                    const col = (document.getElementById('edColor') || {}).value || '#111827';
                                    editorOps.push({
                                        type: 'replace_text',
                                        page: currentPage,
                                        _spanIdx: idx,
                                        x: item.x,
                                        y: item.y,
                                        x1: item.x1,
                                        y1: item.y1,
                                        x2: item.x2,
                                        y2: item.y2,
                                        text: newText.trim(),
                                        original_text: item.str,
                                        font_size: Math.round(item.fontSize * 10) / 10,
                                        color: col,
                                        bg_color: '#ffffff',
                                    });
                                    btn.classList.toggle('is-edited', Boolean(newText.trim()));
                                    btn.classList.toggle('is-deleted', !newText.trim());
                                    redoOps = [];
                                    redrawOverlay();
                                },
                                () => {
                                    editorOps.push({
                                        type: 'replace_text',
                                        page: currentPage,
                                        _spanIdx: idx,
                                        x: item.x,
                                        y: item.y,
                                        x1: item.x1,
                                        y1: item.y1,
                                        x2: item.x2,
                                        y2: item.y2,
                                        text: '',
                                        original_text: item.str,
                                        font_size: Math.round(item.fontSize * 10) / 10,
                                        color: '#111827',
                                        bg_color: '#ffffff',
                                    });
                                    btn.classList.remove('is-edited');
                                    btn.classList.add('is-deleted');
                                    redoOps = [];
                                    redrawOverlay();
                                }
                            );
                        });
                        textLayer.appendChild(btn);
                    });
                } catch (_) {
                    // Non-fatal if text layer cannot be extracted
                }
            }

            let dragStart = null;
            let freePts = [];
            overlayCanvas.addEventListener('mousedown', (e) => {
                closeInlineEditor();
                const r = overlayCanvas.getBoundingClientRect();
                const px = (e.clientX - r.left) / viewerScale;
                const py = (e.clientY - r.top) / viewerScale;

                if (isPlacement) {
                    const xIn = document.getElementById('optX');
                    const yIn = document.getElementById('optY');
                    const pIn = document.getElementById('optPages');
                    if (xIn) xIn.value = String(Math.round(px));
                    if (yIn) yIn.value = String(Math.round(py));
                    if (pIn && pIn.value.trim().toLowerCase() !== 'all') pIn.value = String(currentPage);
                    redrawOverlay();
                    return;
                }

                const col = (document.getElementById('edColor') || {}).value || '#e5322d';
                const fSize = Number((document.getElementById('edFontSize') || {}).value || 14);

                if (activeDrawTool === 'text') {
                    openInlineEditor(e.clientX - r.left, e.clientY - r.top - 16, '', fSize * viewerScale, (txt) => {
                        const clean = (txt || '').trim();
                        if (clean) {
                            editorOps.push({ type: 'text', page: currentPage, x: px, y: py, text: clean, font_size: fSize, color: col });
                            redoOps = [];
                            redrawOverlay();
                        }
                    });
                } else if (activeDrawTool === 'note') {
                    openInlineEditor(e.clientX - r.left, e.clientY - r.top - 16, '', 13, (txt) => {
                        const clean = (txt || '').trim();
                        if (clean) {
                            editorOps.push({ type: 'note', page: currentPage, x: px, y: py, text: clean, color: col });
                            redoOps = [];
                            redrawOverlay();
                        }
                    });
                } else if (activeDrawTool === 'draw') {
                    dragStart = [px, py];
                    freePts = [[px, py]];
                } else if (activeDrawTool !== 'edit-text') {
                    dragStart = [px, py];
                }
            });

            overlayCanvas.addEventListener('mousemove', (e) => {
                if (!dragStart) return;
                const r = overlayCanvas.getBoundingClientRect();
                const px = (e.clientX - r.left) / viewerScale;
                const py = (e.clientY - r.top) / viewerScale;
                const col = (document.getElementById('edColor') || {}).value || '#e5322d';

                if (activeDrawTool === 'draw') {
                    freePts.push([px, py]);
                    redrawOverlay({ type: 'draw', page: currentPage, points: freePts, color: col });
                } else {
                    redrawOverlay({ type: activeDrawTool, page: currentPage, x1: dragStart[0], y1: dragStart[1], x2: px, y2: py, color: col });
                }
            });

            overlayCanvas.addEventListener('mouseup', (e) => {
                if (!dragStart) return;
                const r = overlayCanvas.getBoundingClientRect();
                const px = (e.clientX - r.left) / viewerScale;
                const py = (e.clientY - r.top) / viewerScale;
                const col = (document.getElementById('edColor') || {}).value || '#e5322d';

                if (activeDrawTool === 'draw') {
                    if (freePts.length >= 2) editorOps.push({ type: 'draw', page: currentPage, points: freePts, color: col });
                } else {
                    editorOps.push({ type: activeDrawTool, page: currentPage, x1: dragStart[0], y1: dragStart[1], x2: px, y2: py, color: col });
                }
                dragStart = null;
                freePts = [];
                redoOps = [];
                redrawOverlay();
            });

            interactivePanel.querySelectorAll('[data-edtool]').forEach((b) => {
                b.addEventListener('click', () => {
                    closeInlineEditor();
                    interactivePanel.querySelectorAll('[data-edtool]').forEach((x) => x.classList.remove('is-active'));
                    b.classList.add('is-active');
                    activeDrawTool = b.getAttribute('data-edtool');
                    if (textLayer) {
                        textLayer.classList.toggle('is-editable', activeDrawTool === 'edit-text');
                    }
                    const hint = document.getElementById('edModeHint');
                    if (hint) {
                        hint.innerHTML = activeDrawTool === 'edit-text'
                            ? '<strong>Edit Text mode:</strong> Click any existing text on the page below to edit or replace it inline.'
                            : '<strong>Annotation mode:</strong> Click or drag on the page below. Switch to <em>Edit Text</em> anytime to modify existing PDF text.';
                    }
                });
            });

            interactivePanel.querySelectorAll('[data-swatch]').forEach((sw) => {
                sw.addEventListener('click', () => {
                    const colorEl = document.getElementById('edColor');
                    if (colorEl) colorEl.value = sw.getAttribute('data-swatch');
                });
            });

            const undoBtn = document.getElementById('edUndo');
            const redoBtn = document.getElementById('edRedo');
            if (undoBtn) undoBtn.addEventListener('click', () => { if (editorOps.length) { redoOps.push(editorOps.pop()); redrawOverlay(); } });
            if (redoBtn) redoBtn.addEventListener('click', () => { if (redoOps.length) { editorOps.push(redoOps.pop()); redrawOverlay(); } });

            document.getElementById('edPrev').addEventListener('click', () => { if (currentPage > 1) { currentPage--; drawInteractiveCanvas(ui); } });
            document.getElementById('edNext').addEventListener('click', () => { if (currentPage < pdfDoc.numPages) { currentPage++; drawInteractiveCanvas(ui); } });
            document.getElementById('edZoomOut').addEventListener('click', () => { viewerZoom = Math.max(0.6, +(viewerZoom - 0.15).toFixed(2)); drawInteractiveCanvas(ui); });
            document.getElementById('edZoomIn').addEventListener('click', () => { viewerZoom = Math.min(2.0, +(viewerZoom + 0.15).toFixed(2)); drawInteractiveCanvas(ui); });

            redrawOverlay();
        }

        function renderFiles() {
            if (!fileListEl) return;
            fileListEl.innerHTML = '';
            const hasFiles = selectedFiles.length > 0;
            if (splitLayout) splitLayout.classList.toggle('has-files', hasFiles);
            if (previewCol) previewCol.hidden = !hasFiles;
            if (fileCountEl) fileCountEl.textContent = String(selectedFiles.length);
            if (clearAllBtn) clearAllBtn.hidden = !hasFiles;
            if (convertBtn) convertBtn.disabled = !hasFiles || isProcessing;
            updateCompressSizeDisplay();

            selectedFiles.forEach((file, idx) => {
                const ext = (file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 5);
                const isImage = file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(file.name);
                const thumbHtml = isImage
                    ? `<img src="${URL.createObjectURL(file)}" alt="${file.name}">`
                    : `<span class="pdf-file-ext-badge">${ext}</span>`;

                const item = document.createElement('div');
                item.className = 'pdf-file-item';
                item.draggable = tool.uiType === 'merge';
                item.innerHTML = `
                    <button type="button" class="pdf-file-remove-x" data-remove="${idx}" title="Remove file" aria-label="Remove ${file.name}">&times;</button>
                    <div class="pdf-file-thumb">${thumbHtml}</div>
                    <div class="pdf-file-meta">
                        <span class="pdf-file-name" title="${file.name}">${file.name}</span>
                        <span class="pdf-file-size">${formatBytes(file.size)}</span>
                    </div>
                `;
                item.querySelector('[data-remove]').addEventListener('click', () => {
                    selectedFiles.splice(idx, 1);
                    renderFiles();
                    renderInteractiveWorkspace();
                });
                if (item.draggable) {
                    item.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', String(idx)));
                    item.addEventListener('dragover', (e) => e.preventDefault());
                    item.addEventListener('drop', (e) => {
                        e.preventDefault();
                        const from = Number(e.dataTransfer.getData('text/plain'));
                        if (Number.isFinite(from) && from !== idx) {
                            const [moved] = selectedFiles.splice(from, 1);
                            selectedFiles.splice(idx, 0, moved);
                            renderFiles();
                        }
                    });
                }
                fileListEl.appendChild(item);
            });
        }

        function addFiles(fileList) {
            showError('');
            const incoming = Array.from(fileList || []);
            if (!incoming.length) return;

            const allowedExts = tool.accept.split(',').filter((x) => x.startsWith('.')).map((x) => x.toLowerCase());
            let totalSize = selectedFiles.reduce((acc, f) => acc + f.size, 0);

            for (const f of incoming) {
                const ext = '.' + (f.name.split('.').pop() || '').toLowerCase();
                if (allowedExts.length && !allowedExts.includes(ext)) {
                    showError(`Unsupported file "${f.name}". Allowed: ${allowedExts.join(', ')}`);
                    continue;
                }
                if (totalSize + f.size > MAX_BYTES) {
                    showError('Total upload size exceeds 50 MB limit.');
                    break;
                }
                if (!tool.multiple) {
                    selectedFiles = [f];
                    totalSize = f.size;
                    break;
                }
                selectedFiles.push(f);
                totalSize += f.size;
            }
            renderFiles();
            renderInteractiveWorkspace();
        }

        if (browseBtn && fileInput) browseBtn.addEventListener('click', (e) => { e.stopPropagation(); fileInput.click(); });
        if (dropzone && fileInput) {
            dropzone.addEventListener('click', () => fileInput.click());
            dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('is-dragover'); });
            dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
            dropzone.addEventListener('drop', (e) => { e.preventDefault(); dropzone.classList.remove('is-dragover'); addFiles(e.dataTransfer.files); });
            fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });
        }

        if (clearAllBtn) {
            clearAllBtn.addEventListener('click', () => {
                selectedFiles = [];
                renderFiles();
                if (interactivePanel) interactivePanel.hidden = true;
                showError('');
            });
        }

        async function pollStatus(jobId) {
            const statusUrl = tool.apiType === 'convert'
                ? `${getApiBase()}/api/convert/status/${encodeURIComponent(jobId)}`
                : `${getApiBase()}/api/pdf/jobs/${encodeURIComponent(jobId)}`;
            const dlUrl = tool.apiType === 'convert'
                ? `${getApiBase()}/api/convert/download/${encodeURIComponent(jobId)}`
                : `${getApiBase()}/api/pdf/download/${encodeURIComponent(jobId)}`;

            try {
                const res = await fetch(statusUrl);
                const data = await res.json();
                if (!res.ok) throw new Error(data.detail || 'Status check failed.');

                if (progressStage) progressStage.textContent = data.stage || 'Processing...';
                if (progressFill) progressFill.style.inlineSize = `${data.progress || 30}%`;

                if (data.status === 'completed') {
                    clearInterval(pollTimer);
                    pollTimer = null;
                    let finalUrl = dlUrl;
                    let finalSize = data.output_size || 0;
                    try {
                        const dlResp = await fetch(dlUrl);
                        if (dlResp.ok) {
                            const dlBlob = await dlResp.blob();
                            if (dlBlob && dlBlob.size > 0) {
                                finalUrl = URL.createObjectURL(dlBlob);
                                finalSize = dlBlob.size;
                            }
                        }
                    } catch (_) {}
                    let statsHtml = '';
                    if (data.stats && typeof data.stats.percent_saved === 'number') {
                        statsHtml = `
                            <div class="pdf-stats-grid">
                                <div class="pdf-stat-box">Original<strong>${formatBytes(data.stats.original_size)}</strong></div>
                                <div class="pdf-stat-box">Compressed<strong>${formatBytes(data.stats.compressed_size)}</strong></div>
                                <div class="pdf-stat-box">Saved<strong>${data.stats.percent_saved}% (${formatBytes(data.stats.bytes_saved)})</strong></div>
                            </div>
                        `;
                    }
                    setResultReady({
                        url: finalUrl,
                        filename: data.output_filename || 'output.pdf',
                        size: finalSize,
                        statsHtml,
                    });
                } else if (data.status === 'failed') {
                    clearInterval(pollTimer);
                    pollTimer = null;
                    isProcessing = false;
                    if (progressBox) progressBox.hidden = true;
                    showError(data.error || 'Processing failed.');
                    renderFiles();
                }
            } catch (err) {
                clearInterval(pollTimer);
                pollTimer = null;
                isProcessing = false;
                if (progressBox) progressBox.hidden = true;
                showError(err.message || 'Status error.');
                renderFiles();
            }
        }

        if (convertBtn) {
            convertBtn.addEventListener('click', async () => {
                if (!selectedFiles.length || isProcessing) return;
                showError('');

                const formData = new FormData();
                const endpoint = tool.apiType === 'convert'
                    ? `${getApiBase()}/api/convert/${encodeURIComponent(slug)}`
                    : `${getApiBase()}${tool.endpoint}`;

                if (tool.apiType === 'convert' || slug === 'merge-pdf') {
                    selectedFiles.forEach((f) => formData.append('files', f));
                } else {
                    formData.append('file', selectedFiles[0]);
                }

                // Append tool-specific fields & validate
                const val = (id) => (document.getElementById(id) || {}).value;
                if (tool.apiType === 'convert') {
                    ['page_size:optPageSize', 'orientation:optOrientation', 'margin:optMargin', 'fit_to_page:optFit', 'dpi:optDpi', 'quality:optQuality', 'pages:optPages']
                        .forEach((pair) => { const [k, id] = pair.split(':'); if (val(id) !== undefined) formData.append(k, val(id)); });
                } else if (slug === 'split-pdf') {
                    formData.append('mode', val('optSplitMode') || 'every');
                    formData.append('ranges', val('optSplitRanges') || '');
                } else if (slug === 'remove-pdf-pages' || slug === 'extract-pdf-pages') {
                    formData.append('pages', val('optPages') || '1');
                } else if (slug === 'organize-pdf') {
                    formData.append('page_ops', JSON.stringify(pageItems.map((p) => ({ page: p.page, rotate: p.rotate }))));
                } else if (slug === 'reorder-pdf') {
                    formData.append('order', JSON.stringify(pageItems.map((p) => p.page)));
                } else if (slug === 'rotate-pdf') {
                    formData.append('angle', val('optAngle') || '90');
                    formData.append('pages', val('optPages') || 'all');
                } else if (slug === 'compress-pdf') {
                    formData.append('level', val('optLevel') || 'recommended');
                } else if (slug === 'edit-pdf' || slug === 'annotate-pdf' || slug === 'highlight-pdf') {
                    if (!editorOps.length) {
                        showError('Draw or place at least one annotation on the page preview first.');
                        return;
                    }
                    const fieldKey = slug === 'edit-pdf' ? 'operations' : slug === 'annotate-pdf' ? 'annotations' : 'regions';
                    formData.append(fieldKey, JSON.stringify(editorOps));
                } else if (slug === 'add-page-numbers') {
                    formData.append('position', val('optPos') || 'bottom');
                    formData.append('align', val('optAlign') || 'center');
                    formData.append('start_number', val('optStartNum') || '1');
                    formData.append('font_size', val('optFontSize') || '11');
                    formData.append('fmt', val('optFmt') || '{n}');
                    formData.append('pages', val('optPages') || 'all');
                } else if (slug === 'add-text') {
                    if (!val('optText')) { showError('Please enter text to add.'); return; }
                    formData.append('text', val('optText'));
                    formData.append('font_size', val('optFontSize') || '18');
                    formData.append('color', val('optColor') || '#111827');
                    formData.append('pages', val('optPages') || '1');
                    formData.append('x', val('optX') || '72');
                    formData.append('y', val('optY') || '96');
                } else if (slug === 'add-images') {
                    if (!extraUploadFile) { showError('Please choose an image file to insert.'); return; }
                    formData.append('image', extraUploadFile);
                    formData.append('pages', val('optPages') || '1');
                    formData.append('x', val('optX') || '72');
                    formData.append('y', val('optY') || '72');
                    formData.append('width', val('optW') || '200');
                    formData.append('height', val('optH') || '150');
                } else if (slug === 'crop-pdf') {
                    formData.append('left', val('optCropL') || '5');
                    formData.append('top', val('optCropT') || '5');
                    formData.append('right', val('optCropR') || '5');
                    formData.append('bottom', val('optCropB') || '5');
                    formData.append('unit', 'percent');
                    formData.append('pages', val('optPages') || 'all');
                } else if (slug === 'sign-pdf') {
                    let sigFile = extraUploadFile;
                    if (!sigFile && sigPadCanvas && sigHasInk) {
                        const blob = await new Promise((r) => sigPadCanvas.toBlob(r, 'image/png'));
                        sigFile = new File([blob], 'signature.png', { type: 'image/png' });
                    }
                    if (!sigFile) { showError('Please draw your signature or upload a signature image.'); return; }
                    formData.append('signature', sigFile);
                    formData.append('pages', val('optPages') || '1');
                    formData.append('x', val('optX') || '72');
                    formData.append('y', val('optY') || '620');
                } else if (slug === 'protect-pdf') {
                    const p1 = val('optPwd') || '';
                    const p2 = val('optPwd2') || '';
                    if (p1.length < 3) { showError('Password must be at least 3 characters.'); return; }
                    if (p1 !== p2) { showError('Passwords do not match.'); return; }
                    formData.append('password', p1);
                } else if (slug === 'ocr-pdf') {
                    formData.append('language', val('optOcrLang') || 'eng');
                }

                isProcessing = true;
                if (resultBox) resultBox.hidden = true;
                if (progressBox) progressBox.hidden = false;
                if (progressStage) progressStage.textContent = 'Processing...';
                if (progressFill) progressFill.style.inlineSize = '22%';
                renderFiles();

                try {
                    if (slug === 'edit-pdf' || slug === 'annotate-pdf') {
                        const replaceOps = editorOps.filter((o) => o.type === 'replace_text');
                        const otherOps = editorOps.filter((o) => o.type !== 'replace_text');
                        if (replaceOps.length > 0) {
                            if (progressStage) progressStage.textContent = 'Applying text edits...';
                            if (progressFill) progressFill.style.inlineSize = '55%';
                            const updatedFile = await applyReplaceTextClientSide(selectedFiles[0], replaceOps);
                            if (otherOps.length === 0) {
                                if (progressFill) progressFill.style.inlineSize = '100%';
                                if (progressStage) progressStage.textContent = 'Finalizing PDF...';
                                const outName = selectedFiles[0].name.replace(/\.pdf$/i, '') + '_edited.pdf';
                                setResultReady({
                                    url: URL.createObjectURL(updatedFile),
                                    filename: outName,
                                    size: updatedFile.size,
                                });
                                return;
                            }
                            formData.set('file', updatedFile);
                            formData.set('operations', JSON.stringify(otherOps));
                        }
                    }

                    if (slug === 'ocr-pdf') {
                        const lang = val('optOcrLang') || 'eng';
                        const extractedText = await extractOcrTextClientSide(selectedFiles[0], lang);
                        const txtName = selectedFiles[0].name.replace(/\.pdf$/i, '') + '_ocr.txt';
                        const txtBlob = new Blob([extractedText], { type: 'text/plain;charset=utf-8' });
                        setResultReady({
                            url: URL.createObjectURL(txtBlob),
                            filename: txtName,
                            size: txtBlob.size,
                            ocrText: extractedText,
                        });
                        return;
                    }

                    const res = await fetch(endpoint, { method: 'POST', body: formData });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.detail || 'Failed to start job.');
                    activeJobId = data.job_id;
                    pollTimer = setInterval(() => pollStatus(activeJobId), 500);
                } catch (err) {
                    if (slug === 'merge-pdf' && selectedFiles.length >= 2) {
                        try {
                            if (progressStage) progressStage.textContent = 'Merging PDFs in browser...';
                            if (progressFill) progressFill.style.inlineSize = '75%';
                            const mergedFile = await mergePdfsClientSide(selectedFiles);
                            if (progressFill) progressFill.style.inlineSize = '100%';
                            setResultReady({
                                url: URL.createObjectURL(mergedFile),
                                filename: mergedFile.name,
                                size: mergedFile.size,
                            });
                            return;
                        } catch (fallbackErr) {
                            err = fallbackErr;
                        }
                    }
                    isProcessing = false;
                    if (progressBox) progressBox.hidden = true;
                    showError(err.message || 'Upload failed.');
                    renderFiles();
                }
            });
        }

        if (cancelBtn) {
            cancelBtn.addEventListener('click', async () => {
                if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
                if (activeJobId) {
                    const delUrl = tool.apiType === 'convert'
                        ? `${getApiBase()}/api/convert/jobs/${encodeURIComponent(activeJobId)}`
                        : `${getApiBase()}/api/pdf/jobs/${encodeURIComponent(activeJobId)}`;
                    try { await fetch(delUrl, { method: 'DELETE' }); } catch (_) {}
                    activeJobId = null;
                }
                isProcessing = false;
                if (progressBox) progressBox.hidden = true;
                renderFiles();
            });
        }

        if (convertAnotherBtn) {
            convertAnotherBtn.addEventListener('click', () => {
                selectedFiles = [];
                activeJobId = null;
                extraUploadFile = null;
                editorOps = [];
                if (resultBox) resultBox.hidden = true;
                if (interactivePanel) interactivePanel.hidden = true;
                showError('');
                renderFiles();
            });
        }

        renderSettings();
        renderFiles();
    });
})();
