FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /srv/backend
RUN apt-get update && apt-get install -y --no-install-recommends libpq5 && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml ./
RUN pip install --upgrade pip && pip install .
COPY . .
RUN useradd -r -u 10001 kolesa && mkdir -p /var/lib/kolesa/files && chown -R kolesa /var/lib/kolesa
USER kolesa
EXPOSE 8000
# api:       uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 2 --proxy-headers --forwarded-allow-ips='*'
# worker:    taskiq worker app.workers.broker:broker app.workers.tasks
# scheduler: taskiq scheduler app.workers.broker:scheduler app.workers.schedule
# migrate:   alembic upgrade head
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2", "--proxy-headers", "--forwarded-allow-ips=*"]
