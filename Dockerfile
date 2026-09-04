# Render builds this rather than autodetecting a runtime, because the import
# feature needs real yt-dlp and ffmpeg binaries in the image. See render.yaml,
# which points at this file.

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
#
# **Quantized** small, though, and that is about the box rather than the audio.
# The Render free instance this runs on has 512MB of RAM, and whisper holds the
# whole model plus its compute buffers: a 488MB f16 `small` does not fit beside
# Node, so the gate would OOM in production while passing every test on a
# laptop. q5_1 is the same general model at 190MB — 42MB more than the `base`
# this image used to ship, so the footprint barely moves. q8_0 was the other
# candidate and is 264MB, which puts it back in the same trouble.
#
# Measured with pnpm test:recitation over the same five clips, f16 -> q5_1:
# every clip still classified correctly, negatives unmoved at 0.400, and the
# lowest accepted recitation 0.770 -> 0.709 against a 0.6 bar. So quantizing
# costs ~0.06 of headroom on the positive side only. The case to watch is the
# worst genuine recitation on record — an Abdul Basit mujawwad that scores 0.707
# under f16 small, and would sit near 0.65 here. Still accepted, with less room
# than before. If real recitation ever starts being refused in production, this
# is the first thing to suspect, and the fix is a bigger instance and the f16
# file rather than a lower threshold.
#
# Development keeps the f16 file: the quantization is the one place the two
# environments deliberately differ.
FROM debian:bookworm-slim AS whisper
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
       build-essential cmake git ca-certificates curl python3 python3-pip python3-venv \
  && rm -rf /var/lib/apt/lists/*
# GGML_NATIVE=OFF is load-bearing, and its absence is what broke the first
# working deploy of this image: ggml defaults it ON, described in its own cmake
# as "optimize the build for the current system", which compiles with
# -march=native and bakes in whatever the *builder* CPU offered. Render builds
# and runs on different hardware, so the binary met an instruction its host
# doesn't implement and died instantly — every import refused with
#
#   whisper was killed by SIGILL. Tried 2 times.
#
# Not out of memory, which is what a crash on a 512MB instance looks like from a
# distance. SIGILL is the CPU refusing the instruction, and it fails the same
# way every time on that host while working perfectly on the machine that built
# it.
#
# OFF is not "no optimisation": ggml reads it as "portable rather than native"
# and turns SSE4.2, AVX and AVX2 on explicitly while leaving AVX-512 and the
# newer extensions off. AVX2 has been universal on server x86 for a decade and
# is most of ggml's speed, which matters on an instance this small — what gets
# dropped is precisely the exotic end that a build host may have and a runtime
# host may not.
#
# Pinned for the same reason yt-dlp is pinned below: an unpinned clone of master
# means every rebuild compiles a different ggml with whatever defaults it has
# that week, so a build that worked once is no evidence the next one will.
ARG WHISPER_CPP_VERSION=v1.9.2
RUN git clone --depth 1 --branch "${WHISPER_CPP_VERSION}" \
      https://github.com/ggml-org/whisper.cpp /src \
  && cmake -S /src -B /build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
       -DGGML_NATIVE=OFF \
  && cmake --build /build --config Release -j "$(nproc)" --target whisper-cli
RUN curl -fsSL --retry 3 \
      -o /ggml-small.bin \
      https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin \
  && test -s /ggml-small.bin

# The fine-tune is only published in HuggingFace format, so it is converted here
# rather than downloaded ready-made. Torch and transformers are needed to read
# the weights and are the reason this happens in the builder — none of it ships,
# only the ~148MB .bin that comes out. Apache 2.0, same licence as whisper.cpp.
# The converter is taken from the *same tag* as the binary above, not from
# master. Pulling it from master is what broke detection in every image built
# until now: master's converter emits a ggml the pinned v1.9.2 runtime cannot
# read, so whisper-cli answered "failed to initialize whisper context" for this
# model and only this model. The gate kept working — its model is downloaded
# ready-made rather than converted — so imports were accepted while the ayah
# range silently came back blank, which reads exactly like "detection found
# nothing" rather than like a broken file.
#
# The same reasoning the clone above is pinned for: a converter and a runtime
# are one pairing, and versioning half of it is versioning none of it.
ARG QURAN_MODEL=tarteel-ai/whisper-base-ar-quran
# Three deliberate steps rather than one, because the obvious one-liner fails.
#
# `--index-url` *replaces* PyPI rather than adding to it, so nothing but the
# PyTorch CPU index is reachable while it runs. Debian's pip (23.0) then rejects
# the CPU wheel's typing-extensions on a metadata name check — the Name field
# reads `typing_extensions`, which older pip won't match against
# `typing-extensions` — falls back to building it from source, and needs
# flit_core from a PyPI it can no longer see. The build dies there.
#
# So: upgrade pip first, which normalises those names and takes the wheel; then
# install the pure-Python dependencies from PyPI while PyPI is still in scope;
# and only then reach into the CPU index, which by that point has to serve
# nothing but torch itself. The CPU index is still worth using — the PyPI wheel
# bundles CUDA and is an order of magnitude larger, on a builder that has to
# download it every time.
RUN python3 -m venv /convert \
  && /convert/bin/pip install --no-cache-dir --upgrade pip \
  && /convert/bin/pip install --no-cache-dir \
       typing_extensions filelock sympy networkx jinja2 fsspec setuptools numpy \
  && /convert/bin/pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
  && /convert/bin/pip install --no-cache-dir transformers huggingface_hub
RUN mkdir -p /whisper-assets/whisper/assets \
  && curl -fsSL --retry 3 -o /whisper-assets/whisper/assets/mel_filters.npz \
       https://raw.githubusercontent.com/openai/whisper/main/whisper/assets/mel_filters.npz \
  && curl -fsSL --retry 3 -o /convert-h5-to-ggml.py \
       "https://raw.githubusercontent.com/ggml-org/whisper.cpp/${WHISPER_CPP_VERSION}/models/convert-h5-to-ggml.py" \
  && /convert/bin/python -c "from huggingface_hub import snapshot_download; print(snapshot_download('${QURAN_MODEL}'))" > /model-path \
  && mkdir -p /out \
  && /convert/bin/python /convert-h5-to-ggml.py "$(cat /model-path)" /whisper-assets /out \
  && mv /out/ggml-model.bin /ggml-quran.bin \
  && test -s /ggml-quran.bin

# Prove the converted model actually loads, in the stage that still has the
# binary to prove it with.
#
# `test -s` above only says the file is non-empty, and that was enough to ship
# a model whisper answered "failed to initialize whisper context" for. The
# gate's model is downloaded ready-made rather than converted, so it kept
# working — which meant imports succeeded while the ayah range came back blank,
# indistinguishable from detection legitimately finding nothing. The failure
# was invisible from outside for as long as it existed.
#
# A conversion is a build-time transformation between two formats and belongs
# to whatever produced it, so it is checked where it is produced. Failing here
# is loud and costs a build; failing at runtime was silent and cost the feature.
#
# The fixture is written by python3, not ffmpeg, and is its own step. There is
# no ffmpeg in this stage — it is installed into the final image below, not
# here — so the first version of this check died on `ffmpeg: not found` in 48ms
# and reported it, through the `||` branch, as the model failing to load. Two
# separate failures cannot share one message: a check that fails for reasons
# unrelated to what it checks is worse than no check, because it costs a build
# and names the wrong culprit. Whisper wants 16kHz mono PCM, which the stdlib
# writes without help, so the fixture now depends on nothing this stage lacks.
RUN python3 -c 'import math, struct, wave; \
      w = wave.open("/verify.wav", "wb"); \
      w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); \
      w.writeframes(b"".join(struct.pack("<h", int(16000 * math.sin(2 * math.pi * 200 * n / 16000))) for n in range(16000))); \
      w.close()' \
  && test -s /verify.wav

# Exit code is the whole signal: whisper-cli returns 3 from a null context, which
# is exactly the "failed to initialize whisper context" this exists to catch.
RUN /build/bin/whisper-cli -m /ggml-quran.bin -f /verify.wav \
      -l ar --no-timestamps -np > /verify.log 2>&1 \
  || (echo "=== converted model does not load ==="; cat /verify.log; exit 1)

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

# A container's filesystem is rebuilt on every deploy, so a cookies.txt placed
# by hand (the local-dev workflow YTDLP_COOKIES_FILE documents) wouldn't survive
# one. YTDLP_COOKIES_B64 is the deploy-safe equivalent: put a base64'd
# cookies.txt in the environment once, and every boot rewrites it to disk before
# yt-dlp ever runs. See README's "Adding recitations" section for how to produce
# it.
#
# Cookies are not what answers YouTube's bot check — that judges the calling
# address, and YTDLP_PROXY is what changes it. Cookies still matter for
# Instagram, which gates most reels behind a login regardless of address.
#
# Apply any pending migrations before serving.
CMD ["sh", "-c", "if [ -n \"$YTDLP_COOKIES_B64\" ]; then echo \"$YTDLP_COOKIES_B64\" | base64 -d > /tmp/yt-cookies.txt && export YTDLP_COOKIES_FILE=/tmp/yt-cookies.txt; fi; pnpm exec prisma migrate deploy && pnpm start"]
