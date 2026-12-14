# syntax=docker/dockerfile:1
# CodeCampus multi-language sandbox image.
# One image holds every supported toolchain so the worker needs a single `docker run`
# per submission. Isolation (no network, CPU/memory/PID limits, read-only root, non-root
# user, dropped capabilities) is enforced by the worker's `docker run` flags.
#
# Build:  docker build -t codecampus-sandbox:latest worker/sandbox
# Behind a TLS-intercepting proxy (some college networks), pass its CA bundle as a build
# secret (it is used only during the npm step and is not stored in the image):
#   docker build --secret id=extra_ca,src=proxy-ca.crt -t codecampus-sandbox:latest worker/sandbox
FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    NODE_PATH=/usr/local/lib/node_modules

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      gcc g++ libc6-dev \
      openjdk-21-jdk-headless \
      python3 \
      nodejs npm \
      time coreutils ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN --mount=type=secret,id=extra_ca \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi \
 && npm install -g typescript@5.6 @types/node@22 \
 && npm cache clean --force \
 && rm -rf /root/.npm

COPY run.sh /usr/local/bin/cc-run
RUN sed -i "s/\r$//" /usr/local/bin/cc-run && chmod 755 /usr/local/bin/cc-run \
 && useradd --uid 10001 --create-home --shell /usr/sbin/nologin runner \
 && mkdir -p /box && chown runner:runner /box

USER runner
WORKDIR /box
ENTRYPOINT ["/usr/local/bin/cc-run"]
