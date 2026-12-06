# Build from the repository root (npm workspaces):
#   docker build -f frontend/Dockerfile -t claimhub-web .

# ---- build: the static React app ----
FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace @claimhub/shared --workspace claim-hub-frontend --include-workspace-root

COPY packages/shared packages/shared
COPY frontend frontend
# Show the seeded demo logins on the login page (set to false for a real deployment)
ARG VITE_SHOW_DEMO_LOGINS=true
ENV VITE_SHOW_DEMO_LOGINS=${VITE_SHOW_DEMO_LOGINS}
RUN npm run build --workspace claim-hub-frontend

# ---- runtime: nginx serves the files and forwards /api to the backend ----
FROM nginx:1.27-alpine AS runtime
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
# 127.0.0.1, not localhost: Alpine resolves localhost to IPv6, and nginx listens on IPv4 here
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1/healthz || exit 1
