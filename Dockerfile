FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=3000
# Mount a persistent volume at /data (on Railway: a Railway Volume): it holds the SQLite database.
EXPOSE 3000
CMD ["npx", "tsx", "server/index.ts"]
