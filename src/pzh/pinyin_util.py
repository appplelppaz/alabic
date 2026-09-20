"""ピンインの自動生成。

ピンインは機械で正確に出せるので、Claude に手書きさせない。
手書きさせないことが、そのままコスト削減と誤りの排除になる。
多音字は pypinyin の語句辞書が文脈で解決する（银行=yín háng, 重庆=chóng qìng）。
"""
from __future__ import annotations

from .textutil import is_cjk, is_cjk_punct

_PINYIN = None


def _engine():
    global _PINYIN
    if _PINYIN is None:
        try:
            from pypinyin import Style, pinyin

            _PINYIN = (pinyin, Style)
        except Exception:
            _PINYIN = False
    return _PINYIN


def _syllables(text: str) -> list[str]:
    eng = _engine()
    if not eng:
        return []
    pinyin, Style = eng
    return [item[0] for item in pinyin(text, style=Style.TONE, errors="default")]


def sentence_pinyin(text: str) -> str:
    """1文ぶんのピンイン。音節を空白区切りにし、約物は直前に付ける。

    漢字以外（英単語・数字）はそのまま残す。
    """
    if not text:
        return ""
    out: list[str] = []
    for tok in _syllables(text):
        tok = tok.strip()
        if not tok:
            continue
        if out and (is_cjk_punct(tok[0]) or tok[0] in ",.!?;:）)]}"):
            out[-1] += tok
        else:
            out.append(tok)
    return " ".join(out)


def word_reading(word: str) -> str:
    """語彙1語ぶんの声調付きピンイン。漢字を含まない語は空文字を返す。"""
    if not word or not any(is_cjk(ch) for ch in word):
        return ""
    return " ".join(s for s in _syllables(word) if s.strip())
