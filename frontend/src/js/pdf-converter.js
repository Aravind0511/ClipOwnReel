/**
 * ClipOwn PDF Converter — Client Controller
 * Handles drag-and-drop upload, validation, settings, job polling, cancel, and download.
 */
(function () {
    'use strict';

    const MAX_BYTES = 50 * 1024 * 1024;

    function getPdfApiBase() {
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
        const convertBtn = document.getElementById('pdfConvertBtn');
        const progressBox = document.getElementById('pdfProgressBox');
        const progressStage = document.getElementById('pdfProgressStage');
        const progressFill = document.getElementById('pdfProgressFill');
        const cancelBtn = document.getElementById('pdfCancelBtn');
        const resultBox = document.getElementById('pdfResultBox');
        const resultName = document.getElementById('pdfResultName');
        const resultSize = document.getElementById('pdfResultSize');
        const downloadBtn = document.getElementById('pdfDownloadBtn');
        const convertAnotherBtn = document.getElementById('pdfConvertAnotherBtn');
        const errorBox = document.getElementById('pdfErrorBox');

        let selectedFiles = [];
        let activeJobId = null;
        let pollTimer = null;
        let isConverting = false;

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
            if (tool.settingsType === 'image-to-pdf') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field">
                        <label for="optPageSize">Page Size</label>
                        <select id="optPageSize">
                            <option value="a4" selected>A4</option>
                            <option value="a3">A3</option>
                            <option value="letter">Letter</option>
                            <option value="original">Original</option>
                        </select>
                    </div>
                    <div class="pdf-field">
                        <label for="optOrientation">Orientation</label>
                        <select id="optOrientation">
                            <option value="portrait" selected>Portrait</option>
                            <option value="landscape">Landscape</option>
                        </select>
                    </div>
                    <div class="pdf-field">
                        <label for="optMargin">Margins</label>
                        <select id="optMargin">
                            <option value="none">None</option>
                            <option value="small" selected>Small</option>
                            <option value="large">Large</option>
                        </select>
                    </div>
                    <div class="pdf-field">
                        <label for="optFit">Fit Image to Page</label>
                        <select id="optFit">
                            <option value="true" selected>Yes (Fit)</option>
                            <option value="false">No</option>
                        </select>
                    </div>
                `;
            } else if (tool.settingsType === 'pdf-to-image') {
                settingsPanel.hidden = false;
                settingsPanel.innerHTML = `
                    <div class="pdf-field">
                        <label for="optDpi">Resolution (DPI)</label>
                        <select id="optDpi">
                            <option value="100">100 DPI (Fast)</option>
                            <option value="150" selected>150 DPI (Standard)</option>
                            <option value="220">220 DPI (High)</option>
                            <option value="300">300 DPI (Print)</option>
                        </select>
                    </div>
                    <div class="pdf-field">
                        <label for="optQuality">Image Quality</label>
                        <select id="optQuality">
                            <option value="75">75%</option>
                            <option value="85" selected>85%</option>
                            <option value="95">95%</option>
                        </select>
                    </div>
                    <div class="pdf-field">
                        <label for="optPages">Page Selection</label>
                        <input type="text" id="optPages" value="all" placeholder="e.g. all or 1-3,5">
                    </div>
                `;
            } else {
                settingsPanel.hidden = true;
                settingsPanel.innerHTML = '';
            }
        }

        function renderFiles() {
            if (!fileListEl) return;
            fileListEl.innerHTML = '';
            const hasFiles = selectedFiles.length > 0;
            if (splitLayout) splitLayout.classList.toggle('has-files', hasFiles);
            if (previewCol) previewCol.hidden = !hasFiles;
            if (fileCountEl) fileCountEl.textContent = String(selectedFiles.length);
            if (clearAllBtn) clearAllBtn.hidden = !hasFiles;
            if (convertBtn) convertBtn.disabled = !hasFiles || isConverting;

            selectedFiles.forEach((file, idx) => {
                const ext = (file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 5);
                const isImage = file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(file.name);
                const thumbHtml = isImage
                    ? `<img src="${URL.createObjectURL(file)}" alt="${file.name}">`
                    : `<span class="pdf-file-ext-badge">${ext}</span>`;

                const item = document.createElement('div');
                item.className = 'pdf-file-item';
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
                });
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
        }

        if (browseBtn && fileInput) {
            browseBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                fileInput.click();
            });
        }
        if (dropzone && fileInput) {
            dropzone.addEventListener('click', () => fileInput.click());
            dropzone.addEventListener('dragover', (e) => {
                e.preventDefault();
                dropzone.classList.add('is-dragover');
            });
            dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
            dropzone.addEventListener('drop', (e) => {
                e.preventDefault();
                dropzone.classList.remove('is-dragover');
                addFiles(e.dataTransfer.files);
            });
            fileInput.addEventListener('change', () => {
                addFiles(fileInput.files);
                fileInput.value = '';
            });
        }

        if (clearAllBtn) {
            clearAllBtn.addEventListener('click', () => {
                selectedFiles = [];
                renderFiles();
                showError('');
            });
        }

        async function pollStatus(jobId) {
            try {
                const res = await fetch(`${getPdfApiBase()}/api/convert/status/${encodeURIComponent(jobId)}`);
                const data = await res.json();
                if (!res.ok) throw new Error(data.detail || 'Status check failed.');

                if (progressStage) progressStage.textContent = data.stage || 'Processing...';
                if (progressFill) progressFill.style.inlineSize = `${data.progress || 25}%`;

                if (data.status === 'completed') {
                    clearInterval(pollTimer);
                    pollTimer = null;
                    isConverting = false;
                    if (progressBox) progressBox.hidden = true;
                    if (resultBox) resultBox.hidden = false;
                    if (resultName) resultName.textContent = data.output_filename || 'converted_file';
                    if (resultSize) resultSize.textContent = formatBytes(data.output_size || 0);
                    if (downloadBtn) {
                        downloadBtn.href = `${getPdfApiBase()}/api/convert/download/${encodeURIComponent(jobId)}`;
                        downloadBtn.download = data.output_filename || 'converted_file';
                    }
                    renderFiles();
                } else if (data.status === 'failed') {
                    clearInterval(pollTimer);
                    pollTimer = null;
                    isConverting = false;
                    if (progressBox) progressBox.hidden = true;
                    showError(data.error || 'Conversion failed.');
                    renderFiles();
                }
            } catch (err) {
                clearInterval(pollTimer);
                pollTimer = null;
                isConverting = false;
                if (progressBox) progressBox.hidden = true;
                showError(err.message || 'Conversion status error.');
                renderFiles();
            }
        }

        if (convertBtn) {
            convertBtn.addEventListener('click', async () => {
                if (!selectedFiles.length || isConverting) return;
                isConverting = true;
                showError('');
                if (resultBox) resultBox.hidden = true;
                if (progressBox) progressBox.hidden = false;
                if (progressStage) progressStage.textContent = 'Uploading files...';
                if (progressFill) progressFill.style.inlineSize = '15%';
                renderFiles();

                const formData = new FormData();
                selectedFiles.forEach((f) => formData.append('files', f));

                const optPageSize = document.getElementById('optPageSize');
                const optOrientation = document.getElementById('optOrientation');
                const optMargin = document.getElementById('optMargin');
                const optFit = document.getElementById('optFit');
                const optDpi = document.getElementById('optDpi');
                const optQuality = document.getElementById('optQuality');
                const optPages = document.getElementById('optPages');

                if (optPageSize) formData.append('page_size', optPageSize.value);
                if (optOrientation) formData.append('orientation', optOrientation.value);
                if (optMargin) formData.append('margin', optMargin.value);
                if (optFit) formData.append('fit_to_page', optFit.value);
                if (optDpi) formData.append('dpi', optDpi.value);
                if (optQuality) formData.append('quality', optQuality.value);
                if (optPages) formData.append('pages', optPages.value || 'all');

                try {
                    const res = await fetch(`${getPdfApiBase()}/api/convert/${encodeURIComponent(slug)}`, {
                        method: 'POST',
                        body: formData,
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.detail || 'Failed to start conversion.');

                    activeJobId = data.job_id;
                    pollTimer = setInterval(() => pollStatus(activeJobId), 500);
                } catch (err) {
                    isConverting = false;
                    if (progressBox) progressBox.hidden = true;
                    showError(err.message || 'Upload failed.');
                    renderFiles();
                }
            });
        }

        if (cancelBtn) {
            cancelBtn.addEventListener('click', async () => {
                if (pollTimer) {
                    clearInterval(pollTimer);
                    pollTimer = null;
                }
                if (activeJobId) {
                    try {
                        await fetch(`${getPdfApiBase()}/api/convert/jobs/${encodeURIComponent(activeJobId)}`, { method: 'DELETE' });
                    } catch (_) {}
                    activeJobId = null;
                }
                isConverting = false;
                if (progressBox) progressBox.hidden = true;
                renderFiles();
            });
        }

        if (convertAnotherBtn) {
            convertAnotherBtn.addEventListener('click', () => {
                selectedFiles = [];
                activeJobId = null;
                if (resultBox) resultBox.hidden = true;
                showError('');
                renderFiles();
            });
        }

        renderSettings();
        renderFiles();
    });
})();
