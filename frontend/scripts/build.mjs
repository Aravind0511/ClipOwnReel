import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(FRONTEND_ROOT, 'src');
const MUSIC_FRONTEND_DIR = path.resolve(FRONTEND_ROOT, '..', 'music', 'frontend');
const PUBLIC_DIR = path.join(FRONTEND_ROOT, 'public');
const DIST_DIR = path.join(FRONTEND_ROOT, 'dist');

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function normalizeBaseUrl(raw) {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function build() {
  // Load local .env if present (process/CI environment variables take precedence)
  loadEnvFile(path.join(FRONTEND_ROOT, '.env'));

  const apiBaseUrl = normalizeBaseUrl(
    process.env.VITE_API_BASE_URL || process.env.API_BASE_URL || ''
  );
  const pdfApiBaseUrl = normalizeBaseUrl(
    process.env.PDF_API_BASE_URL || process.env.VITE_PDF_API_BASE_URL || ''
  );

  // Clean and recreate dist/
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST_DIR, 'static', 'css'), { recursive: true });
  fs.mkdirSync(path.join(DIST_DIR, 'static', 'js'), { recursive: true });

  // 1. Copy public static assets (images, favicons)
  copyDirRecursive(PUBLIC_DIR, DIST_DIR);

  // 2. Copy CSS & JS sources into dist/static/
  copyDirRecursive(path.join(SRC_DIR, 'css'), path.join(DIST_DIR, 'static', 'css'));
  copyDirRecursive(path.join(SRC_DIR, 'js'), path.join(DIST_DIR, 'static', 'js'));
  if (fs.existsSync(MUSIC_FRONTEND_DIR)) {
    copyDirRecursive(path.join(MUSIC_FRONTEND_DIR, 'css'), path.join(DIST_DIR, 'static', 'css'));
    copyDirRecursive(path.join(MUSIC_FRONTEND_DIR, 'js'), path.join(DIST_DIR, 'static', 'js'));
  }

  // 3. Emit runtime configuration script injected from build environment variables
  const configPayload = { API_BASE_URL: apiBaseUrl, PDF_API_BASE_URL: pdfApiBaseUrl };
  const configScript = `// Auto-generated at build time by scripts/build.mjs\nwindow.__CLIPOWN_CONFIG__ = Object.freeze(${JSON.stringify(configPayload, null, 2)});\n`;
  fs.writeFileSync(path.join(DIST_DIR, 'config.js'), configScript, 'utf8');

  // 4. Process HTML pages and ensure config.js loads before page scripts
  const htmlPages = ['index.html', 'reels.html', 'products.html', 'tools.html', 'pdf.html'];
  for (const page of htmlPages) {
    const srcPath = path.join(SRC_DIR, page);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing source HTML page: src/${page}`);
    }
    let html = fs.readFileSync(srcPath, 'utf8');
    if (!html.includes('config.js')) {
      html = html.replace('</body>', '    <script src="config.js"></script>\n</body>');
    }
    // Ensure config.js is loaded before app.js / home.js / youtube.js
    html = html.replace(
      /(<script\s+src=["']static\/js\/(?:app|home|youtube|shared-nav)\.js[^"']*["']><\/script>)/i,
      (match) => (html.includes('<script src="config.js"></script>\n    ' + match) ? match : `<script src="config.js"></script>\n    ${match}`)
    );
    // Deduplicate config.js if both matched
    const cfgMatches = html.match(/<script src="config\.js"><\/script>/g) || [];
    if (cfgMatches.length > 1) {
      let seen = false;
      html = html.replace(/<script src="config\.js"><\/script>\s*/g, (m) => {
        if (!seen) { seen = true; return m; }
        return '';
      });
    }
    fs.writeFileSync(path.join(DIST_DIR, page), html, 'utf8');
  }

  const musicSrc = path.join(MUSIC_FRONTEND_DIR, 'music.html');
  if (fs.existsSync(musicSrc)) {
    let musicHtml = fs.readFileSync(musicSrc, 'utf8');
    const musicScriptPattern = /(<script\s+src=["']static\/js\/music\.js[^"']*["']><\/script>)/i;
    if (musicScriptPattern.test(musicHtml)) {
      musicHtml = musicHtml.replace(
        musicScriptPattern,
        '<script src="config.js"></script>\n    $1'
      );
    }
    fs.writeFileSync(path.join(DIST_DIR, 'music.html'), musicHtml, 'utf8');
  }

  // 4b. Generate dedicated SEO pages under dist/pdf/<slug>.html
  const pdfTemplatePath = path.join(SRC_DIR, 'pdf-tool.html');
  if (fs.existsSync(pdfTemplatePath)) {
    const pdfTemplate = fs.readFileSync(pdfTemplatePath, 'utf8');
    const pdfOutDir = path.join(DIST_DIR, 'pdf');
    fs.mkdirSync(pdfOutDir, { recursive: true });
    const pdfTools = [
      ['merge-pdf', 'Merge PDF', 'Merge PDF Files Online Free | ClipOwn', 'Combine multiple PDFs in the exact order you want with drag-and-drop.'],
      ['split-pdf', 'Split PDF', 'Split PDF Pages Online Free | ClipOwn', 'Split a PDF into individual pages or custom page ranges (ZIP download).'],
      ['remove-pdf-pages', 'Remove PDF Pages', 'Remove Pages from PDF Online Free | ClipOwn', 'Select and delete unwanted pages from your PDF document.'],
      ['extract-pdf-pages', 'Extract PDF Pages', 'Extract PDF Pages Online Free | ClipOwn', 'Extract selected pages or ranges into a brand-new PDF file.'],
      ['organize-pdf', 'Organize PDF', 'Organize PDF Pages Online Free | ClipOwn', 'Reorder, rotate, and delete PDF pages visually in one workspace.'],
      ['rotate-pdf', 'Rotate PDF', 'Rotate PDF Pages Online Free | ClipOwn', 'Rotate all or selected PDF pages by 90, 180, or 270 degrees.'],
      ['reorder-pdf', 'Reorder PDF Pages', 'Reorder PDF Pages Online Free | ClipOwn', 'Drag and drop PDF pages into a new custom sequence.'],
      ['compress-pdf', 'Compress PDF', 'Compress PDF Online Free | ClipOwn', 'Reduce PDF file size with Low, Recommended, or High compression.'],
      ['edit-pdf', 'Edit PDF', 'Edit PDF Annotations & Text Online Free | ClipOwn', 'Add text, highlights, underlines, shapes, sticky notes, and drawings.'],
      ['add-page-numbers', 'Add Page Numbers', 'Add Page Numbers to PDF Online Free | ClipOwn', 'Insert customizable page numbers with position, alignment, and format.'],
      ['add-text', 'Add Text to PDF', 'Add Text to PDF Online Free | ClipOwn', 'Insert custom text with font size, color, and exact page placement.'],
      ['add-images', 'Add Images to PDF', 'Add Images to PDF Online Free | ClipOwn', 'Insert PNG, JPG, or WEBP images onto selected PDF pages.'],
      ['crop-pdf', 'Crop PDF', 'Crop PDF Pages Online Free | ClipOwn', 'Trim margins and adjust visible page boundaries on selected or all pages.'],
      ['highlight-pdf', 'Highlight PDF', 'Highlight PDF Online Free | ClipOwn', 'Highlight key regions on PDF pages with custom highlight colors.'],
      ['annotate-pdf', 'Annotate PDF', 'Annotate PDF Online Free | ClipOwn', 'Add sticky notes, arrows, rectangles, circles, and freehand drawings.'],
      ['sign-pdf', 'Sign PDF', 'Sign PDF Online Free | ClipOwn', 'Draw or upload your signature image and place it onto your PDF.'],
      ['protect-pdf', 'Protect PDF', 'Password Protect PDF Online Free | ClipOwn', 'Encrypt your PDF document with a strong AES-256 password.'],
      ['ocr-pdf', 'OCR PDF', 'OCR PDF to Searchable Text Online Free | ClipOwn', 'Recognize text in scanned PDFs and create searchable PDF documents.'],
      ['jpg-to-pdf', 'JPG to PDF', 'JPG to PDF Converter Online Free | ClipOwn', 'Convert JPG images into a clean, high-quality PDF document in seconds.'],
      ['jpeg-to-pdf', 'JPEG to PDF', 'JPEG to PDF Converter Online Free | ClipOwn', 'Turn JPEG photos into a printable PDF with custom page size and margins.'],
      ['png-to-pdf', 'PNG to PDF', 'PNG to PDF Converter Online Free | ClipOwn', 'Convert transparent or lossless PNG images into a single PDF file.'],
      ['webp-to-pdf', 'WEBP to PDF', 'WEBP to PDF Converter Online Free | ClipOwn', 'Convert modern WEBP images into a universally readable PDF document.'],
      ['word-to-pdf', 'Word to PDF', 'Word to PDF Converter Online Free | ClipOwn', 'Convert DOC and DOCX Word documents to PDF while preserving layout.'],
      ['excel-to-pdf', 'Excel to PDF', 'Excel to PDF Converter Online Free | ClipOwn', 'Convert XLS and XLSX spreadsheets into clean, shareable PDF tables.'],
      ['powerpoint-to-pdf', 'PowerPoint to PDF', 'PowerPoint to PDF Converter Online Free | ClipOwn', 'Convert PPT and PPTX slide decks into high-resolution PDF slides.'],
      ['html-to-pdf', 'HTML to PDF', 'HTML to PDF Converter Online Free | ClipOwn', 'Render HTML web pages and snippets into clean A4 PDF documents.'],
      ['txt-to-pdf', 'TXT to PDF', 'TXT to PDF Converter Online Free | ClipOwn', 'Convert plain text (.txt) files into paginated PDF documents.'],
      ['pdf-to-jpg', 'PDF to JPG', 'PDF to JPG Converter Online Free | ClipOwn', 'Extract PDF pages as high-resolution JPG images (single or ZIP).'],
      ['pdf-to-png', 'PDF to PNG', 'PDF to PNG Converter Online Free | ClipOwn', 'Convert PDF pages into lossless PNG images with custom DPI.'],
      ['pdf-to-word', 'PDF to Word', 'PDF to Word Converter Online Free | ClipOwn', 'Convert PDF documents into editable DOCX Word files.'],
      ['pdf-to-excel', 'PDF to Excel', 'PDF to Excel Converter Online Free | ClipOwn', 'Extract tables and structured data from PDF into XLSX spreadsheets.'],
      ['pdf-to-powerpoint', 'PDF to PowerPoint', 'PDF to PowerPoint Converter Online Free | ClipOwn', 'Turn PDF pages into editable PPTX PowerPoint slides.'],
      ['pdf-to-txt', 'PDF to TXT', 'PDF to TXT Converter Online Free | ClipOwn', 'Extract clean UTF-8 plain text from any PDF document.'],
    ];
    for (const [slug, title, seoTitle, seoDesc] of pdfTools) {
      const rendered = pdfTemplate
        .replace(/\{\{SLUG\}\}/g, slug)
        .replace(/\{\{TITLE\}\}/g, title)
        .replace(/\{\{SEO_TITLE\}\}/g, seoTitle)
        .replace(/\{\{SEO_DESCRIPTION\}\}/g, seoDesc);
      fs.writeFileSync(path.join(pdfOutDir, `${slug}.html`), rendered, 'utf8');
    }
  }

  // 5. Verify required output assets exist in dist/
  const requiredOutputs = [
    'index.html',
    'reels.html',
    'products.html',
    'tools.html',
    'pdf.html',
    'pdf/jpg-to-pdf.html',
    'pdf/pdf-to-word.html',
    'pdf/merge-pdf.html',
    'pdf/compress-pdf.html',
    'pdf/protect-pdf.html',
    'pdf/ocr-pdf.html',
    'music.html',
    'config.js',
    'favicon.ico',
    'favicon.png',
    'static/css/styles.css',
    'static/css/shared-nav.css',
    'static/css/home.css',
    'static/css/pdf.css',
    'static/css/music.css',
    'static/js/app.js',
    'static/js/home.js',
    'static/js/url-detector.js',
    'static/js/shared-nav.js',
    'static/js/pdf-tools-config.js',
    'static/js/pdf-nav.js',
    'static/js/pdf-preview.js',
    'static/js/pdf-converter.js',
    'static/js/music.js',
    'static/js/jszip.min.js',
    'static/images/clipown-logo.jpg',
    'static/images/favicon.ico',
    'static/images/favicon.png',
  ];
  for (const rel of requiredOutputs) {
    const target = path.join(DIST_DIR, rel);
    if (!fs.existsSync(target)) {
      throw new Error(`Build verification failed: missing output file ${rel}`);
    }
  }

  // 6. Verify dist/config.js accurately reflects current environment (no stale URLs)
  const emittedConfig = fs.readFileSync(path.join(DIST_DIR, 'config.js'), 'utf8');
  if (!emittedConfig.includes(`"API_BASE_URL": ${JSON.stringify(apiBaseUrl)}`)) {
    throw new Error('Build verification failed: dist/config.js API_BASE_URL mismatch');
  }
  if (!apiBaseUrl && /https?:\/\//i.test(emittedConfig)) {
    throw new Error('Build verification failed: dist/config.js contains stale URL while API_BASE_URL is unset');
  }

  console.log(
    `[ClipOwn Frontend] Built dist/ cleanly (${requiredOutputs.length} core assets verified, API_BASE_URL=${apiBaseUrl || '<same-origin>'})`
  );
}

build();
