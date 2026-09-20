"""ASR生出力のクリーニング。

Whisper 系の中国語書き起こしには、英語では滅多に出ない固有のノイズがある：

1. 繁体字と簡体字が混ざる（モデルは学習データに引きずられて繁体を出す）
2. 無音・BGM区間に、学習データ由来の定型句を幻聴として吐く
   （"请不吝点赞 订阅 转发 打赏支持明镜与点点栏目" など）
3. 同じ語句をひたすら繰り返すループに陥る

ここではその3つを落とし、さらに信頼度の低いセグメントに印をつけて
あとから人間（または Claude）が見直せるようにする。
"""
from __future__ import annotations

import re

from .textutil import count_hanzi, normalize_punct

# 無音区間に現れる定型の幻聴。セグメント全体がこれらに該当するときだけ落とす。
HALLUCINATION_PATTERNS = [
    r"请不吝(点赞|赐教)",
    r"点赞.{0,6}订阅.{0,6}(转发|分享)",
    r"打赏支持",
    r"明镜与点点栏目",
    r"字幕(由|志愿者|提供|组).{0,20}(Amara|amara|社区|社群|提供)",
    r"(由|由\s*)?Amara\.org",
    r"^\W*(谢谢(大家的)?(观看|收看|聆听)|感谢(您的)?(观看|收看))\W*$",
    r"^\W*请(订阅|关注)(我的)?(频道|节目)\W*$",
    r"优优独播剧场",
    r"YoYo Television",
    r"MING\s*PAO",
    r"^\W*(Thanks? for watching|Subscribe.{0,20}channel)\W*$",
    r"^\W*ご視聴ありがとうございました\W*$",
    r"^\W*(本字幕|本视频).{0,10}(提供|制作)\W*$",
]
_HALLUCINATION_RE = [re.compile(p, re.IGNORECASE) for p in HALLUCINATION_PATTERNS]

# Whisper 自身がループ検知に使う圧縮率の閾値
COMPRESSION_RATIO_LIMIT = 2.4
# 無音確率がこれを超え、かつ尤度が低いセグメントは幻聴とみなす
NO_SPEECH_LIMIT = 0.6
LOGPROB_DROP_LIMIT = -1.0
# ここを下回ると「要確認」の印をつける（落とはしない）
LOGPROB_REVIEW_LIMIT = -0.7

_PUNCT_RE = re.compile(r"[^\w一-鿿]+")


def to_simplified(text: str) -> str:
    """繁体字を簡体字へ。opencc が無い環境では素通しする。"""
    conv = _converter()
    return conv.convert(text) if conv else text


_CONV = None
_CONV_TRIED = False


def _converter():
    global _CONV, _CONV_TRIED
    if not _CONV_TRIED:
        _CONV_TRIED = True
        try:
            import opencc

            _CONV = opencc.OpenCC("t2s")
        except Exception:
            _CONV = None
    return _CONV


def looks_repetitive(text: str, min_repeats: int = 4) -> bool:
    """同じ短い語句の繰り返しだけで出来ているか（ASRのループ）。"""
    core = _PUNCT_RE.sub("", text)
    if len(core) < 8:
        return False
    for size in range(1, len(core) // min_repeats + 1):
        unit = core[:size]
        repeats = 1
        while core[repeats * size:(repeats + 1) * size] == unit:
            repeats += 1
        if repeats >= min_repeats and repeats * size >= len(core) * 0.7:
            return True
    return False


def hallucination_reason(segment: dict) -> str | None:
    """幻聴と判断した理由を返す。問題なければ None。"""
    text = (segment.get("text") or "").strip()
    if not text:
        return "empty"
    for pat in _HALLUCINATION_RE:
        if pat.search(text):
            return f"pattern:{pat.pattern}"
    if looks_repetitive(text):
        return "repetition"
    if segment.get("compression_ratio", 0) > COMPRESSION_RATIO_LIMIT:
        return "compression_ratio"
    if (segment.get("no_speech_prob", 0) > NO_SPEECH_LIMIT
            and segment.get("avg_logprob", 0) < LOGPROB_DROP_LIMIT):
        return "no_speech"
    return None


def _clean_words(words, simplified: bool):
    out = []
    for w in words or []:
        text = (w.get("word") or "").strip()
        if simplified:
            text = to_simplified(text)
        if not text:
            continue
        out.append({**w, "word": text})
    return out


def postprocess(asr: dict, simplified: bool = True) -> dict:
    """ASR結果をクリーニングし、除去したものを report に残して返す。"""
    kept, dropped = [], []
    for seg in asr.get("segments", []):
        text = normalize_punct(to_simplified(seg.get("text", "")) if simplified
                               else seg.get("text", ""))
        seg = {**seg, "text": text,
               "words": _clean_words(seg.get("words"), simplified)}

        reason = hallucination_reason(seg)
        if reason:
            dropped.append({"start": seg.get("start"), "end": seg.get("end"),
                            "text": text, "reason": reason})
            continue

        seg["low_confidence"] = seg.get("avg_logprob", 0.0) < LOGPROB_REVIEW_LIMIT
        kept.append(seg)

    return {
        **asr,
        "segments": kept,
        "report": {
            "kept": len(kept),
            "dropped": len(dropped),
            "dropped_segments": dropped,
            "low_confidence": sum(1 for s in kept if s["low_confidence"]),
            "hanzi": sum(count_hanzi(s["text"]) for s in kept),
        },
    }
