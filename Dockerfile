# ECHO — Organizational Memory. Two stages: build the React UI, then a slim Python runtime.
FROM node:24-slim AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    ECHO_DATA_DIR=/data ECHO_UI_DIR=/app/ui ECHO_SAMPLES_DIR=/app/samples ECHO_HOST=0.0.0.0
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY echo/ ./echo/
COPY samples/manifest.json ./samples/manifest.json
COPY samples/docs/ ./samples/docs/
COPY samples/live/ ./samples/live/
COPY adapt/policies/ ./adapt/policies/
COPY adapt/results/ ./adapt/results/
COPY adapt/manifest.json ./adapt/manifest.json
COPY adapt/verifier/sets/ ./adapt/verifier/sets/
COPY --from=ui /ui/dist ./ui
RUN useradd --create-home --uid 10001 echo && mkdir -p /data && chown echo /data
USER echo
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD python -c "import os,urllib.request,sys; sys.exit(0 if urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",\"8000\")}/health',timeout=4).status==200 else 1)"
CMD ["python", "-m", "echo.api"]
