"""TTML と翻訳データから PodcastPlayer 用 JSON を組み立てる。

出力スキーマは既存の ttml-to-json スキルと同一。中国語ソースなので
セグメントに pinyin、語彙に reading が必ず入る — どちらも自動生成。
"""
from __future__ import annotations

import importlib.util
import json
import re
from pathlib import Path

from .naming import episode_meta, sibling
from .parse_ttml_zh import parse_ttml_zh
from .pinyin_util import sentence_pinyin, word_reading

DATA_RE = re.compile(r"^data_(\d+)\.py$")
# 雛形が各エントリの脇に書き残した原文コメント： "    12: {  # 原文…"
ENTRY_COMMENT_RE = re.compile(r"^\s*(\d+):\s*\{\s*#\s*(.+?)\s*$")


def load_segs(data_dir: str | Path) -> dict[int, dict]:
    """data_*.py を番号順に読み込み、SEGS を1つの辞書に統合する。

    同じセグメントIDが複数のファイルに現れたらエラーにする
    （分割ファイルの取り違えを早い段階で捕まえるため）。
    """
    data_dir = Path(data_dir)
    if not data_dir.is_dir():
        return {}

    files = sorted(
        (p for p in data_dir.iterdir() if DATA_RE.match(p.name)),
        key=lambda p: int(DATA_RE.match(p.name).group(1)))

    merged: dict[int, dict] = {}
    for path in files:
        spec = importlib.util.spec_from_file_location(f"_pzh_{path.stem}", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        segs = getattr(module, "SEGS", {})
        dupes = set(segs) & set(merged)
        if dupes:
            raise ValueError(
                f"{path.name}: セグメントIDが他のファイルと重複しています: "
                f"{sorted(dupes)[:10]}")
        merged.update(segs)
    return merged


def alignment_errors(data_dir: str | Path, segs: list[dict]) -> list[str]:
    """翻訳データが TTML とずれていないかを照合する。

    雛形は各エントリの脇に原文をコメントとして書き込んでいる。
    そのコメントと TTML の原文を突き合わせれば、「翻訳が1つずれた」という
    いちばん怖い事故を機械的に捕まえられる。

    コメントが無いファイル（手書きなど）は照合できないので黙って飛ばす。
    """
    data_dir = Path(data_dir)
    if not data_dir.is_dir():
        return []

    originals = {s["id"]: s["original"] for s in segs}
    errors: list[str] = []
    for path in sorted(data_dir.glob("data_*.py")):
        for line in path.read_text(encoding="utf-8").splitlines():
            m = ENTRY_COMMENT_RE.match(line)
            if not m:
                continue
            sid, comment = int(m.group(1)), m.group(2)
            expected = originals.get(sid)
            if expected is None:
                errors.append(
                    f"{path.name}: id={sid} は TTML に存在しません")
            elif comment != expected:
                errors.append(
                    f"{path.name}: id={sid} の原文コメントが TTML と一致しません\n"
                    f"      TTML    : {expected}\n"
                    f"      データ  : {comment}")
    return errors


def _words(entry: dict) -> list[dict]:
    out = []
    for w in entry.get("w", []) or []:
        word = w.get("word", "")
        out.append({
            "word": word,
            "reading": w.get("reading") or word_reading(word),
            "meaning": w.get("meaning", ""),
            "pos": w.get("pos", ""),
        })
    return out


def build(ttml_path: str | Path, data_dir: str | Path | None = None,
          out_path: str | Path | None = None, strict: bool = True) -> dict:
    """TTML + data_*.py → JSON を生成し、書き出して中身を返す。

    strict のとき、原文コメントと TTML がずれていれば書き出さずに失敗する。
    """
    ttml_path = Path(ttml_path)
    data_dir = Path(data_dir) if data_dir else ttml_path.parent / (
        ttml_path.stem + ".data")
    out_path = Path(out_path) if out_path else sibling(ttml_path, ".json")

    lang, segs = parse_ttml_zh(str(ttml_path))

    misaligned = alignment_errors(data_dir, segs)
    if misaligned and strict:
        raise ValueError("翻訳データが TTML とずれています:\n  "
                         + "\n  ".join(misaligned))

    table = load_segs(data_dir)

    out_segments = []
    for seg in segs:
        entry = table.get(seg["id"], {})
        obj = {
            "id": seg["id"],
            "begin": seg["begin"],
            "end": seg["end"],
            "original": seg["original"],
            "translation": entry.get("t", ""),
            "words": _words(entry),
            "grammar": entry.get("g", ""),
        }
        if lang.startswith("zh"):
            obj["pinyin"] = entry.get("p") or sentence_pinyin(seg["original"])
        out_segments.append(obj)

    meta = episode_meta(ttml_path)
    output = {
        "metadata": {
            "title": meta["title"],
            "channel": meta["channel"],
            "episode": meta["episode"],
            "publishDate": meta["publishDate"],
            "sourceLanguage": lang,
            "targetLanguage": "ja",
        },
        "segments": out_segments,
    }

    out_path.write_text(
        json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    return output
