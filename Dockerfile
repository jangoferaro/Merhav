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
# What a customer sells is taken out of their own photograph right here, by a small model and at no cost for a picture
# (server/modules/atelier/lift.ts). It is an extra: when it cannot be fetched the image is complete without it, and the
# designer is not offered the tool. Only the processor's part of the runtime is kept.
RUN (ONNXRUNTIME_NODE_INSTALL=skip npm install --no-save --omit=dev onnxruntime-node@1.31.1 \
 && rm -rf node_modules/onnxruntime-node/bin/napi-v*/darwin node_modules/onnxruntime-node/bin/napi-v*/win32 \
 && npm cache clean --force \
 && node scripts/fetch-sam.mjs /models/sam2.1-tiny-int8) \
 || echo "WITHOUT the model that takes a product out of its photograph"
# How far everything in a photograph is, so a film can move into it (server/modules/reel/depth.ts). An extra too.
RUN node scripts/fetch-depth.mjs /models/depth || echo "WITHOUT the model that finds the depth of a photograph"
# Takes a person out of their photograph with every hair, for the short films in a style (server/modules/styles/pictures.ts). An extra too.
RUN node scripts/fetch-person.mjs /models/person || echo "WITHOUT the model that takes a person out of a photograph"
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=3000 \
    SAM_MODEL_DIR=/models/sam2.1-tiny-int8 \
    DEPTH_MODEL_DIR=/models/depth \
    PERSON_MODEL_DIR=/models/person
# Mount a persistent volume at /data (on Railway: a Railway Volume): it holds the SQLite database and the studio's media files.
EXPOSE 3000
# Starts as root only to hand the volume to the "node" user, then runs the server as node (scripts/start.sh).
CMD ["sh", "scripts/start.sh"]
