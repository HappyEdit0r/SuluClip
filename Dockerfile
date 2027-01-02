FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY worker.mjs /app/worker.mjs
USER node
CMD ["node", "/app/worker.mjs"]
