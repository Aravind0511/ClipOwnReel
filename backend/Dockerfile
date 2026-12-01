# ClipOwn Backend Dockerfile for Zoho Catalyst AppSail (Custom Docker Runtime) / VPS
# Build with: docker build --platform linux/amd64 -t clipown-backend:latest .

FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CLIPOWN_ENV=production \
    X_ZOHO_CATALYST_LISTEN_PORT=9000

WORKDIR /app

# Install system FFmpeg and root CA certificates required for HTTPS media extraction & muxing
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

# Copy backend source
COPY app.py extractor.py ffmpeg_utils.py trimmer.py ./

# Create non-root runtime user and ensure writable /tmp for transient media/cookie files
RUN useradd -m -u 10001 appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 9000

# Bind to 0.0.0.0 on AppSail's dynamic port (X_ZOHO_CATALYST_LISTEN_PORT) or PORT fallback
CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${X_ZOHO_CATALYST_LISTEN_PORT:-${PORT:-9000}}"]
