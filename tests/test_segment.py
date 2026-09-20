import json

from conftest import FIXTURES
from pzh.postprocess import postprocess
from pzh.segment import build_sentences, char_stream


def _chars(text, start=0.0, step=0.3):
    return [{"word": ch, "start": start + i * step, "end": start + (i + 1) * step}
            for i, ch in enumerate(text)]


def _asr(text, start=0.0, step=0.3, **kw):
    words = _chars(text, start, step)
    return {"text": text, "start": start, "end": words[-1]["end"],
            "words": words, **kw}


def test_one_asr_segment_splits_into_sentences():
    sents = build_sentences([_asr("第一句话在这里。第二句话在那边。")])
    assert [s.text for s in sents] == ["第一句话在这里。", "第二句话在那边。"]
    assert sents[0].end <= sents[1].begin


def test_sentence_spanning_two_asr_segments_is_rejoined():
    a = _asr("今天我们要聊的话题是", 0.0)
    b = _asr("中国的新能源汽车产业。", a["end"])
    sents = build_sentences([a, b])
    assert [s.text for s in sents] == ["今天我们要聊的话题是中国的新能源汽车产业。"]
    assert sents[0].begin == 0.0


def test_long_silence_breaks_a_sentence():
    a = _asr("这一段话没有句号", 0.0)
    b = _asr("下一段完全独立的话。", a["end"] + 3.0)
    assert len(build_sentences([a, b])) == 2


def test_overlong_run_is_split_at_a_comma():
    text = "我们先看第一点，" * 8 + "结束。"
    sents = build_sentences([_asr(text)])
    assert len(sents) > 1
    assert all(s.hanzi <= 70 for s in sents)


def test_short_fragment_merges_into_previous_incomplete_sentence():
    a = _asr("中国的新能源汽车产", 0.0)
    b = _asr("业。", a["end"])
    assert [s.text for s in build_sentences([a, b])] == ["中国的新能源汽车产业。"]


def test_timestamps_are_monotonic_and_text_matches_chars():
    raw = json.loads((FIXTURES / "sample_raw.asr.json").read_text("utf-8"))
    sents = build_sentences(postprocess(raw)["segments"])
    prev = -1.0
    for s in sents:
        assert s.begin <= s.end
        assert s.begin >= prev - 1e-6
        prev = s.begin
        # TTMLの単語スパンはこの一致に依存している
        assert len(s.text) == len(s.chars)
        assert s.text == "".join(c.ch for c in s.chars)


def test_char_stream_falls_back_to_segment_timing_without_words():
    stream = char_stream([{"text": "四个汉字", "start": 0.0, "end": 4.0}])
    assert len(stream) == 4
    assert stream[0].start == 0.0
    assert abs(stream[-1].end - 4.0) < 1e-6


def test_low_confidence_propagates_to_the_sentence():
    sents = build_sentences([_asr("这段听不太清楚。", low_confidence=True)])
    assert sents[0].low_confidence is True


def test_merged_sentence_keeps_text_and_chars_in_sync():
    """結合後も1文字対応が壊れないこと（TTMLの単語スパンが依存している）。"""
    a = _asr("这是一个没有结束的句", 0.0)
    b = _asr("子。", a["end"])
    s = build_sentences([a, b])[0]
    assert len(s.text) == len(s.chars)
    assert s.text == "".join(c.ch for c in s.chars)
