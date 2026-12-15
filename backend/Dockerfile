# ClipOwn Backend Dockerfile for Google Cloud Run
# Build with: docker build --platform linux/amd64 -t clipown-backend:latest .

FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CLIPOWN_ENV=production \
    PORT=8080

WORKDIR /app

# Install system FFmpeg, LibreOffice headless, Tesseract OCR + language packs, Ghostscript, fonts, and CA certs
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       ffmpeg \
       libreoffice-writer \
       libreoffice-calc \
       libreoffice-impress \
       tesseract-ocr \
       tesseract-ocr-eng \
       tesseract-ocr-hin \
       tesseract-ocr-tam \
       tesseract-ocr-spa \
       tesseract-ocr-fra \
       tesseract-ocr-deu \
       ghostscript \
       fonts-dejavu-core \
       fonts-liberation \
       fonts-crosextra-carlito \
       fonts-crosextra-caladea \
       fonts-noto-core \
       ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

# Copy backend runtime source files only
COPY app.py extractor.py ffmpeg_utils.py trimmer.py music_router.py pdf_router.py converter_engine.py job_store.py ./
COPY routes ./routes
COPY services ./services
COPY utils ./utils

# Run as non-root user with ownership of /app and clean writable /tmp
RUN useradd -m -u 10001 appuser \
    && chown -R appuser:appuser /app \
    && chmod 1777 /tmp
USER appuser

EXPOSE 8080

# Bind to 0.0.0.0 on Cloud Run's injected PORT (defaults to 8080)
CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080}"]
