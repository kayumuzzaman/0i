# syntax=docker/dockerfile:1
# Chapter 35: the image for the Python track's health server (health_server.py).
# Not run where the book's outputs were made (no Docker daemon there). The repository's
# run-untested.yml check builds and runs it on GitHub's ubuntu-latest runner: the
# HEALTHCHECK must report healthy, /readyz must answer, and docker stop must exit 0.
#
# Build and run it yourself, from code/py/examples/35:
#   docker build -t kestrel-gateway-py:3.2.0 .
#   docker run --rm -p 8080:8080 -e RELEASE_ID=bdfd0bd4628b kestrel-gateway-py:3.2.0
#   curl -i http://127.0.0.1:8080/readyz
#
# The service calls hosted models over HTTP, so the image needs Python and
# the HTTP client only: no PyTorch, no CUDA, no model weights. Pin the base
# image by digest in production (docker buildx imagetools inspect shows it).

# --- build stage: anything needed to install dependencies stays here ---------
FROM python:3.13-slim AS build
WORKDIR /app
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
# A real service installs its locked dependencies here, for example the
# provider SDK and the web framework, from a lock file copied in first so the
# layer is cached until the lock changes. The lock is exported from uv.lock,
# with hashes and without the dev group, by
# `uv export --frozen --no-dev --no-emit-project -o requirements.lock`:
#   COPY requirements.lock .
#   RUN pip install --no-cache-dir --require-hashes -r requirements.lock
COPY health_server.py config_check.py ./

# --- runtime stage: only what runs -----------------------------------------
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH="/opt/venv/bin:$PATH" PORT=8080
COPY --from=build /opt/venv /opt/venv
COPY --from=build /app /app
WORKDIR /app
# Run as a fixed, unprivileged user, never as root.
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin app
USER 10001
EXPOSE 8080
# The platform's probes call /healthz and /readyz; Docker's own check is a
# fallback for platforms that read HEALTHCHECK.
HEALTHCHECK --interval=10s --timeout=3s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(urllib.request.urlopen('http://127.0.0.1:8080/healthz').status != 200)"
# Exec form, so SIGTERM reaches Python and the server drains.
CMD ["python", "health_server.py", "--serve"]
