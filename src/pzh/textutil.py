"""中国語テキストを扱うための小さなユーティリティ群。

中国語は分かち書きをしないため、英語向けの処理をそのまま使うと
「你 好 世 界」のように壊れる。ここに置いた関数は
「CJK同士は空白なしで連結する」という一点を共通の土台にしている。
"""
from __future__ import annotations

import re

# 文末になりうる約物（全角・半角の両方）
SENTENCE_END = "。！？!?；;…"
# 文末約物の直後に続きうる閉じ記号。ここまでを1文に含める。
CLOSERS = "”’』」）)》〉】]"
# 文中の読点。長すぎる文を分割するときの候補位置。
PAUSE = "，、,"

_CJK_RANGES = (
    (0x3400, 0x4DBF),    # CJK拡張A
    (0x4E00, 0x9FFF),    # CJK統合漢字
    (0xF900, 0xFAFF),    # CJK互換漢字
    (0x20000, 0x2A6DF),  # CJK拡張B
)

# 半角 → 全角 の約物変換表（CJKの直後にある場合のみ適用する）
_TO_FULLWIDTH = {",": "，", ".": "。", "?": "？", "!": "！", ":": "：", ";": "；"}

_ASCII_WORD = re.compile(r"[0-9A-Za-z]")


def is_cjk(ch: str) -> bool:
    """漢字なら True。約物・かな・ラテン文字は False。"""
    if not ch:
        return False
    cp = ord(ch)
    return any(lo <= cp <= hi for lo, hi in _CJK_RANGES)


def is_cjk_punct(ch: str) -> bool:
    """全角約物なら True。"""
    return ch in "。！？；：、，…—‘’“”（）《》〈〉【】「」『』·"


def is_wide(ch: str) -> bool:
    """CJK文字または全角約物。空白を入れてはいけない文字。"""
    return is_cjk(ch) or is_cjk_punct(ch)


def count_hanzi(text: str) -> int:
    """漢字の個数。文の長短を測る基準に使う（約物は数えない）。"""
    return sum(1 for ch in text if is_cjk(ch))


def join_tokens(tokens) -> str:
    """トークン列を中国語として正しく連結する。

    境界の両側がラテン文字・数字のときだけ空白を入れる。
    それ以外（漢字同士、漢字と約物など）は空白なしで繋ぐ。
    """
    out = ""
    for tok in tokens:
        tok = (tok or "").strip()
        if not tok:
            continue
        if out and _ASCII_WORD.match(out[-1]) and _ASCII_WORD.match(tok[0]):
            out += " "
        out += tok
    return out


def normalize_indexed(text: str) -> list[tuple[int, str]]:
    """normalize_punct と同じ規則を、元の文字位置を保ったまま適用する。

    戻り値は (元の文字列でのインデックス, 変換後の1文字) の列。
    タイムスタンプ付きの文字列を整形しても、各文字がどの時刻の
    ものだったかを見失わないためにこの形を使う。
    """
    if not text:
        return []

    # 1. CJK の直後にある半角約物を全角へ（1文字→1文字の置換のみ）
    chars = list(text)
    for i, ch in enumerate(chars):
        if ch in _TO_FULLWIDTH and i > 0 and is_wide(chars[i - 1]):
            # 小数点・桁区切りは変換しない（"3.5%" "1,000"）
            nxt = chars[i + 1] if i + 1 < len(chars) else ""
            if ch in ".," and nxt.isdigit():
                continue
            chars[i] = _TO_FULLWIDTH[ch]

    # 2. 空白の整理：両隣のどちらかが全角なら空白は捨てる
    out: list[tuple[int, str]] = []
    for i, ch in enumerate(chars):
        if ch in " \t\u3000":
            prev = out[-1][1] if out else ""
            nxt = chars[i + 1] if i + 1 < len(chars) else ""
            if not prev or not nxt or is_wide(prev) or is_wide(nxt):
                continue
            if out and out[-1][1] == " ":
                continue
            out.append((i, " "))
        else:
            out.append((i, ch))

    # 3. 前後の空白を落とす
    while out and out[0][1] == " ":
        out.pop(0)
    while out and out[-1][1] == " ":
        out.pop()
    return out


def normalize_punct(text: str) -> str:
    """ASRが返した表記ゆれをならす。

    - CJKの直後の半角約物を全角に寄せる（"你好, 世界" → "你好，世界"）
    - CJK文字の間に紛れ込んだ空白を除去する
    - 連続する空白を1つにまとめ、前後の空白を落とす
    """
    return "".join(ch for _, ch in normalize_indexed(text))
