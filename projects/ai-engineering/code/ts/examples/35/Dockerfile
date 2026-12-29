# syntax=docker/dockerfile:1
# Chapter 35: the image for the TypeScript track's health server (health_server.ts).
# Not run where the book's outputs were made (no Docker daemon there). The repository's
# run-untested.yml check builds and runs it on GitHub's ubuntu-latest runner: the
# HEALTHCHECK must report healthy, /readyz must answer, and docker stop must exit 0.
#
# Build and run it yourself, from code/ts/examples/35:
#   docker build -t kestrel-gateway-ts:3.2.0 .
#   docker run --rm -p 8080:8080 -e RELEASE_ID=bdfd0bd4628b kestrel-gateway-ts:3.2.0
#   curl -i http://127.0.0.1:8080/readyz
#
# The service calls hosted models over HTTP, so the image needs Node and the
# HTTP client only. Node 26 runs .ts files directly by stripping the types, so
# there is no compile step for this file. Pin the base image by digest in
# production.

# --- build stage: install production dependencies only ----------------------
FROM node:26-slim AS build
WORKDIR /app
# A real service installs its locked dependencies here, copied in first so
# the layer is cached until the lock changes. Node 25 and later no longer ship
# Corepack, so install pnpm itself (the version in package.json) with npm:
#   COPY package.json pnpm-lock.yaml ./
#   RUN npm install -g pnpm@12.18.0 && pnpm install --frozen-lockfile --prod
COPY health_server.ts config_check.ts ./

# --- runtime stage: only what runs -----------------------------------------
FROM node:26-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build /app /app
# The official Node images ship an unprivileged "node" user; use it.
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Exec form, so SIGTERM reaches Node and the server drains.
CMD ["node", "health_server.ts", "--serve"]
