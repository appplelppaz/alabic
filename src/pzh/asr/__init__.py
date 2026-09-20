"""文字起こしエンジンの受け口。

エンジンごとの差異はここで吸収し、下流には常に同じ形の辞書を渡す：

    {"engine", "model", "language", "audio", "duration",
     "segments": [{"id", "start", "end", "text",
                   "avg_logprob", "no_speech_prob", "compression_ratio",
                   "words": [{"word", "start", "end", "probability"}]}]}
"""
from __future__ import annotations

# 句読点つきの簡体字を促すプロンプト。これが無いと Whisper は
# 中国語で句読点を落としがちで、文分割ができなくなる。
DEFAULT_PROMPT = "以下是一段普通话播客节目的内容。请使用简体中文转写，并加上标点符号。"

# 幻聴・ループを抑えるための共通設定
TEMPERATURES = (0.0, 0.2, 0.4, 0.6, 0.8, 1.0)

ENGINES = ("mlx", "faster-whisper", "whisper-cpp")


def available() -> list[str]:
    """この環境で実際に使えるエンジン名を返す。"""
    found = []
    import importlib.util
    import shutil

    if importlib.util.find_spec("mlx_whisper"):
        found.append("mlx")
    if importlib.util.find_spec("faster_whisper"):
        found.append("faster-whisper")
    if shutil.which("whisper-cli") or shutil.which("main"):
        found.append("whisper-cpp")
    return found


def pick_engine() -> str:
    """使えるエンジンのうち、この機械で最も速いものを選ぶ。"""
    found = available()
    for name in ENGINES:
        if name in found:
            return name
    raise RuntimeError(
        "文字起こしエンジンが見つかりません。setup_mac.sh を実行するか、"
        "`pip install mlx-whisper`（Apple Silicon）を試してください。")


def transcribe(audio: str, engine: str = "auto", model: str | None = None,
               language: str = "zh", prompt: str | None = None,
               **kwargs) -> dict:
    """音声を文字起こしして、共通形式の辞書を返す。"""
    if engine in (None, "auto"):
        engine = pick_engine()
    prompt = DEFAULT_PROMPT if prompt is None else prompt

    if engine == "mlx":
        from .mlx_engine import run
    elif engine == "faster-whisper":
        from .faster_engine import run
    elif engine == "whisper-cpp":
        from .whispercpp_engine import run
    else:
        raise ValueError(f"未知のエンジン: {engine}")

    return run(audio, model=model, language=language, prompt=prompt, **kwargs)
