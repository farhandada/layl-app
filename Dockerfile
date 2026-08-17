# Railway builds this instead of using nixpacks, because the import feature
# needs real yt-dlp and ffmpeg binaries in the image.

# whisper.cpp, built here and copied in below rather than installed into the
# final image, so the compiler and its ~800MB of build dependencies don't ship.
# What lands in the image is one binary and one model.
#
# The recitation gate is the reason this is here at all: without whisper the
# server can't tell a recitation from a podcast, and both the upload and import
# routes refuse what they can't check (see lib/recitation-check.ts). No whisper
# would mean no uploads.
#
# Two models ship, because detection and the gate are different jobs and the
# same model cannot do both well. See VERIFY_MODEL in lib/detect-audio.ts for
# the measurements; the short version is that a Whisper fine-tuned on Qur'anic
# recitation reads mujawwad far better (corpus coverage 0.589 -> 0.907 on the
# worst of three recordings) *because* it is biased toward emitting Qur'anic
# Arabic — which is precisely what the gate must not be, since the gate's whole
# question is how Qur'anic a transcript looks. On non-Qur'an it inflates too: an
# Arabic lecture went 0.400 -> 0.484 against a 0.6 bar.
#
# So: the fine-tune for detection, a general `small` for the gate. `small` and
# not `base` for the gate because base scored an Abdul Basit mujawwad recording
# 0.324 and would have refused it as not being Qur'an; small scores it 0.707.
# That is 487MB in the image rather than 148MB, and it is the difference
# between refusing real recitation and not.
FROM debian:bookworm-slim AS whisper
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
       build-essential cmake git ca-certificates curl python3 python3-pip python3-venv \
  && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 https://github.com/ggml-org/whisper.cpp /src \
  && cmake -S /src -B /build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
  && cmake --build /build --config Release -j "$(nproc)" --target whisper-cli
RUN curl -fsSL --retry 3 \
      -o /ggml-small.bin \
      https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin \
  && test -s /ggml-small.bin

# The fine-tune is only published in HuggingFace format, so it is converted here
# rather than downloaded ready-made. Torch and transformers are needed to read
# the weights and are the reason this happens in the builder — none of it ships,
# only the ~148MB .bin that comes out. Apache 2.0, same licence as whisper.cpp.
ARG QURAN_MODEL=tarteel-ai/whisper-base-ar-quran
RUN python3 -m venv /convert \
  && /convert/bin/pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
  && /convert/bin/pip install --no-cache-dir transformers huggingface_hub numpy
RUN mkdir -p /whisper-assets/whisper/assets \
  && curl -fsSL --retry 3 -o /whisper-assets/whisper/assets/mel_filters.npz \
       https://raw.githubusercontent.com/openai/whisper/main/whisper/assets/mel_filters.npz \
  && curl -fsSL --retry 3 -o /convert-h5-to-ggml.py \
       https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/models/convert-h5-to-ggml.py \
  && /convert/bin/python -c "from huggingface_hub import snapshot_download; print(snapshot_download('${QURAN_MODEL}'))" > /model-path \
  && mkdir -p /out \
  && /convert/bin/python /convert-h5-to-ggml.py "$(cat /model-path)" /whisper-assets /out \
  && mv /out/ggml-model.bin /ggml-quran.bin \
  && test -s /ggml-quran.bin

FROM node:24-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl python3 libgomp1 \
  && rm -rf /var/lib/apt/lists/*

# One binary and two models out of the builder above. WHISPER_BIN and
# WHISPER_MODEL are what lib/detect-audio.ts looks for; without both set it
# falls back to a ~/.cache path that only exists on a development machine.
#
# WHISPER_VERIFY_MODEL is set explicitly and must stay that way. Left unset, the
# gate falls back to WHISPER_MODEL — which here is the Qur'an fine-tune, the one
# model that must never hold the door. It logs loudly if that ever happens, but
# the point is that it shouldn't.
COPY --from=whisper /build/bin/whisper-cli /usr/local/bin/whisper-cli
COPY --from=whisper /ggml-quran.bin /opt/whisper/ggml-quran.bin
COPY --from=whisper /ggml-small.bin /opt/whisper/ggml-small.bin
ENV WHISPER_BIN=/usr/local/bin/whisper-cli
ENV WHISPER_MODEL=/opt/whisper/ggml-quran.bin
ENV WHISPER_VERIFY_MODEL=/opt/whisper/ggml-small.bin
RUN whisper-cli --help > /dev/null 2>&1 || true

# yt-dlp ships a self-contained binary; no pip/venv needed.
#
# Pinned rather than /latest/ because Docker keys this layer on the command
# string: with a URL that never changes, a rebuild reuses the cached layer and
# reinstalls whatever yt-dlp was current the first time it was built. Extraction
# breaks against YouTube every few weeks, so silently shipping a months-old
# binary is the difference between imports working and not. Bump this to
# redeploy against a newer yt-dlp — the version change is what busts the cache.
ARG YTDLP_VERSION=2026.07.04
RUN curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp" \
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

# `next build` collects page data, which imports every route module and so
# lib/prisma.ts, whose connection check throws when DATABASE_URL is unset —
# and no database exists while the image is being built. Nothing queries at
# this stage, only constructs, so an unreachable placeholder is enough.
#
# ARG rather than ENV deliberately: it lives for the build only and never
# reaches the running container, so a real DATABASE_URL still has to be
# supplied at runtime and a missing one still fails loudly instead of
# silently pointing at nowhere.
ARG DATABASE_URL="postgresql://placeholder:placeholder@127.0.0.1:1/placeholder"
RUN pnpm build

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

# Railway's filesystem is wiped on every redeploy, so a cookies.txt placed by
# hand (the local-dev workflow YTDLP_COOKIES_FILE documents) wouldn't survive
# one. YTDLP_COOKIES_B64 is the deploy-safe equivalent: paste a base64'd
# cookies.txt into a Railway variable once, and every boot rewrites it to disk
# before yt-dlp ever runs. See README's "Adding recitations" section for how
# to produce it.
#
# Apply any pending migrations before serving.
CMD ["sh", "-c", "if [ -n \"$YTDLP_COOKIES_B64\" ]; then echo \"$YTDLP_COOKIES_B64\" | base64 -d > /tmp/yt-cookies.txt && export YTDLP_COOKIES_FILE=/tmp/yt-cookies.txt; fi; pnpm exec prisma migrate deploy && pnpm start"]
