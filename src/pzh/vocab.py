"""語彙候補の自動抽出。

Claude が「どの語を取り上げるか」をゼロから考えると、基礎語ばかり拾ったり
セグメントごとに基準がぶれたりする。ここで機械的に候補を絞っておき、
Claude には「候補から選んで日本語の語義を書く」だけをやってもらう。

選定方針：高校〜大学レベルの学習者向け。成語・ニュース語彙・複合語を優先し、
HSK初級相当の基礎語は落とす。
"""
from __future__ import annotations

import math
import re

from .pinyin_util import word_reading

# jieba の品詞タグ → 日本語の品詞名
POS_JA = {
    "n": "名詞", "nr": "人名", "ns": "地名", "nt": "組織名", "nz": "固有名詞",
    "ng": "名詞", "vn": "動名詞", "v": "動詞", "vd": "副動詞", "vg": "動詞",
    "a": "形容詞", "ad": "副形詞", "an": "名形詞", "ag": "形容詞",
    "d": "副詞", "i": "成語", "l": "慣用句", "j": "略語", "t": "時間詞",
    "q": "量詞", "m": "数詞", "r": "代詞", "p": "前置詞", "c": "接続詞",
    "u": "助詞", "z": "状態詞", "b": "区別詞", "e": "感嘆詞", "y": "語気助詞",
    "o": "擬音語", "s": "場所詞", "f": "方位詞", "k": "接尾辞", "h": "接頭辞",
    "x": "記号",
}

# 候補にしない品詞（機能語・記号・数量詞）
SKIP_POS = {"x", "u", "p", "c", "r", "m", "q", "y", "e", "o", "w", "f", "h", "k"}

# 品詞ごとの基礎点。成語・慣用句を最優先する。
POS_SCORE = {
    "i": 100, "l": 90, "nz": 62, "nt": 60, "vn": 58, "an": 56,
    "n": 50, "v": 50, "a": 52, "ad": 45, "d": 42, "z": 40, "b": 38,
    "j": 45, "t": 20, "s": 20, "ns": 25, "nr": 20,
}

# HSK1〜3相当の基礎語。わざわざ注釈する価値が薄いので落とす。
BASIC_WORDS = set("""
我 你 他 她 它 我们 你们 他们 她们 这 那 这个 那个 这样 那样 什么 谁 哪 哪儿 哪里
是 有 在 不 没 没有 要 会 能 可以 想 去 来 做 说 看 听 吃 喝 买 卖 走 跑 坐 站 住
好 大 小 多 少 高 低 长 短 新 旧 早 晚 快 慢 热 冷 远 近 对 错 贵 便宜
很 太 也 都 还 就 才 又 再 最 更 非常 真 特别 一点 有点
今天 明天 昨天 现在 以后 以前 早上 上午 中午 下午 晚上 年 月 日 星期 小时 分钟
人 东西 事情 时候 时间 地方 问题 办法 名字 电话 学校 老师 学生 朋友 家 工作
一个 一些 很多 大家 自己 别人 什么样 为什么 怎么 怎么样 多少
因为 所以 但是 可是 虽然 如果 而且 然后 还是 或者 就是 只是 不过
喜欢 知道 觉得 认为 希望 开始 结束 出来 进去 回来 过来 需要 应该 必须
谢谢 对不起 没关系 再见 你好 请 让 给 把 被 从 到 向 跟 和 与 关于
中国 北京 上海 美国 日本 英语 汉语 中文
""".split())

_LATIN = re.compile(r"^[0-9A-Za-z%．.\-]+$")

_JIEBA = None


def _pseg():
    global _JIEBA
    if _JIEBA is None:
        try:
            import jieba
            import jieba.posseg as pseg

            jieba.setLogLevel(60)
            jieba.initialize()
            _JIEBA = (jieba, pseg)
        except Exception:
            _JIEBA = False
    return _JIEBA


def _rarity_bonus(jieba_mod, word: str) -> float:
    """珍しい語ほど加点する。jieba の語頻度を対数で効かせる。"""
    freq = 0
    try:
        freq = jieba_mod.dt.FREQ.get(word, 0) or 0
    except Exception:
        pass
    return 30.0 - 6.0 * math.log10(freq + 1)


def candidates(text: str, limit: int = 8) -> list[dict]:
    """1文から語彙候補を取り出す。

    戻り値は {"word", "reading", "pos"} の配列を、おすすめ順に並べたもの。
    語義（日本語）は入っていない — そこが Claude の仕事。
    """
    eng = _pseg()
    if not eng or not text:
        return []
    jieba_mod, pseg = eng

    scored: dict[str, tuple[float, dict]] = {}
    for pair in pseg.cut(text):
        word, flag = pair.word, pair.flag
        base_flag = flag[0] if flag else "x"
        if flag in SKIP_POS or base_flag in SKIP_POS:
            continue
        if len(word) < 2 or _LATIN.match(word) or word in BASIC_WORDS:
            continue
        if not any("一" <= ch <= "鿿" for ch in word):
            continue

        score = POS_SCORE.get(flag, POS_SCORE.get(base_flag, 30))
        score += _rarity_bonus(jieba_mod, word)
        if len(word) >= 4:
            score += 15
        elif len(word) == 3:
            score += 5

        if word not in scored or score > scored[word][0]:
            scored[word] = (score, {
                "word": word,
                "reading": word_reading(word),
                "pos": POS_JA.get(flag, POS_JA.get(base_flag, "名詞")),
            })

    ranked = sorted(scored.values(), key=lambda t: -t[0])
    return [item for _, item in ranked[:limit]]
