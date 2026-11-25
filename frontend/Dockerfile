FROM node:22-alpine AS build
WORKDIR /web
COPY package*.json ./
RUN npm ci --no-audit --no-fund --fetch-retries=2
COPY . .
ARG BACKEND_ORIGIN=http://backend:8000
ENV BACKEND_ORIGIN=$BACKEND_ORIGIN NEXT_TELEMETRY_DISABLED=1 OPTIBUD_STANDALONE=1
RUN npm run build
FROM node:22-alpine
WORKDIR /web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 BACKEND_ORIGIN=http://backend:8000
COPY --from=build --chown=node:node /web/.next/standalone/ ./
COPY --from=build --chown=node:node /web/.next/static/ ./.next/static/
COPY --from=build --chown=node:node /web/public/ ./public/
USER node
CMD ["node", "server.js"]
