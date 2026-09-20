#!/usr/bin/env bash
# Mac に pzh の実行環境を用意する。
#
#   ./setup_mac.sh
#
# Apple Silicon では mlx-whisper（GPU）を、それ以外では faster-whisper（CPU）を入れる。
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v python3 >/dev/null; then
  echo "python3 が見つかりません。Xcode Command Line Tools か Homebrew の python を入れてください。" >&2
  exit 1
fi

if [ ! -d .venv ]; then
  echo "==> 仮想環境を作成"
  python3 -m venv .venv
fi
# shellcheck disable=SC1091
source .venv/bin/activate

echo "==> 基本パッケージ"
pip install --quiet --upgrade pip setuptools wheel
pip install --quiet -e ".[dev]"

ARCH="$(uname -m)"
if [ "$ARCH" = "arm64" ]; then
  echo "==> Apple Silicon 向けに mlx-whisper を導入"
  pip install --quiet "mlx-whisper>=0.4.2"
else
  echo "==> Intel Mac 向けに faster-whisper を導入"
  pip install --quiet "faster-whisper>=1.1.0"
fi

# 音声の読み込みに ffmpeg が要る
if ! command -v ffmpeg >/dev/null; then
  if command -v brew >/dev/null; then
    echo "==> ffmpeg を導入"
    brew install ffmpeg
  else
    echo "!! ffmpeg が見つかりません。 brew install ffmpeg を実行してください。" >&2
  fi
fi

echo
echo "==> 環境確認"
pzh doctor || true
echo
echo "使い方:  source .venv/bin/activate && pzh all \"[チャンネル] タイトル (YYYYMMDD).mp3\""
