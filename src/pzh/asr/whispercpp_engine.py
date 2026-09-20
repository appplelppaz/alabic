"""whisper.cpp（Metal）。メモリの少ない機械や、最速を狙うとき用。

whisper-cli の --output-json-full が吐くトークン単位のオフセットを
単語タイムスタンプとして読む。--dtw を渡すとトークン時刻の精度が上がる。
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

DEFAULT_MODEL = os.path.expanduser("~/.cache/whisper.cpp/ggml-large-v3.bin")


def _binary() -> str:
    exe = shutil.which("whisper-cli") or shutil.which("main")
    if not exe:
        raise RuntimeError("whisper-cli が PATH にありません")
    return exe


def run(audio: str, model: str | None = None, language: str = "zh",
        prompt: str | None = None, dtw: str = "large.v3", **_) -> dict:
    model = model or DEFAULT_MODEL
    with tempfile.TemporaryDirectory() as tmp:
        out_base = str(Path(tmp) / "out")
        cmd = [_binary(), "-m", model, "-f", str(audio), "-l", language,
               "--output-json-full", "--output-file", out_base,
               "--max-len", "0", "--print-progress", "false"]
        if prompt:
            cmd += ["--prompt", prompt]
        if dtw:
            cmd += ["--dtw", dtw]
        subprocess.run(cmd, check=True, capture_output=True)
        data = json.loads(Path(out_base + ".json").read_text(encoding="utf-8"))

    segments = []
    for i, seg in enumerate(data.get("transcription", [])):
        off = seg.get("offsets", {})
        words = []
        for tok in seg.get("tokens", []):
            text = tok.get("text", "")
            if not text or text.startswith("[_"):  # 特殊トークンは捨てる
                continue
            t = tok.get("offsets", {})
            words.append({"word": text,
                          "start": t.get("from", off.get("from", 0)) / 1000.0,
                          "end": t.get("to", off.get("to", 0)) / 1000.0,
                          "probability": float(tok.get("p", 0.0) or 0.0)})
        segments.append({
            "id": i,
            "start": off.get("from", 0) / 1000.0,
            "end": off.get("to", 0) / 1000.0,
            "text": seg.get("text", ""),
            "avg_logprob": 0.0, "no_speech_prob": 0.0, "compression_ratio": 0.0,
            "words": words,
        })

    return {"engine": "whisper-cpp", "model": model, "language": language,
            "audio": str(audio),
            "duration": segments[-1]["end"] if segments else 0.0,
            "segments": segments}
