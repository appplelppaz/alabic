"""音声の書き起こしから JSON までを通しで確かめる。"""
import json

from conftest import FIXTURES
from pzh.build_json import alignment_errors, build, load_segs
from pzh.check import check
from pzh.parse_ttml_zh import parse_ttml_zh
from pzh.postprocess import postprocess
from pzh.scaffold import write_scaffold
from pzh.segment import build_sentences
from pzh.ttml_writer import write_ttml

EPISODE = "[中文播客] 新能源汽车 (20260919)"


def _pipeline(tmp_path):
    """fixture → .ttml → 雛形 まで進め、(ttml, data_dir, segs) を返す。"""
    raw = json.loads((FIXTURES / "sample_raw.asr.json").read_text("utf-8"))
    sents = build_sentences(postprocess(raw)["segments"])
    ttml = tmp_path / f"{EPISODE}.ttml"
    write_ttml(sents, ttml, lang="zh")

    _, segs = parse_ttml_zh(str(ttml))
    data_dir = tmp_path / f"{EPISODE}.data"
    write_scaffold(segs, data_dir)
    return ttml, data_dir, segs


def _fill(data_dir, segs, shift=0):
    """Claude が翻訳を書き込んだ状態を再現する（shift でずれを注入）。"""
    lines = ['SEGS = {']
    for s in segs:
        sid = s["id"] + shift
        lines.append(f'    {sid}: {{  # {s["original"]}')
        lines.append(f'        "t": "訳文{s["id"]}",')
        lines.append('        "w": [{"word": "经济", "meaning": "経済", '
                     '"pos": "名詞"}],')
        lines.append('        "g": "文法メモ"},')
    lines.append("}")
    (data_dir / "data_1.py").write_text("\n".join(lines) + "\n",
                                        encoding="utf-8")


def test_scaffold_covers_every_segment_exactly_once(tmp_path):
    _, data_dir, segs = _pipeline(tmp_path)
    text = (data_dir / "data_1.py").read_text("utf-8")
    for s in segs:
        assert f"    {s['id']}: {{  # {s['original']}" in text
        assert s["original"] in text


def test_scaffold_splits_into_chunks(tmp_path):
    segs = [{"id": i, "original": "这是一句测试用的话。"} for i in range(1, 451)]
    paths = write_scaffold(segs, tmp_path / "d", chunk=200)
    assert [p.name for p in paths] == ["data_1.py", "data_2.py", "data_3.py"]


def test_scaffold_does_not_clobber_existing_work(tmp_path):
    _, data_dir, segs = _pipeline(tmp_path)
    _fill(data_dir, segs)
    before = (data_dir / "data_1.py").read_text("utf-8")
    write_scaffold(segs, data_dir)
    assert (data_dir / "data_1.py").read_text("utf-8") == before


def test_duplicate_ids_across_files_are_rejected(tmp_path):
    (tmp_path / "data_1.py").write_text('SEGS = {1: {"t": "a"}}\n', "utf-8")
    (tmp_path / "data_2.py").write_text('SEGS = {1: {"t": "b"}}\n', "utf-8")
    try:
        load_segs(tmp_path)
    except ValueError as exc:
        assert "重複" in str(exc)
    else:
        raise AssertionError("重複IDが見逃されました")


def test_shifted_translation_is_caught_by_the_comment_check(tmp_path):
    ttml, data_dir, segs = _pipeline(tmp_path)
    _fill(data_dir, segs, shift=1)          # 全エントリを1つずらす
    assert alignment_errors(data_dir, segs)
    try:
        build(ttml, data_dir, tmp_path / "out.json")
    except ValueError as exc:
        assert "ずれ" in str(exc)
    else:
        raise AssertionError("翻訳のずれが見逃されました")


def test_full_build_produces_the_player_schema(tmp_path):
    ttml, data_dir, segs = _pipeline(tmp_path)
    _fill(data_dir, segs)
    out = tmp_path / f"{EPISODE}.json"
    data = build(ttml, data_dir, out)

    meta = data["metadata"]
    assert meta["channel"] == "中文播客"
    assert meta["episode"] == "新能源汽车"
    assert meta["publishDate"] == "2026-09-19"
    assert meta["title"] == "中文播客 - 新能源汽车"
    assert meta["sourceLanguage"] == "zh"
    assert meta["targetLanguage"] == "ja"

    assert [s["id"] for s in data["segments"]] == list(
        range(1, len(segs) + 1))
    for s in data["segments"]:
        assert set(s) == {"id", "begin", "end", "original", "translation",
                          "words", "grammar", "pinyin"}
        assert s["pinyin"]                                   # 自動生成
        assert s["words"][0]["reading"] == "jīng jì"         # 自動補完
        assert set(s["words"][0]) == {"word", "reading", "meaning", "pos"}

    assert json.loads(out.read_text("utf-8")) == data


def test_check_passes_on_a_complete_json(tmp_path):
    ttml, data_dir, segs = _pipeline(tmp_path)
    _fill(data_dir, segs)
    out = tmp_path / "e.json"
    build(ttml, data_dir, out)
    result = check(out, ttml_segments=len(segs))
    assert result["errors"] == []
    assert result["stats"]["translated"] == len(segs)


def test_check_reports_missing_translations(tmp_path):
    ttml, data_dir, segs = _pipeline(tmp_path)
    out = tmp_path / "e.json"
    build(ttml, data_dir, out)          # 翻訳を書かないまま組み立てる
    result = check(out, ttml_segments=len(segs))
    assert any("訳文が空" in e for e in result["errors"])


def test_check_reports_structural_damage(tmp_path):
    broken = {"metadata": {"title": "t", "channel": "c", "episode": "e",
                           "sourceLanguage": "zh", "targetLanguage": "ja"},
              "segments": [
                  {"id": 1, "begin": "00:00:05.000", "end": "00:00:01.000",
                   "original": "第一句。", "translation": "一つ目。",
                   "words": [], "grammar": "", "pinyin": "dì yī jù。"},
                  {"id": 3, "begin": "00:00:06.000", "end": "00:00:08.000",
                   "original": "第二句。", "translation": "二つ目。",
                   "words": [], "grammar": ""},
              ]}
    path = tmp_path / "broken.json"
    path.write_text(json.dumps(broken, ensure_ascii=False), "utf-8")

    errors = check(path, ttml_segments=3)["errors"]
    assert any("end が begin より前" in e for e in errors)
    assert any("id が連番ではありません" in e for e in errors)
    assert any("pinyin がありません" in e for e in errors)
    assert any("セグメント数が TTML と一致しません" in e for e in errors)
