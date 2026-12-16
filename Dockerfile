FROM node:22-slim
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package.json package-lock.json ./
RUN npm ci
# Content studio: headless Chromium draws the images and video frames (ffmpeg comes with ffmpeg-static).
RUN npx playwright-core install --with-deps --only-shell chromium \
 && apt-get install -y --no-install-recommends fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*
COPY . .
# Build tools and test runners are left out of what runs: only what the server needs stays.
RUN npm run build && npm prune --omit=dev && npm cache clean --force
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=3000
# Mount a persistent volume at /data (on Railway: a Railway Volume): it holds the SQLite database and the studio's media files.
EXPOSE 3000
# Starts as root only to hand the volume to the "node" user, then runs the server as node (scripts/start.sh).
CMD ["sh", "scripts/start.sh"]
