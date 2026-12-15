# ClipOwn PDF Converter Backend Dockerfile for Google Cloud Run
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CLIPOWN_ENV=production \
    PORT=8080

WORKDIR /app

# Install LibreOffice headless for Office->PDF conversions + fonts
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       libreoffice-writer \
       libreoffice-calc \
       libreoffice-impress \
       fonts-dejavu-core \
       fonts-liberation \
       fonts-crosextra-carlito \
       fonts-crosextra-caladea \
       fonts-noto-core \
       ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

COPY app.py converter_engine.py job_store.py ./

RUN useradd -m -u 10001 appuser \
    && chown -R appuser:appuser /app \
    && chmod 1777 /tmp
USER appuser

EXPOSE 8080

CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080}"]
