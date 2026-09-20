import json

from conftest import FIXTURES
from pzh.postprocess import (hallucination_reason, looks_repetitive,
                             postprocess, to_simplified)


def test_traditional_is_converted():
    assert to_simplified("這是繁體字測試") == "这是繁体字测试"


def test_known_hallucination_is_detected():
    assert hallucination_reason(
        {"text": "请不吝点赞 订阅 转发 打赏支持明镜与点点栏目"})
    assert hallucination_reason({"text": "字幕由 Amara.org 社区提供"})
    assert hallucination_reason({"text": "今天我们聊中国经济。"}) is None


def test_repetition_loop_is_detected():
    assert looks_repetitive("好的好的好的好的")
    assert not looks_repetitive("今天天气很好，我们出去走走吧")


def test_low_confidence_is_flagged_not_dropped():
    out = postprocess({"segments": [
        {"text": "那么明年的走势会怎么样呢？", "avg_logprob": -0.85,
         "no_speech_prob": 0.1, "compression_ratio": 1.2},
    ]})
    assert out["report"]["dropped"] == 0
    assert out["segments"][0]["low_confidence"] is True


def test_fixture_is_cleaned_end_to_end():
    raw = json.loads((FIXTURES / "sample_raw.asr.json").read_text("utf-8"))
    out = postprocess(raw)
    texts = [s["text"] for s in out["segments"]]

    assert out["report"]["dropped"] == 2          # 幻聴とループ
    assert all("点赞" not in t for t in texts)
    assert all("好的好的" not in t for t in texts)
    assert "今天我们要聊的话题是中国的新能源汽车产业。" in texts   # 簡体字化
    assert "那么，明年的走势会怎么样呢？" in texts              # 約物の全角化
