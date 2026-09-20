"""中国語に対応した TTML パーサ。

既存スキルの parse_ttml.py は単語を空白で連結するため、中国語では
「你 好 世 界」になってしまう。ここでは中国語の規則で連結し、
文末約物（。！？；…）で文に分割する。英語まじりの箇所では
ラテン文字同士の間にだけ空白を入れる。

戻り値の形は既存の parse_ttml と同じ (lang, segments)。
segments の各要素は id / begin / end / original を持つ。
"""
from __future__ import annotations

import xml.etree.ElementTree as ET

from .textutil import CLOSERS, SENTENCE_END, join_tokens, normalize_punct

NS_TT = "http://www.w3.org/ns/ttml"
NS_POD = "http://podcasts.apple.com/transcript-ttml-internal"


def norm_time(t: str) -> str:
    """TTMLのタイムスタンプを HH:MM:SS.mmm に揃える。"""
    t = (t or "0").strip().rstrip("s")
    parts = t.split(":")
    if len(parts) == 1:
        secs = float(parts[0])
    elif len(parts) == 2:
        secs = int(parts[0]) * 60 + float(parts[1])
    else:
        secs = int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
    h = int(secs // 3600)
    m = int((secs % 3600) // 60)
    return f"{h:02d}:{m:02d}:{secs % 60:06.3f}"


def to_seconds(t: str) -> float:
    h, m, s = norm_time(t).split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)


def _tokens(p_el) -> list[dict]:
    """<p> の中の単語スパンを、時刻つきで取り出す。"""
    p_begin, p_end = p_el.get("begin", ""), p_el.get("end", "")
    toks = []
    for span in p_el.iter(f"{{{NS_TT}}}span"):
        if span.get(f"{{{NS_POD}}}unit") != "word":
            continue
        w = (span.text or "").strip()
        if w:
            toks.append({"word": w,
                         "begin": span.get("begin") or p_begin,
                         "end": span.get("end") or p_end})
    if not toks:
        raw = "".join(p_el.itertext()).strip()
        if raw:
            toks = [{"word": raw, "begin": p_begin, "end": p_end}]
    return toks


def _split(tokens: list[dict]) -> list[list[dict]]:
    """トークン列を文末約物で文に切る。"""
    out, cur = [], []
    for i, tok in enumerate(tokens):
        cur.append(tok)
        w = tok["word"].rstrip(CLOSERS)
        if w and w[-1] in SENTENCE_END:
            nxt = tokens[i + 1]["word"] if i + 1 < len(tokens) else ""
            if nxt and nxt[0] in CLOSERS:
                continue
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return out


def parse_ttml_zh(path: str):
    """TTML を読み、(lang, segments) を返す。

    segments は 1文 = 1要素。id は 1 始まりの通し番号。
    """
    root = ET.parse(path).getroot()
    lang = root.get("{http://www.w3.org/XML/1998/namespace}lang", "zh")
    body = root.find(f".//{{{NS_TT}}}body")

    segs, sid = [], 0
    if body is None:
        return lang, segs

    for div in body.findall(f"{{{NS_TT}}}div"):
        for p in div.findall(f"{{{NS_TT}}}p"):
            toks = _tokens(p)
            if not toks:
                continue
            for sent in _split(toks):
                text = normalize_punct(join_tokens(t["word"] for t in sent))
                if not text:
                    continue
                sid += 1
                segs.append({"id": sid,
                             "begin": norm_time(sent[0]["begin"]),
                             "end": norm_time(sent[-1]["end"]),
                             "original": text})
    return lang, segs


if __name__ == "__main__":
    import json
    import sys

    lang, segs = parse_ttml_zh(sys.argv[1])
    print(f"lang={lang}, {len(segs)} segments")
    for s in segs[:10]:
        print(json.dumps(s, ensure_ascii=False))
