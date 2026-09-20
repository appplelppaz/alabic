---
name: podcast-zh
description: >
  中国語ポッドキャストの音声から、PodcastPlayer 用の字幕JSON（日本語訳・ピンイン・
  語彙・文法注釈つき）を作る。Mac のポッドキャストアプリが中国語のTTMLを自動生成
  しないため、Whisper で自前の TTML を作ってから変換する。
  Use this skill whenever the user says anything like "中国語のポッドキャストを処理して",
  "中国語の字幕を作って", "中国語のポッドキャストのJSONを作って", "音声から字幕を作って",
  "文字起こしして字幕にして", "pzh を使って", "chinese podcast subtitles",
  "transcribe chinese podcast", or asks to translate / annotate a Chinese episode that
  has audio but no transcript. TTMLが既にあるエピソード（英語・フランス語など）は
  既存の ttml-to-json / podcast-json スキルの担当なので、そちらを使うこと。
---

# 中国語ポッドキャスト → 字幕JSON

Apple が中国語のTTMLを作らないので、音声から自前で作る。

## 流れ

```
mp3 ─▶ pzh transcribe ─▶ pzh ttml ─▶ pzh scaffold ─▶ 翻訳を書く ─▶ pzh build
```

`pzh all` は最初の3つをまとめて実行する。

## 0. 環境

```bash
cd <このリポジトリ>
source .venv/bin/activate || ./setup_mac.sh
pzh doctor
```

エンジンが見つからない場合は `./setup_mac.sh` を実行する。
文字起こしは Mac 実機でしか動かない（Apple Silicon の GPU を使う）。

## 1. 対象の決定

中国語フォルダの中で、**音声はあるが `.ttml` が無い**エピソードが対象。

```bash
find "$PODCASTS_DIR/中国語" -name "*.mp3" | while read -r f; do
  [ -f "${f%.mp3}.ttml" ] || echo "$f"
done
```

`.json` まで揃っているものはスキップ。**1回の実行で最大3エピソード**。

## 2. 文字起こしから枠づくりまで

```bash
pzh all "[チャンネル] タイトル (YYYYMMDD).mp3"
```

出力される報告のうち、次は必ずユーザーに伝える：

- 除去したセグメント数（幻聴・ループ）
- 要確認（`low_confidence`）の文数 — ASRが自信を持てなかった箇所

30分のエピソードで文字起こしに3〜6分かかる。長い場合は先に伝えてから走らせる。

## 3. 翻訳を書く

`<name>.data/data_N.py` の `"t"` `"w"` `"g"` を埋める。
**記入規則はリポジトリの CLAUDE.md にまとめてある。必ず読んでから書くこと。**

要点だけ再掲：

- コメント行（原文・ピンイン・候補）は編集しない ← ずれ検出がこれに依存している
- 1セグメント = 1エントリ。ID を振り直さない
- 語彙は3〜6件、`reading` は書かなくてよい（自動で入る）
- 短文・相槌は `"w": []`

## 4. 組み立てと検算

```bash
pzh build "[チャンネル] タイトル (YYYYMMDD).ttml"
```

ERROR が出たら直してから次へ進む。よくある原因は訳の書き忘れとコメント行の改変。

## 5. 仕上げ

- 生成された `.mp3` / `.ttml` / `.json` が同じフォルダに揃っていることを確認する
- 既存の podcast-json スキルの `normalize_library.py` が使えるなら実行して
  `library_status.json` を更新する（アプリの表示に反映される）
- 処理件数・警告・残件を報告し、残りがあれば「続けて」で続行できることを伝える

## 中間ファイルの扱い

`.asr.json` と `.data/` は再実行のために残しておく。消すとやり直しになる。
`.gitignore` 済みなのでリポジトリには入らない。
