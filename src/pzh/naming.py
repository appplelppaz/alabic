"""ファイル名からエピソード情報を取り出す。

PodcastPlayer のライブラリは次の命名に揃っている：
    [チャンネル名] エピソードタイトル (YYYYMMDD).mp3 / .ttml / .json
この形から外れたファイルも、親フォルダ名と更新日時で補って受け付ける。
"""
from __future__ import annotations

import datetime as _dt
import re
from pathlib import Path

STEM_RE = re.compile(r"^\[(.+?)\]\s+(.+?)\s+\((\d{8})\)$")


def parse_stem(stem: str) -> tuple[str, str, str] | None:
    """"[Ch] Title (YYYYMMDD)" を (channel, episode, YYYYMMDD) に分解する。"""
    m = STEM_RE.match(stem.strip())
    return (m.group(1), m.group(2), m.group(3)) if m else None


def episode_meta(path: str | Path) -> dict:
    """音声/TTMLのパスから channel・episode・publishDate を推定する。"""
    path = Path(path)
    stem = path.stem
    parsed = parse_stem(stem)
    if parsed:
        channel, episode, raw = parsed
        pub = f"{raw[:4]}-{raw[4:6]}-{raw[6:]}"
    else:
        channel = path.parent.name or "Unknown"
        episode = stem
        try:
            pub = _dt.datetime.fromtimestamp(
                path.stat().st_mtime).strftime("%Y-%m-%d")
        except OSError:
            pub = ""
    return {"channel": channel, "episode": episode, "publishDate": pub,
            "title": f"{channel} - {episode}"}


def sibling(path: str | Path, suffix: str) -> Path:
    """同じディレクトリ・同じ basename で拡張子だけ違うパス。"""
    path = Path(path)
    stem = path.name
    for ext in (".asr.json", ".ttml", ".json", ".mp3", ".m4a", ".wav"):
        if stem.endswith(ext):
            stem = stem[: -len(ext)]
            break
    return path.parent / (stem + suffix)
