"""mlx-whisper（Apple Silicon の GPU を使う Whisper）。"""
from __future__ import annotations

from . import TEMPERATURES

DEFAULT_MODEL = "mlx-community/whisper-large-v3-mlx"


def run(audio: str, model: str | None = None, language: str = "zh",
        prompt: str | None = None, verbose: bool = False, **_) -> dict:
    import mlx_whisper

    model = model or DEFAULT_MODEL
    result = mlx_whisper.transcribe(
        audio,
        path_or_hf_repo=model,
        language=language,
        task="transcribe",
        word_timestamps=True,
        initial_prompt=prompt,
        # 直前の出力に引きずられて同じ語を繰り返す事故を防ぐ
        condition_on_previous_text=False,
        temperature=TEMPERATURES,
        verbose=verbose or None,
    )

    segments = []
    for i, seg in enumerate(result.get("segments", [])):
        segments.append({
            "id": i,
            "start": float(seg.get("start", 0.0)),
            "end": float(seg.get("end", 0.0)),
            "text": seg.get("text", ""),
            "avg_logprob": float(seg.get("avg_logprob", 0.0)),
            "no_speech_prob": float(seg.get("no_speech_prob", 0.0)),
            "compression_ratio": float(seg.get("compression_ratio", 0.0)),
            "words": [{"word": w.get("word", ""),
                       "start": float(w.get("start", 0.0)),
                       "end": float(w.get("end", 0.0)),
                       "probability": float(w.get("probability", 0.0))}
                      for w in seg.get("words", []) or []],
        })

    return {"engine": "mlx", "model": model,
            "language": result.get("language", language),
            "audio": str(audio),
            "duration": segments[-1]["end"] if segments else 0.0,
            "segments": segments}
