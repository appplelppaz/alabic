"""ASRの出力を、字幕として使える「1文＝1セグメント」に組み直す。

Whisper が返すセグメントは30秒窓の都合で切れており、文の途中で分断されたり
逆に複数の文が1つに詰め込まれたりする。字幕としてはどちらも読みにくいので、
文字単位のタイムスタンプに落としてから、句読点を手がかりに文へ組み直す。
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .textutil import (CLOSERS, PAUSE, SENTENCE_END, count_hanzi,
                       normalize_indexed)

# 1文の目安。これを超えたら読点で切る。
MAX_HANZI = 38
# ここを超えたら読点が無くても強制的に切る。
HARD_MAX_HANZI = 70
# これ未満の文は前後と結合する。
MIN_HANZI = 4
# これ以上の無音があれば、句点が無くても文の切れ目とみなす。
GAP_SECONDS = 1.5


@dataclass
class Char:
    ch: str
    start: float
    end: float


@dataclass
class Sentence:
    text: str
    begin: float
    end: float
    chars: list[Char] = field(default_factory=list)
    low_confidence: bool = False

    @property
    def hanzi(self) -> int:
        return count_hanzi(self.text)


def _spread(text: str, start: float, end: float) -> list[Char]:
    """文字列を [start, end] に等間隔で割り付ける。"""
    n = len(text)
    if n == 0:
        return []
    if end is None or start is None or end <= start:
        end = (start or 0.0) + 0.001 * n
    step = (end - start) / n
    return [Char(ch, start + i * step, start + (i + 1) * step)
            for i, ch in enumerate(text)]


def char_stream(asr_segments) -> list[Char]:
    """ASRセグメント列を文字単位のタイムスタンプ列へ平坦化する。

    単語タイムスタンプがあればそれを文字へ割り付け、無ければ
    セグメント全体の時間を本文の文字数で按分する。
    """
    chars: list[Char] = []
    for seg in asr_segments:
        words = seg.get("words") or []
        if words:
            for w in words:
                chars.extend(_spread(w.get("word", ""),
                                     w.get("start"), w.get("end")))
        else:
            chars.extend(_spread(seg.get("text", ""),
                                 seg.get("start"), seg.get("end")))
    return chars


def _flush(buf: list[Char], low_conf: bool = False) -> Sentence | None:
    """文字バッファを1文にまとめる。空白だけなら捨てる。

    本文の整形は normalize_indexed を通すので、整形後の各文字が
    元のどのタイムスタンプに対応するかが保たれる。TTMLの単語スパンは
    この対応関係に頼っている。
    """
    raw = "".join(c.ch for c in buf)
    chars = [Char(ch, buf[i].start, buf[i].end)
             for i, ch in normalize_indexed(raw)]
    meaningful = [c for c in chars if c.ch.strip()]
    if not meaningful:
        return None
    return Sentence(text="".join(c.ch for c in chars),
                    begin=meaningful[0].start, end=meaningful[-1].end,
                    chars=chars, low_confidence=low_conf)


def build_sentences(asr_segments, max_hanzi: int = MAX_HANZI,
                    min_hanzi: int = MIN_HANZI,
                    gap_seconds: float = GAP_SECONDS) -> list[Sentence]:
    """クリーニング済みASRセグメントから文リストを作る。"""
    # 低信頼フラグを文字位置で引けるようにしておく
    chars: list[Char] = []
    low_flags: list[bool] = []
    for seg in asr_segments:
        before = len(chars)
        chars.extend(char_stream([seg]))
        low_flags.extend([bool(seg.get("low_confidence"))] * (len(chars) - before))

    sentences: list[Sentence] = []
    buf: list[Char] = []
    buf_low = False

    for i, c in enumerate(chars):
        # 長い無音は文の切れ目。ただし極端に短い断片は作らない。
        if buf and c.start - buf[-1].end > gap_seconds \
                and count_hanzi("".join(x.ch for x in buf)) >= min_hanzi:
            s = _flush(buf, buf_low)
            if s:
                sentences.append(s)
            buf, buf_low = [], False

        buf.append(c)
        buf_low = buf_low or low_flags[i]
        acc = "".join(x.ch for x in buf)
        n = count_hanzi(acc)

        if c.ch in SENTENCE_END:
            # 直後の閉じ括弧・閉じ引用符までを1文に含める
            nxt = chars[i + 1].ch if i + 1 < len(chars) else ""
            if nxt in CLOSERS:
                continue
            s = _flush(buf, buf_low)
            if s:
                sentences.append(s)
            buf, buf_low = [], False
        elif c.ch in CLOSERS and len(buf) >= 2 and buf[-2].ch in SENTENCE_END:
            s = _flush(buf, buf_low)
            if s:
                sentences.append(s)
            buf, buf_low = [], False
        elif c.ch in PAUSE and n >= max_hanzi:
            s = _flush(buf, buf_low)
            if s:
                sentences.append(s)
            buf, buf_low = [], False
        elif n >= HARD_MAX_HANZI:
            s = _flush(buf, buf_low)
            if s:
                sentences.append(s)
            buf, buf_low = [], False

    s = _flush(buf, buf_low)
    if s:
        sentences.append(s)

    return _merge_short(sentences, min_hanzi, gap_seconds)


def _merge_short(sentences: list[Sentence], min_hanzi: int,
                 gap_seconds: float) -> list[Sentence]:
    """短すぎる断片を前後の文へ吸収させる。

    相槌（"对。" "嗯。"）は字幕としては独立していてよいが、
    文の途中が切れただけの断片は読みにくいので繋ぎ直す。
    """
    merged: list[Sentence] = []
    for s in sentences:
        if (merged and s.hanzi < min_hanzi
                and s.begin - merged[-1].end <= gap_seconds
                and merged[-1].hanzi + s.hanzi <= HARD_MAX_HANZI
                and not _is_complete(merged[-1].text)):
            prev = merged[-1]
            # _flush を通すことで、結合後も text と chars の1文字対応が保たれる
            joined = _flush(prev.chars + s.chars,
                            prev.low_confidence or s.low_confidence)
            merged[-1] = joined if joined else prev
        else:
            merged.append(s)
    return merged


def _is_complete(text: str) -> bool:
    """文末約物で終わっていて、それ自体で1文として成立しているか。"""
    t = text.rstrip(CLOSERS).rstrip()
    return bool(t) and t[-1] in SENTENCE_END and count_hanzi(text) >= MIN_HANZI
