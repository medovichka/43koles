# Инструменты вырезки и проверки военных объектов (scripts/military/*.py); собирается из scripts/up.sh.
FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libexpat1 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /app/
RUN pip install --no-cache-dir --retries 10 --timeout 120 -r requirements.txt
COPY *.py /app/
ENTRYPOINT ["python", "-u"]
