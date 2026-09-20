"""Apple Podcasts 互換の TTML を書き出す。

自前で作った書き起こしを Apple と同じ形式に揃えておくと、
PodcastPlayer や既存の TTML→JSON 変換フローを一切変えずに使える。
単語スパンは jieba の語単位で切るので、語ごとのハイライトにも使える。
"""
from __future__ import annotations

import html
from pathlib import Path

from .segment import Char, Sentence

NS_TT = "http://www.w3.org/ns/ttml"
NS_POD = "http://podcasts.apple.com/transcript-ttml-internal"
NS_TTM = "http://www.w3.org/ns/ttml#metadata"


def format_time(seconds: float) -> str:
    """秒を TTML の HH:MM:SS.mmm 形式へ。"""
    seconds = max(0.0, float(seconds))
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = seconds % 60
    return f"{h:02d}:{m:02d}:{s:06.3f}"


def word_spans(sentence: Sentence) -> list[tuple[str, float, float]]:
    """1文を語単位のスパンへ切り分ける。

    jieba で語に切り、Sentence.chars の文字単位タイムスタンプから
    各語の begin / end を拾う。分かち書きしない中国語でも
    「語ごとの時刻」が取れるのはこの対応づけのおかげ。
    """
    chars: list[Char] = sentence.chars
    text = sentence.text
    if not chars or len(chars) != len(text):
        # 対応が壊れている場合は文全体を1スパンにする（安全側）
        return [(text, sentence.begin, sentence.end)] if text else []

    spans = []
    pos = 0
    for word in _cut(text):
        n = len(word)
        piece = chars[pos:pos + n]
        pos += n
        if not piece or not word.strip():
            continue
        spans.append((word, piece[0].start, piece[-1].end))
    return spans


_JIEBA = None


def _cut(text: str) -> list[str]:
    """jieba で語に切る。未導入の環境では1文字ずつに落とす。"""
    global _JIEBA
    if _JIEBA is None:
        try:
            import jieba

            jieba.setLogLevel(60)
            _JIEBA = jieba
        except Exception:
            _JIEBA = False
    if not _JIEBA:
        return list(text)
    return [w for w in _JIEBA.cut(text, HMM=True) if w]


def render_ttml(sentences: list[Sentence], lang: str = "zh") -> str:
    """文リストから TTML 文字列を組み立てる。1文につき <p> 1つ。"""
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<tt xmlns="{NS_TT}" xmlns:tts="http://www.w3.org/ns/ttml#styling" '
        f'xmlns:ttm="{NS_TTM}" xmlns:podcasts="{NS_POD}" xml:lang="{lang}">',
        "  <body>",
        "    <div>",
    ]
    for s in sentences:
        spans = []
        for word, begin, end in word_spans(s):
            spans.append(
                f'<span podcasts:unit="word" begin="{format_time(begin)}" '
                f'end="{format_time(end)}">{html.escape(word)}</span>')
        lines.append(
            f'      <p begin="{format_time(s.begin)}" end="{format_time(s.end)}">'
            + "".join(spans) + "</p>")
    lines += ["    </div>", "  </body>", "</tt>", ""]
    return "\n".join(lines)


def write_ttml(sentences: list[Sentence], path: str | Path,
               lang: str = "zh") -> Path:
    path = Path(path)
    path.write_text(render_ttml(sentences, lang), encoding="utf-8")
    return path
