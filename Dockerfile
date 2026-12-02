# Self-contained image: nginx (SPA + /api reverse proxy) and uvicorn in one container.
# Build from the repo root after `npm run build` in app/frontend:
#   docker build -t zhipin-agent:$(date +%Y%m%d) .
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends nginx \
    && rm -rf /var/lib/apt/lists/* /etc/nginx/sites-enabled/default

WORKDIR /app/backend

COPY app/backend/requirements.txt ./
RUN pip install -r requirements.txt

COPY app/backend/ ./
COPY app/frontend/dist /app/frontend/dist
COPY app/frontend/image_manifest.json /app/frontend/image_manifest.json

# The .env ships inside the image. Its sqlite path is relative to the working
# directory, which is not persistent, so point it at the /app/data volume instead.
RUN sed -i 's|^DATABASE_URL=.*|DATABASE_URL=sqlite+aiosqlite:////app/data/zhipin.db|' .env \
    && mkdir -p /app/data logs

COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY docker/entrypoint.sh docker/bootstrap_db.py /app/docker/
RUN chmod +x /app/docker/entrypoint.sh

EXPOSE 80
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1/health', timeout=3).status == 200 else 1)"

ENTRYPOINT ["/app/docker/entrypoint.sh"]
