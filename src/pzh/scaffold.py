"""翻訳データファイル（data_N.py）の雛形を書き出す。

既存スキルが最大の事故として挙げているのが「翻訳のセグメントずれ」。
ID・原文・ピンイン・語彙候補を先に機械で埋めてしまえば、Claude は
既に並んでいる枠の中を埋めるだけになり、ずれが起きる余地が小さくなる。
"""
from __future__ import annotations

from pathlib import Path

from .pinyin_util import sentence_pinyin
from .vocab import candidates

CHUNK = 200
HEADER = '''"""翻訳データ {start}-{end}（全{total}セグメント中）。

各エントリの意味：
    "t" … 自然な日本語訳（意訳。逐語訳にしない）
    "w" … 語彙 3〜6件。[{{"word": "語", "meaning": "日本語の意味", "pos": "品詞"}}]
           reading（ピンイン）は自動で入るので書かなくてよい。
           短文・相槌は空配列 [] のままにする。
    "g" … 文法メモ（日本語で1点だけ）。単純な文は "" のまま。

コメント行の原文・ピンイン・候補は自動生成。編集しないこと。
1セグメント = 1エントリ。分割も結合もしない。
"""

SEGS = {{
'''


def _entry(seg: dict, vocab_limit: int) -> str:
    sid = seg["id"]
    original = seg["original"]
    py = sentence_pinyin(original)
    cands = candidates(original, vocab_limit)
    cand_line = " ".join(
        f'{c["word"]}({c["reading"]}/{c["pos"]})' for c in cands)

    lines = [f"    {sid}: {{  # {original}"]
    lines.append(f"        #   {py}")
    if cand_line:
        lines.append(f"        #   候補: {cand_line}")
    lines.append('        "t": "",')
    lines.append('        "w": [],')
    lines.append('        "g": ""},')
    return "\n".join(lines)


def write_scaffold(segs: list[dict], out_dir: str | Path,
                   chunk: int = CHUNK, vocab_limit: int = 6,
                   overwrite: bool = False) -> list[Path]:
    """data_1.py, data_2.py … を書き出し、作成したパスを返す。"""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    total = len(segs)
    written: list[Path] = []

    for n, i in enumerate(range(0, total, chunk), start=1):
        part = segs[i:i + chunk]
        path = out_dir / f"data_{n}.py"
        if path.exists() and not overwrite:
            written.append(path)
            continue
        body = HEADER.format(start=part[0]["id"], end=part[-1]["id"],
                             total=total)
        body += "\n".join(_entry(s, vocab_limit) for s in part)
        body += "\n}\n"
        path.write_text(body, encoding="utf-8")
        written.append(path)
    return written
