# API, worker and migrations: target "app". Java runner service: target "sandbox".
FROM python:3.10-slim AS app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /srv
COPY requirements.txt .
RUN pip install --upgrade "pip>=25" "setuptools>=80" && pip install -r requirements.txt

COPY alembic.ini .
COPY alembic ./alembic
COPY app ./app

RUN groupadd --system --gid 10001 app && useradd --system --uid 10001 --gid app --no-create-home app
USER app

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-server-header"]


# Runs student Java code in throwaway containers through the host's Docker daemon (docker.sock is mounted in).
FROM app AS sandbox
USER root
COPY --from=docker:27-cli /usr/local/bin/docker /usr/local/bin/docker
USER app
EXPOSE 8100
CMD ["uvicorn", "app.sandbox.server:app", "--host", "0.0.0.0", "--port", "8100", "--no-server-header"]
