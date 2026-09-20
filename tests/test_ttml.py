import json

from conftest import FIXTURES
from pzh.parse_ttml_zh import parse_ttml_zh, to_seconds
from pzh.postprocess import postprocess
from pzh.segment import build_sentences
from pzh.ttml_writer import format_time, render_ttml, word_spans, write_ttml


def _sentences():
    raw = json.loads((FIXTURES / "sample_raw.asr.json").read_text("utf-8"))
    return build_sentences(postprocess(raw)["segments"])


def test_format_time():
    assert format_time(0) == "00:00:00.000"
    assert format_time(3661.5) == "01:01:01.500"


def test_word_spans_follow_jieba_and_keep_timing():
    sents = _sentences()
    spans = word_spans(sents[0])
    assert "".join(w for w, _, _ in spans) == sents[0].text
    assert spans[0][1] == sents[0].begin
    assert spans[-1][2] == sents[0].end
    for _, begin, end in spans:
        assert begin <= end


def test_round_trip_preserves_text_and_timing(tmp_path):
    sents = _sentences()
    path = tmp_path / "e.ttml"
    write_ttml(sents, path, lang="zh")

    lang, segs = parse_ttml_zh(str(path))
    assert lang == "zh"
    assert [s["original"] for s in segs] == [s.text for s in sents]
    assert [s["id"] for s in segs] == list(range(1, len(sents) + 1))
    for parsed, sent in zip(segs, sents):
        assert abs(to_seconds(parsed["begin"]) - sent.begin) < 0.002
        assert abs(to_seconds(parsed["end"]) - sent.end) < 0.002


def test_parser_splits_a_multi_sentence_paragraph(tmp_path):
    """Apple の TTML は1つの <p> に複数文を詰めてくる。文ごとに分けること。"""
    words = "大家好。今天很冷。"
    spans = "".join(
        f'<span podcasts:unit="word" begin="00:00:0{i}.000" '
        f'end="00:00:0{i + 1}.000">{ch}</span>'
        for i, ch in enumerate(words))
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<tt xmlns="http://www.w3.org/ns/ttml" '
        'xmlns:podcasts="http://podcasts.apple.com/transcript-ttml-internal" '
        'xml:lang="zh"><body><div>'
        f'<p begin="00:00:00.000" end="00:00:09.000">{spans}</p>'
        "</div></body></tt>")
    path = tmp_path / "apple.ttml"
    path.write_text(xml, encoding="utf-8")

    _, segs = parse_ttml_zh(str(path))
    assert [s["original"] for s in segs] == ["大家好。", "今天很冷。"]
    assert segs[0]["end"] == "00:00:04.000"
    assert segs[1]["begin"] == "00:00:04.000"


def test_parser_handles_paragraph_without_word_spans(tmp_path):
    xml = (
        '<tt xmlns="http://www.w3.org/ns/ttml" xml:lang="zh"><body><div>'
        '<p begin="00:00:01.000" end="00:00:05.000">你好世界。</p>'
        "</div></body></tt>")
    path = tmp_path / "plain.ttml"
    path.write_text(xml, encoding="utf-8")

    lang, segs = parse_ttml_zh(str(path))
    assert lang == "zh"
    assert segs == [{"id": 1, "begin": "00:00:01.000", "end": "00:00:05.000",
                     "original": "你好世界。"}]
