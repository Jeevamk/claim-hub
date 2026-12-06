# Build from the repository root (npm workspaces):
#   docker build -f backend/Dockerfile -t claimhub-api .

# ---- build: compile the shared engines and the API ----
FROM node:22-bookworm-slim AS build
WORKDIR /app

# Manifests first, so dependency installs are cached until a manifest changes.
# Every workspace manifest is needed for `npm ci` to accept the lockfile.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace @claimhub/shared --workspace claim-hub-backend --include-workspace-root

COPY packages/shared packages/shared
COPY backend backend
RUN npm run build --workspace claim-hub-backend

# ---- runtime: production dependencies and compiled JavaScript only ----
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --omit=dev --workspace @claimhub/shared --workspace claim-hub-backend --include-workspace-root \
  && npm cache clean --force

COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/backend/dist backend/dist

# Uploaded documents live on a volume; the app runs as the unprivileged node user
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
ENV UPLOAD_DIR=/app/uploads PORT=5000
EXPOSE 5000

HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "backend/dist/server.js","sh", "-c", "NODE_ENV=development node backend/dist/seed/index.js --if-empty && exec node backend/dist/server.js"]
