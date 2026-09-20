"""faster-whisper（CTranslate2）。Intel Mac や CPU 実行のフォールバック。"""
from __future__ import annotations

from . import TEMPERATURES

DEFAULT_MODEL = "large-v3"


def run(audio: str, model: str | None = None, language: str = "zh",
        prompt: str | None = None, compute_type: str = "int8",
        device: str = "auto", **_) -> dict:
    from faster_whisper import WhisperModel

    model = model or DEFAULT_MODEL
    whisper = WhisperModel(model, device=device, compute_type=compute_type)
    seg_iter, info = whisper.transcribe(
        audio,
        language=language,
        word_timestamps=True,
        initial_prompt=prompt,
        condition_on_previous_text=False,
        temperature=list(TEMPERATURES),
        # 無音区間を先に落としておくと幻聴がかなり減る
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
    )

    segments = []
    for i, seg in enumerate(seg_iter):
        segments.append({
            "id": i,
            "start": float(seg.start),
            "end": float(seg.end),
            "text": seg.text or "",
            "avg_logprob": float(getattr(seg, "avg_logprob", 0.0) or 0.0),
            "no_speech_prob": float(getattr(seg, "no_speech_prob", 0.0) or 0.0),
            "compression_ratio": float(
                getattr(seg, "compression_ratio", 0.0) or 0.0),
            "words": [{"word": w.word, "start": float(w.start),
                       "end": float(w.end),
                       "probability": float(getattr(w, "probability", 0.0) or 0.0)}
                      for w in (seg.words or [])],
        })

    return {"engine": "faster-whisper", "model": model,
            "language": getattr(info, "language", language),
            "audio": str(audio),
            "duration": float(getattr(info, "duration", 0.0)) or (
                segments[-1]["end"] if segments else 0.0),
            "segments": segments}
