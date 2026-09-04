#!/bin/sh
# Builds the ggml model detection runs on, from the Qur'an-tuned Whisper.
#
#   sh scripts/build-quran-model.sh
#
# Why this exists rather than a curl of a ready-made file: the fine-tune
# (tarteel-ai/whisper-base-ar-quran, Apache 2.0) is only published in
# HuggingFace format, and whisper.cpp needs ggml. The conversion needs torch to
# read the weights, so it happens in a throwaway virtualenv that nothing else
# depends on — the app still shells out to `whisper-cli` exactly as before, and
# no Python reaches the import path.
#
# The Dockerfile no longer performs these steps: it downloads the finished file
# and checks its md5, because converting at build time is what shipped a broken
# model. This script is therefore the only thing that can produce a new one, and
# the md5 pinned in the Dockerfile is what has to change with it. Keep the two
# in step: a detection model that differs between the laptop and the deployment
# means labels that differ too, for no visible reason.
#
# Measured, against three recordings and scored through the app's own detection
# (fraction of the transcript the corpus explains):
#
#                          general base   this model
#   Al-Hashr, 1:48 TikTok      0.784         0.950
#   Al-Baqarah, 24min prayer   0.685         0.862
#   Ash-Shu'ara, 13min         0.589         0.907
#
# The last row is the one that matters most: 0.589 is *below* the gate's 0.6
# bar, so general base scored a real recitation as not being Qur'an.
#
# This model is for detection ONLY. It is trained to emit Qur'anic Arabic, which
# is the opposite of what the recitation gate needs — see VERIFY_MODEL in
# lib/detect-audio.ts before pointing WHISPER_VERIFY_MODEL at it.
set -e

MODEL_ID="${QURAN_MODEL:-tarteel-ai/whisper-base-ar-quran}"
OUT="${WHISPER_MODEL_OUT:-$HOME/.cache/whisper-models/ggml-quran-base.bin}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "==> building $OUT from $MODEL_ID"

python3 -m venv "$WORK/venv"
"$WORK/venv/bin/pip" -q install torch transformers huggingface_hub numpy

mkdir -p "$WORK/assets/whisper/assets"
curl -fsSL --retry 3 -o "$WORK/assets/whisper/assets/mel_filters.npz" \
  https://raw.githubusercontent.com/openai/whisper/main/whisper/assets/mel_filters.npz
curl -fsSL --retry 3 -o "$WORK/convert-h5-to-ggml.py" \
  https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/models/convert-h5-to-ggml.py

SRC="$("$WORK/venv/bin/python" -c "from huggingface_hub import snapshot_download; print(snapshot_download('$MODEL_ID'))")"

# Correct max_length before converting, or the file this writes will not load.
#
# The converter takes n_text_ctx — the decoder context — from config.json's
# `max_length`, which this model sets to 1024. The decoder positional embedding
# it then writes is `max_target_positions`, which is 448. Header and tensor
# disagree, whisper.cpp refuses the model at load with
#
#   whisper_model_load: n_text_ctx    = 1024
#   whisper_init_with_params_no_state: failed to load model
#
# and the caller sees only "failed to initialize whisper context". That is the
# whole of the bug that made detection silently useless in every deployed image
# — not torch, not transformers, not the whisper.cpp version, all of which were
# suspected first. Nothing drifted: the converter has read `max_length` since
# whisper.cpp #2840 (Mar 2025), and this model has carried 1024 since 2022.
#
# Proven rather than argued: with this line the output is byte-identical to the
# model the deployed image pins (md5 cffd47761d6278b8e1b2df734e7a8563) and
# loads under whisper-cli; without it the output is the same 147,951,465 bytes,
# a different file, and aborts on load.
#
# Patched on a copy because the HuggingFace cache is shared and symlinked, and
# rewriting a file in it would corrupt the snapshot for everything else.
cp -RL "$SRC" "$WORK/model"
"$WORK/venv/bin/python" - "$WORK/model/config.json" <<'PATCH'
import json, sys
path = sys.argv[1]
config = json.load(open(path))
config["max_length"] = config["max_target_positions"]
json.dump(config, open(path, "w"), indent=2)
PATCH

# The converter opens its output file without creating the directory first.
mkdir -p "$WORK/out"
"$WORK/venv/bin/python" "$WORK/convert-h5-to-ggml.py" "$WORK/model" "$WORK/assets" "$WORK/out"

mkdir -p "$(dirname "$OUT")"
mv "$WORK/out/ggml-model.bin" "$OUT"
test -s "$OUT"

echo "==> wrote $OUT"
echo "    point WHISPER_MODEL at it, and leave WHISPER_VERIFY_MODEL on a general model."
