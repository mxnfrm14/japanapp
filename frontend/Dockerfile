# syntax=docker/dockerfile:1

# ---- Build stage ----
FROM node:22-alpine AS build
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9 --activate

# Dependency layer (cached while the lockfile is unchanged)
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .

# Public, non-secret: same-origin URL, proxied to the backend by nginx
ENV VITE_API_BASE_URL=/api
# Feature flags (baked at build time; .env is excluded by .dockerignore)
ENV VITE_FEATURE_PASSWORD_RESET=true
ENV VITE_FEATURE_OAUTH_GOOGLE=true
ENV VITE_FEATURE_EMAIL_VERIFICATION=true
RUN pnpm build

# ---- Runtime stage ----
FROM nginxinc/nginx-unprivileged:stable-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
