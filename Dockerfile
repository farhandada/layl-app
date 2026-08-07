# Railway builds this instead of using nixpacks, because the import feature
# needs real yt-dlp and ffmpeg binaries in the image.
FROM node:24-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl python3 \
  && rm -rf /var/lib/apt/lists/*

# yt-dlp ships a self-contained binary; no pip/venv needed.
RUN curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp \
      -o /usr/local/bin/yt-dlp \
  && chmod a+rx /usr/local/bin/yt-dlp \
  && /usr/local/bin/yt-dlp --version

WORKDIR /app
RUN corepack enable

# The postinstall hook runs `prisma generate`, so the schema and its config
# have to be in place before dependencies are installed.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

# Apply any pending migrations before serving.
CMD ["sh", "-c", "pnpm exec prisma migrate deploy && pnpm start"]
