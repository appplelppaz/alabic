from pzh.pinyin_util import sentence_pinyin, word_reading
from pzh.vocab import candidates


def test_heteronyms_resolved_by_context():
    assert "yín háng" in sentence_pinyin("他在银行工作")
    py = sentence_pinyin("重庆的重量")
    assert "chóng qìng" in py and "zhòng liàng" in py


def test_punctuation_sticks_to_previous_syllable():
    assert sentence_pinyin("你好，世界。") == "nǐ hǎo， shì jiè。"


def test_latin_and_digits_pass_through():
    assert "GDP" in sentence_pinyin("今年GDP增长了5.2%。")
    assert word_reading("GDP") == ""


def test_word_reading_is_tone_marked():
    assert word_reading("不可避免") == "bù kě bì miǎn"


def test_vocabulary_prefers_advanced_words():
    words = [c["word"] for c in
             candidates("中国经济增长放缓，专家认为这是不可避免的结构性调整。")]
    assert "不可避免" in words
    assert "放缓" in words
    # 基礎語・機能語は候補にしない
    assert "这是" not in words and "的" not in words


def test_basic_sentence_yields_no_candidates():
    assert candidates("我觉得这个很好。") == []


def test_candidates_carry_reading_and_japanese_pos():
    for c in candidates("新能源汽车产业实现了爆发式增长。"):
        assert c["reading"]
        assert c["pos"] and all(ord(ch) > 127 for ch in c["pos"])


def test_candidate_limit_is_respected():
    long_text = "国务院总理出席了关于宏观经济调控与产业结构升级的专题研讨会议。"
    assert len(candidates(long_text, limit=3)) <= 3
