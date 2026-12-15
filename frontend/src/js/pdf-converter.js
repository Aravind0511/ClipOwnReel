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
        let sigPadCanvas = null;
        let sigHasInk = false;

        if (fileInput) {
            fileInput.accept = tool.accept;
            fileInput.multiple = Boolean(tool.multiple);
        }

        function showError(msg) {
            if (!errorBox) return;
            errorBox.hidden = !msg;
            errorBox.textContent = msg || '';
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
                    <div class="pdf-field"><label for="optLevel">Compression Level</label><select id="optLevel"><option value="low">Low (Highest Quality)</option><option value="recommended" selected>Recommended (Balanced)</option><option value="high">High (Smallest Size)</option></select></div>
                `;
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
                    <div class="pdf-field"><label for="optPages">Page(s)</label><input type="text" id="optPages" value="1"></div>
                    <div class="pdf-field"><label for="optX">X (pt)</label><input type="number" id="optX" value="72"></div>
                    <div class="pdf-field"><label for="optY">Y (pt)</label><input type="number" id="optY" value="620"></div>
                `;
                document.getElementById('optExtraImg').addEventListener('change', (e) => {
                    extraUploadFile = e.target.files[0] || null;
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
            activeDrawTool = ui === 'canvas-highlight' ? 'highlight' : 'text';

            interactivePanel.innerHTML = `
                <div class="pdf-editor-toolbar">
                    <button type="button" id="edPrev" class="pdf-tool-btn">← Prev</button>
                    <span id="edPageInfo" style="font-size:0.84rem;font-weight:700;">Page ${currentPage} / ${pdfDoc.numPages}</span>
                    <button type="button" id="edNext" class="pdf-tool-btn">Next →</button>
                    <button type="button" id="edZoomOut" class="pdf-tool-btn">−</button>
                    <button type="button" id="edZoomIn" class="pdf-tool-btn">+</button>
                    ${!isPlacement ? `
                        <button type="button" class="pdf-tool-btn ${activeDrawTool === 'text' ? 'is-active' : ''}" data-edtool="text">Text</button>
                        <button type="button" class="pdf-tool-btn ${activeDrawTool === 'highlight' ? 'is-active' : ''}" data-edtool="highlight">Highlight</button>
                        <button type="button" class="pdf-tool-btn" data-edtool="underline">Underline</button>
                        <button type="button" class="pdf-tool-btn" data-edtool="strikeout">Strike</button>
                        <button type="button" class="pdf-tool-btn" data-edtool="draw">Draw</button>
                        <button type="button" class="pdf-tool-btn" data-edtool="rect">Rect</button>
                        <button type="button" class="pdf-tool-btn" data-edtool="circle">Circle</button>
                        <button type="button" class="pdf-tool-btn" data-edtool="arrow">Arrow</button>
                        <button type="button" class="pdf-tool-btn" data-edtool="note">Note</button>
                        <input type="color" id="edColor" value="${ui === 'canvas-highlight' ? '#fde047' : '#e5322d'}" title="Color">
                        <button type="button" id="edUndo" class="pdf-tool-btn">Undo</button>
                        <button type="button" id="edRedo" class="pdf-tool-btn">Redo</button>
                    ` : `<span style="font-size:0.8rem;color:#4b5563;">Click anywhere on the page preview to set X/Y placement</span>`}
                </div>
                ${isSign ? `
                    <div style="margin-block-end:0.85rem;">
                        <p style="font-size:0.82rem;font-weight:600;margin-block-end:0.35rem;">Draw Signature Below (mouse or touch):</p>
                        <canvas id="pdfSigPad" class="pdf-sig-pad" width="420" height="140"></canvas>
                        <div style="margin-block-start:0.35rem;"><button type="button" id="sigClearBtn" class="pdf-btn-ghost">Clear Signature</button></div>
                    </div>
                ` : ''}
                <div class="pdf-canvas-stage">
                    <canvas id="pdfBaseCanvas"></canvas>
                    <canvas id="pdfOverlayCanvas"></canvas>
                </div>
            `;

            const baseCanvas = document.getElementById('pdfBaseCanvas');
            const overlayCanvas = document.getElementById('pdfOverlayCanvas');
            const info = await window.ClipOwnPDFPreview.renderPageToCanvas(pdfDoc, currentPage, baseCanvas, Math.round(520 * viewerZoom));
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
                const endSig = () => { drawingSig = false; };
                sigPadCanvas.addEventListener('mousedown', startSig);
                sigPadCanvas.addEventListener('mousemove', moveSig);
                window.addEventListener('mouseup', endSig);
                sigPadCanvas.addEventListener('touchstart', startSig, { passive: false });
                sigPadCanvas.addEventListener('touchmove', moveSig, { passive: false });
                sigPadCanvas.addEventListener('touchend', endSig);
                document.getElementById('sigClearBtn').addEventListener('click', () => {
                    sctx.clearRect(0, 0, sigPadCanvas.width, sigPadCanvas.height);
                    sigHasInk = false;
                });
            }

            function redrawOverlay() {
                const ctx = overlayCanvas.getContext('2d');
                ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
                editorOps.filter((o) => o.page === currentPage).forEach((op) => {
                    ctx.strokeStyle = op.color || '#e5322d';
                    ctx.fillStyle = op.color || '#e5322d';
                    ctx.lineWidth = 2;
                    if (op.type === 'text') {
                        ctx.font = `${Math.round((op.font_size || 16) * viewerScale)}px sans-serif`;
                        ctx.fillText(op.text, op.x * viewerScale, op.y * viewerScale);
                    } else if (op.type === 'note') {
                        ctx.fillRect(op.x * viewerScale - 6, op.y * viewerScale - 6, 14, 14);
                    } else if (op.type === 'highlight') {
                        ctx.save();
                        ctx.globalAlpha = 0.35;
                        ctx.fillRect(op.x1 * viewerScale, op.y1 * viewerScale, (op.x2 - op.x1) * viewerScale, (op.y2 - op.y1) * viewerScale);
                        ctx.restore();
                    } else if (op.type === 'rect' || op.type === 'underline' || op.type === 'strikeout') {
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
                        ctx.beginPath();
                        ctx.moveTo(op.x1 * viewerScale, op.y1 * viewerScale);
                        ctx.lineTo(op.x2 * viewerScale, op.y2 * viewerScale);
                        ctx.stroke();
                    } else if (op.type === 'draw' && op.points.length >= 2) {
                        ctx.beginPath();
                        ctx.moveTo(op.points[0][0] * viewerScale, op.points[0][1] * viewerScale);
                        op.points.slice(1).forEach((p) => ctx.lineTo(p[0] * viewerScale, p[1] * viewerScale));
                        ctx.stroke();
                    }
                });
            }

            let dragStart = null;
            let freePts = [];
            overlayCanvas.addEventListener('mousedown', (e) => {
                const r = overlayCanvas.getBoundingClientRect();
                const px = (e.clientX - r.left) / viewerScale;
                const py = (e.clientY - r.top) / viewerScale;

                if (isPlacement) {
                    const xIn = document.getElementById('optX');
                    const yIn = document.getElementById('optY');
                    const pIn = document.getElementById('optPages');
                    if (xIn) xIn.value = String(Math.round(px));
                    if (yIn) yIn.value = String(Math.round(py));
                    if (pIn) pIn.value = String(currentPage);
                    return;
                }

                const colorEl = document.getElementById('edColor');
                const col = colorEl ? colorEl.value : '#e5322d';

                if (activeDrawTool === 'text') {
                    const txt = window.prompt('Enter text annotation:');
                    if (txt) {
                        editorOps.push({ type: 'text', page: currentPage, x: px, y: py, text: txt, font_size: 16, color: col });
                        redoOps = [];
                        redrawOverlay();
                    }
                } else if (activeDrawTool === 'note') {
                    const txt = window.prompt('Enter sticky note comment:');
                    if (txt) {
                        editorOps.push({ type: 'note', page: currentPage, x: px, y: py, text: txt, color: col });
                        redoOps = [];
                        redrawOverlay();
                    }
                } else if (activeDrawTool === 'draw') {
                    dragStart = [px, py];
                    freePts = [[px, py]];
                } else {
                    dragStart = [px, py];
                }
            });

            overlayCanvas.addEventListener('mousemove', (e) => {
                if (!dragStart || activeDrawTool !== 'draw') return;
                const r = overlayCanvas.getBoundingClientRect();
                freePts.push([(e.clientX - r.left) / viewerScale, (e.clientY - r.top) / viewerScale]);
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
                    interactivePanel.querySelectorAll('[data-edtool]').forEach((x) => x.classList.remove('is-active'));
                    b.classList.add('is-active');
                    activeDrawTool = b.getAttribute('data-edtool');
                });
            });

            const undoBtn = document.getElementById('edUndo');
            const redoBtn = document.getElementById('edRedo');
            if (undoBtn) undoBtn.addEventListener('click', () => { if (editorOps.length) { redoOps.push(editorOps.pop()); redrawOverlay(); } });
            if (redoBtn) redoBtn.addEventListener('click', () => { if (redoOps.length) { editorOps.push(redoOps.pop()); redrawOverlay(); } });

            document.getElementById('edPrev').addEventListener('click', () => { if (currentPage > 1) { currentPage--; drawInteractiveCanvas(ui); } });
            document.getElementById('edNext').addEventListener('click', () => { if (currentPage < pdfDoc.numPages) { currentPage++; drawInteractiveCanvas(ui); } });
            document.getElementById('edZoomOut').addEventListener('click', () => { viewerZoom = Math.max(0.6, viewerZoom - 0.2); drawInteractiveCanvas(ui); });
            document.getElementById('edZoomIn').addEventListener('click', () => { viewerZoom = Math.min(2.2, viewerZoom + 0.2); drawInteractiveCanvas(ui); });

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
                    isProcessing = false;
                    if (progressBox) progressBox.hidden = true;
                    if (resultBox) resultBox.hidden = false;
                    if (resultName) resultName.textContent = data.output_filename || 'output.pdf';
                    if (resultSize) resultSize.textContent = formatBytes(data.output_size || 0);

                    if (statsContainer) {
                        if (data.stats && typeof data.stats.percent_saved === 'number') {
                            statsContainer.innerHTML = `
                                <div class="pdf-stats-grid">
                                    <div class="pdf-stat-box">Original<strong>${formatBytes(data.stats.original_size)}</strong></div>
                                    <div class="pdf-stat-box">Compressed<strong>${formatBytes(data.stats.compressed_size)}</strong></div>
                                    <div class="pdf-stat-box">Saved<strong>${data.stats.percent_saved}% (${formatBytes(data.stats.bytes_saved)})</strong></div>
                                </div>
                            `;
                        } else {
                            statsContainer.innerHTML = '';
                        }
                    }

                    if (downloadBtn) {
                        downloadBtn.href = dlUrl;
                        downloadBtn.download = data.output_filename || 'output.pdf';
                    }
                    renderFiles();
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
                if (progressStage) progressStage.textContent = 'Uploading...';
                if (progressFill) progressFill.style.inlineSize = '15%';
                renderFiles();

                try {
                    const res = await fetch(endpoint, { method: 'POST', body: formData });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.detail || 'Failed to start job.');
                    activeJobId = data.job_id;
                    pollTimer = setInterval(() => pollStatus(activeJobId), 500);
                } catch (err) {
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
