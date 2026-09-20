"""生成した JSON の検算。

狙いは一つ、「翻訳が1セグメントずれた JSON を世に出さないこと」。
ずれは目視では気づきにくいので、機械で見つかる異常を全部拾う。
"""
from __future__ import annotations

import json
from pathlib import Path

from .textutil import count_hanzi

# 訳文が原文に対して極端に短い/長いときの比率のしきい値
RATIO_MIN, RATIO_MAX = 0.25, 6.0
# 1セグメントの長さがこれを超えると字幕として追いにくい
MAX_DURATION = 25.0


def _sec(t: str) -> float:
    try:
        h, m, s = t.split(":")
        return int(h) * 3600 + int(m) * 60 + float(s)
    except (ValueError, AttributeError):
        return -1.0


def check(json_path: str | Path, ttml_segments: int | None = None) -> dict:
    """JSON を検証し、{errors, warnings, stats} を返す。"""
    data = json.loads(Path(json_path).read_text(encoding="utf-8"))
    segs = data.get("segments", [])
    errors: list[str] = []
    warnings: list[str] = []

    meta = data.get("metadata", {})
    for key in ("title", "channel", "episode", "sourceLanguage", "targetLanguage"):
        if not meta.get(key):
            warnings.append(f"metadata.{key} が空です")

    if ttml_segments is not None and ttml_segments != len(segs):
        errors.append(
            f"セグメント数が TTML と一致しません: TTML={ttml_segments} JSON={len(segs)}")

    is_zh = str(meta.get("sourceLanguage", "")).startswith("zh")
    prev_end = -1.0
    empty_tr = 0

    for i, s in enumerate(segs):
        sid = s.get("id")
        if sid != i + 1:
            errors.append(f"id が連番ではありません: 位置{i + 1} に id={sid}")

        begin, end = _sec(s.get("begin", "")), _sec(s.get("end", ""))
        if begin < 0 or end < 0:
            errors.append(f"id={sid}: 時刻の書式が不正です")
        else:
            if end < begin:
                errors.append(f"id={sid}: end が begin より前です")
            if begin < prev_end - 0.05:
                warnings.append(f"id={sid}: 前のセグメントと時刻が重なっています")
            if end - begin > MAX_DURATION:
                warnings.append(
                    f"id={sid}: {end - begin:.1f}秒と長すぎます（分割を検討）")
            prev_end = max(prev_end, end)

        if not s.get("original", "").strip():
            errors.append(f"id={sid}: original が空です")

        tr = (s.get("translation") or "").strip()
        if not tr:
            empty_tr += 1
        else:
            src_len = count_hanzi(s.get("original", "")) or 1
            ratio = len(tr) / src_len
            if not (RATIO_MIN <= ratio <= RATIO_MAX) and src_len >= 5:
                warnings.append(
                    f"id={sid}: 訳文の長さが不自然です（原文{src_len}字 / 訳{len(tr)}字）"
                    " — ずれの可能性")

        if is_zh:
            py = s.get("pinyin")
            if py is None:
                errors.append(f"id={sid}: pinyin がありません")
            elif count_hanzi(s.get("original", "")) and not py.strip():
                errors.append(f"id={sid}: pinyin が空です")

        for w in s.get("words", []):
            if not w.get("word"):
                errors.append(f"id={sid}: word が空の語彙エントリがあります")
                continue
            if not w.get("meaning"):
                warnings.append(f"id={sid}: 「{w['word']}」の meaning が空です")
            if is_zh and not w.get("reading"):
                warnings.append(f"id={sid}: 「{w['word']}」の reading が空です")

    if empty_tr:
        errors.append(f"訳文が空のセグメントが {empty_tr} 件あります")

    return {
        "errors": errors,
        "warnings": warnings,
        "stats": {
            "segments": len(segs),
            "translated": len(segs) - empty_tr,
            "with_vocab": sum(1 for s in segs if s.get("words")),
            "with_grammar": sum(1 for s in segs if (s.get("grammar") or "").strip()),
            "duration": prev_end,
        },
    }


def format_report(result: dict) -> str:
    st = result["stats"]
    lines = [
        f"セグメント: {st['segments']}  訳済み: {st['translated']}  "
        f"語彙あり: {st['with_vocab']}  文法メモ: {st['with_grammar']}  "
        f"長さ: {st['duration'] / 60:.1f}分",
    ]
    for e in result["errors"]:
        lines.append(f"  ERROR   {e}")
    for w in result["warnings"][:40]:
        lines.append(f"  WARN    {w}")
    extra = len(result["warnings"]) - 40
    if extra > 0:
        lines.append(f"  … 警告があと {extra} 件")
    if not result["errors"]:
        lines.append("  ✓ 致命的な問題はありません")
    return "\n".join(lines)
