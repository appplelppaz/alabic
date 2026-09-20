"""pzh コマンドライン。

    pzh doctor                  環境を確認する
    pzh transcribe AUDIO        音声 → .asr.json（クリーニング済み）
    pzh ttml     ASR_JSON       .asr.json → .ttml（Apple互換）
    pzh scaffold TTML           .ttml → <名前>.data/data_N.py（翻訳の枠）
    pzh build    TTML           .ttml + data_N.py → .json
    pzh check    JSON           出来上がった JSON を検算する
    pzh all      AUDIO          翻訳を書き始める直前まで一気に進める
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import __version__
from .naming import sibling


def _load_asr(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def cmd_doctor(args) -> int:
    from . import asr

    print(f"pzh {__version__}  (python {sys.version.split()[0]})")
    found = asr.available()
    print(f"文字起こしエンジン: {', '.join(found) if found else '（なし）'}")
    for name, mod in (("pypinyin", "pypinyin"), ("jieba", "jieba"),
                      ("opencc", "opencc")):
        try:
            __import__(mod)
            print(f"  ✓ {name}")
        except Exception:
            print(f"  ✗ {name} … pip install -r requirements.txt")
    return 0 if found else 1


def cmd_transcribe(args) -> int:
    from . import asr
    from .postprocess import postprocess

    audio = Path(args.audio)
    out = Path(args.output) if args.output else sibling(audio, ".asr.json")
    if out.exists() and not args.force:
        print(f"skip（既に存在）: {out}")
        return 0

    print(f"文字起こし中: {audio.name}")
    raw = asr.transcribe(str(audio), engine=args.engine, model=args.model,
                         language=args.language, verbose=args.verbose)
    cleaned = postprocess(raw, simplified=not args.traditional)
    out.write_text(json.dumps(cleaned, ensure_ascii=False, indent=2),
                   encoding="utf-8")

    rep = cleaned["report"]
    print(f"  エンジン {cleaned['engine']} / {cleaned['model']}")
    print(f"  採用 {rep['kept']} 件・除去 {rep['dropped']} 件"
          f"・要確認 {rep['low_confidence']} 件・{rep['hanzi']} 字")
    for d in rep["dropped_segments"][:5]:
        print(f"    除去: [{d['reason']}] {d['text'][:40]}")
    print(f"→ {out}")
    return 0


def cmd_ttml(args) -> int:
    from .segment import build_sentences
    from .ttml_writer import write_ttml

    src = Path(args.asr_json)
    asr = _load_asr(src)
    sentences = build_sentences(asr["segments"], max_hanzi=args.max_hanzi)
    out = Path(args.output) if args.output else sibling(src, ".ttml")
    write_ttml(sentences, out, lang=asr.get("language", "zh"))
    low = sum(1 for s in sentences if s.low_confidence)
    print(f"{len(sentences)} 文（うち要確認 {low} 文）→ {out}")
    return 0


def cmd_scaffold(args) -> int:
    from .parse_ttml_zh import parse_ttml_zh
    from .scaffold import write_scaffold

    ttml = Path(args.ttml)
    _, segs = parse_ttml_zh(str(ttml))
    out_dir = Path(args.data_dir) if args.data_dir else ttml.parent / (
        ttml.stem + ".data")
    paths = write_scaffold(segs, out_dir, chunk=args.chunk,
                           vocab_limit=args.vocab, overwrite=args.force)
    print(f"{len(segs)} セグメント → {len(paths)} ファイル")
    for p in paths:
        print(f"  {p}")
    return 0


def cmd_build(args) -> int:
    from .build_json import build
    from .check import check, format_report

    ttml = Path(args.ttml)
    out = Path(args.output) if args.output else sibling(ttml, ".json")
    try:
        data = build(ttml, args.data_dir, out)
    except ValueError as exc:
        print(f"ERROR {exc}", file=sys.stderr)
        return 1
    print(f"{len(data['segments'])} セグメント → {out}")
    result = check(out, ttml_segments=len(data["segments"]))
    print(format_report(result))
    return 1 if result["errors"] else 0


def cmd_check(args) -> int:
    from .check import check, format_report
    from .parse_ttml_zh import parse_ttml_zh

    expected = None
    ttml = Path(args.ttml) if args.ttml else sibling(Path(args.json_path), ".ttml")
    if ttml.exists():
        expected = len(parse_ttml_zh(str(ttml))[1])

    result = check(args.json_path, ttml_segments=expected)
    print(format_report(result))
    return 1 if result["errors"] else 0


def cmd_all(args) -> int:
    audio = Path(args.audio)
    asr_json = sibling(audio, ".asr.json")
    ttml = sibling(audio, ".ttml")

    rc = cmd_transcribe(argparse.Namespace(
        audio=str(audio), output=str(asr_json), engine=args.engine,
        model=args.model, language=args.language, traditional=args.traditional,
        force=args.force, verbose=args.verbose))
    if rc:
        return rc
    rc = cmd_ttml(argparse.Namespace(
        asr_json=str(asr_json), output=str(ttml), max_hanzi=args.max_hanzi))
    if rc:
        return rc
    rc = cmd_scaffold(argparse.Namespace(
        ttml=str(ttml), data_dir=None, chunk=args.chunk, vocab=6,
        force=False))
    if rc:
        return rc

    print("\n次の手順：")
    print(f'  1. Claude Code に「{ttml.name} の翻訳を書いて」と頼む')
    print(f'  2. data_N.py の "t" / "w" / "g" が埋まったら:')
    print(f'       pzh build "{ttml}"')
    return 0


def main(argv=None) -> int:
    p = argparse.ArgumentParser(
        prog="pzh", description="中国語ポッドキャスト → 字幕JSON パイプライン")
    p.add_argument("--version", action="version", version=f"pzh {__version__}")
    sub = p.add_subparsers(dest="command", required=True)

    def add_asr_opts(sp):
        sp.add_argument("--engine", default="auto",
                        help="auto / mlx / faster-whisper / whisper-cpp")
        sp.add_argument("--model", default=None, help="モデル名またはパス")
        sp.add_argument("--language", default="zh")
        sp.add_argument("--traditional", action="store_true",
                        help="繁体字のまま残す（既定は簡体字へ変換）")
        sp.add_argument("--force", action="store_true", help="既存ファイルを上書き")
        sp.add_argument("--verbose", action="store_true")

    sp = sub.add_parser("doctor", help="環境を確認する")
    sp.set_defaults(func=cmd_doctor)

    sp = sub.add_parser("transcribe", help="音声を文字起こしする")
    sp.add_argument("audio")
    sp.add_argument("-o", "--output")
    add_asr_opts(sp)
    sp.set_defaults(func=cmd_transcribe)

    sp = sub.add_parser("ttml", help="文に組み直して TTML を書き出す")
    sp.add_argument("asr_json")
    sp.add_argument("-o", "--output")
    sp.add_argument("--max-hanzi", type=int, default=38,
                    help="1文の目安の長さ（漢字数）")
    sp.set_defaults(func=cmd_ttml)

    sp = sub.add_parser("scaffold", help="翻訳データの枠を作る")
    sp.add_argument("ttml")
    sp.add_argument("--data-dir")
    sp.add_argument("--chunk", type=int, default=200,
                    help="1ファイルあたりのセグメント数")
    sp.add_argument("--vocab", type=int, default=6, help="語彙候補の最大数")
    sp.add_argument("--force", action="store_true", help="既存の枠を上書き")
    sp.set_defaults(func=cmd_scaffold)

    sp = sub.add_parser("build", help="JSON を組み立てる")
    sp.add_argument("ttml")
    sp.add_argument("--data-dir")
    sp.add_argument("-o", "--output")
    sp.set_defaults(func=cmd_build)

    sp = sub.add_parser("check", help="JSON を検算する")
    sp.add_argument("json_path")
    sp.add_argument("--ttml")
    sp.set_defaults(func=cmd_check)

    sp = sub.add_parser("all", help="翻訳の直前まで一気に進める")
    sp.add_argument("audio")
    sp.add_argument("--max-hanzi", type=int, default=38)
    sp.add_argument("--chunk", type=int, default=200)
    add_asr_opts(sp)
    sp.set_defaults(func=cmd_all)

    args = p.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
