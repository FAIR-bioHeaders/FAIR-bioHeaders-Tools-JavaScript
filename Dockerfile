# SPDX-License-Identifier: MPL-2.0
# Minimal Node.js Alpine runtime image for the FAIR-bioHeaders JavaScript
# package.
#
# This image is a local candidate for FAIR-bioHeaders-Tools-JavaScript#32.
# It is not a published image, release artifact, or deployment. The package's
# rule engine is the FAIR-bioHeaders-Tools core compiled to WebAssembly, installed
# from npm as the exact-pinned `@fair-bioheaders/core` (spec 001); the test stage
# checks the installed engine against `.github/engine-pin.json`. No Rust, Cargo,
# or Python runtime is included.

ARG NODE_IMAGE=node:24-alpine3.22@sha256:191c9f0080fcbbc6547a85dc0ff7988072214a355aabdc1d2ec55a7dae5eea8a
ARG RUNTIME_IMAGE=alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f

FROM ${NODE_IMAGE} AS base
ENV NODE_ENV=production

FROM base AS build
WORKDIR /src
# Copy dependency metadata first for a stable install layer, then the full
# source needed by npm pack (package.json "files" controls tarball contents).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY . .
RUN mkdir -p /out && npm pack --ignore-scripts --pack-destination /out

FROM base AS install
WORKDIR /opt/fair-bioheaders
COPY --from=build /src/package.json /src/package-lock.json /tmp/fbh-lock/
COPY --from=build /out/fair-bioheaders-*.tgz /tmp/fair-bioheaders.tgz
# Install locked production dependencies from the reviewed repository lock in a
# temp dir, then install the actual packed package without re-resolving
# transitive deps. The lock file is retained for provenance/verification.
RUN cd /tmp/fbh-lock \
    && npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && mkdir -p /opt/fair-bioheaders/node_modules \
    && cp -a /tmp/fbh-lock/node_modules/. /opt/fair-bioheaders/node_modules/ \
    && cp /tmp/fbh-lock/package-lock.json /opt/fair-bioheaders/package-lock.json \
    && mkdir -p /tmp/pkg \
    && tar -xzf /tmp/fair-bioheaders.tgz -C /tmp/pkg \
    && mkdir -p /opt/fair-bioheaders/node_modules/fair-bioheaders \
    && cp -a /tmp/pkg/package/. /opt/fair-bioheaders/node_modules/fair-bioheaders/ \
    && printf '{"name":"fair-bioheaders-runtime","private":true,"type":"module"}\n' > /opt/fair-bioheaders/package.json \
    && npm cache clean --force \
    && rm -rf /tmp/fair-bioheaders.tgz /tmp/pkg /tmp/fbh-lock

FROM install AS test
# Exercise the installed package outside the source checkout. The smoke tests
# resolve `fair-bioheaders` from /opt/fair-bioheaders/node_modules.
COPY container/smoke.mjs container/run-smoke.mjs container/check-installed-lock.mjs /opt/fair-bioheaders/
COPY --from=build /src/.github/engine-pin.json /src/scripts/check-engine-pin.mjs /opt/fair-bioheaders/
RUN node /opt/fair-bioheaders/check-installed-lock.mjs \
    && node /opt/fair-bioheaders/check-engine-pin.mjs --pin /opt/fair-bioheaders/engine-pin.json --manifest /opt/fair-bioheaders/node_modules/fair-bioheaders/package.json --lock /opt/fair-bioheaders/package-lock.json --installed /opt/fair-bioheaders/node_modules \
    && node /opt/fair-bioheaders/run-smoke.mjs /opt/fair-bioheaders/smoke.mjs

FROM ${RUNTIME_IMAGE} AS runtime
ARG VERSION=0.0.0
ARG VCS_REF=unknown
ARG BUILD_DATE=unknown
LABEL org.opencontainers.image.title="fair-bioheaders-js" \
      org.opencontainers.image.description="Minimal Node.js Alpine runtime for the FAIR-bioHeaders JavaScript package (engine: @fair-bioheaders/core WebAssembly)" \
      org.opencontainers.image.source="https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-JavaScript" \
      org.opencontainers.image.licenses="MPL-2.0" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.created="${BUILD_DATE}"

# Runtime needs Node.js and its Alpine runtime libraries only; npm/corepack/yarn
# and build tooling are intentionally absent from the final image.
RUN apk add --no-cache libstdc++ libgcc \
    && addgroup -S fbh \
    && adduser -S -G fbh -u 1000 fbh
COPY --from=base /usr/local/bin/node /usr/local/bin/node
COPY --from=test --chown=fbh:fbh /opt/fair-bioheaders/node_modules /opt/fair-bioheaders/node_modules
COPY --from=test --chown=fbh:fbh /opt/fair-bioheaders/package.json /opt/fair-bioheaders/package-lock.json /opt/fair-bioheaders/
RUN chown fbh:fbh /opt/fair-bioheaders

ENV NODE_ENV=production
USER fbh
WORKDIR /opt/fair-bioheaders
# Library image: no CLI is provided by the package. Default command reports the
# installed package identity from the installed location.
CMD ["node", "-e", "import('fair-bioheaders/package.json',{with:{type:'json'}}).then(m=>console.log(m.default.name+'@'+m.default.version)).catch(e=>{console.error(e);process.exit(1)})"]
