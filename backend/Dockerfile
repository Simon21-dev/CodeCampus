# syntax=docker/dockerfile:1
# CodeCampus API (Express + Socket.IO)
FROM node:22-bookworm AS build
WORKDIR /app
COPY package.json package-lock.json ./
# extra_ca: optional CA bundle for TLS-intercepting proxies (see README); never stored in the image
RUN --mount=type=secret,id=extra_ca \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi \
 && npm ci --no-audit --no-fund
COPY prisma ./prisma
RUN npx prisma generate
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-bookworm
WORKDIR /app
# Full (non-slim) image: it ships OpenSSL 3, which the Prisma query engine links against.
ENV NODE_ENV=production
# Dev dependencies are kept on purpose: the Prisma CLI (migrations) and ts-node (demo seed) are needed at start-up.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json tsconfig.json ./
COPY prisma ./prisma
COPY docker-entrypoint.sh /usr/local/bin/
RUN sed -i "s/\r$//" /usr/local/bin/docker-entrypoint.sh && chmod +x /usr/local/bin/docker-entrypoint.sh
USER node
EXPOSE 4000
ENTRYPOINT ["docker-entrypoint.sh"]
