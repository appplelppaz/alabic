from pzh.textutil import (count_hanzi, join_tokens, normalize_indexed,
                          normalize_punct)


def test_join_keeps_chinese_tight_but_spaces_latin():
    assert join_tokens(["你", "好", "，", "世界"]) == "你好，世界"
    assert join_tokens(["GDP", "增长", "了"]) == "GDP增长了"
    assert join_tokens(["good", "morning"]) == "good morning"


def test_halfwidth_punct_after_hanzi_becomes_fullwidth():
    assert normalize_punct("你好, 世界.") == "你好，世界。"


def test_numbers_keep_halfwidth_punctuation():
    assert normalize_punct("增长了3.5%，约1,000亿") == "增长了3.5%，约1,000亿"


def test_spaces_between_hanzi_are_dropped_latin_spacing_kept():
    assert normalize_punct("这 是 测试 OK now") == "这是测试OK now"


def test_normalize_indexed_maps_back_to_original_positions():
    text = "你好, 世界"
    indexed = normalize_indexed(text)
    assert "".join(ch for _, ch in indexed) == normalize_punct(text)
    # 空白は落ちるので、元の位置は単調増加しつつ飛ぶ
    positions = [i for i, _ in indexed]
    assert positions == sorted(positions)
    assert all(0 <= i < len(text) for i in positions)


def test_count_hanzi_ignores_punctuation_and_latin():
    assert count_hanzi("你好，世界OK") == 4
    assert count_hanzi("") == 0
