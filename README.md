# pzh — 中国語ポッドキャストの字幕JSONを作る

Mac のポッドキャストアプリは英語・フランス語などの字幕（TTML）は自動生成してくれますが、
**中国語は生成してくれません**。このリポジトリは、その足りない部分を自前で埋めるための道具です。

音声ファイルから、PodcastPlayer で使える**日本語訳・ピンイン・語彙・文法注釈つきの字幕JSON**を作ります。

```
音声(mp3) ──▶ 文字起こし ──▶ 文に組み直し ──▶ TTML ──▶ 翻訳の枠 ──▶ JSON
             Whisper       句読点で分割    Apple互換   Claudeが記入   検算つき
```

TTML を経由するのが肝で、Apple が作るものと同じ形式に揃えてあります。
そのため **PodcastPlayer も既存の変換フローもそのまま使えます**。

---

## セットアップ（Mac）

```bash
git clone <このリポジトリ>
cd alabic
./setup_mac.sh
source .venv/bin/activate
pzh doctor        # 環境確認
```

Apple Silicon なら `mlx-whisper`（GPUを使う）が入ります。初回実行時に
large-v3 モデル（約3GB）が自動でダウンロードされます。

## 使い方

音声ファイルは PodcastPlayer と同じ命名にしておきます：

```
[チャンネル名] エピソードタイトル (YYYYMMDD).mp3
```

### 1. 翻訳の直前まで一気に進める

```bash
pzh all "[声动早咖啡] 新能源汽车的出海之路 (20260919).mp3"
```

これで次の3つができます。

| ファイル | 中身 |
|---|---|
| `….asr.json` | 文字起こしの生データ（クリーニング済み） |
| `….ttml` | Apple互換の字幕ファイル |
| `….data/data_1.py` | 翻訳を書き込むための枠 |

### 2. 翻訳を書く

Claude Code に頼みます。

```
「[声动早咖啡] 新能源汽车的出海之路 (20260919).ttml の翻訳を書いて」
```

枠にはあらかじめ **ID・原文・ピンイン・語彙候補** が入っているので、
Claude は `"t"`（訳文）・`"w"`（語彙の意味）・`"g"`（文法メモ）だけを埋めます。

### 3. JSON を組み立てる

```bash
pzh build "[声动早咖啡] 新能源汽车的出海之路 (20260919).ttml"
```

組み立てと同時に検算が走ります。問題があれば ERROR / WARN が出ます。

---

## コマンド一覧

| コマンド | 役割 |
|---|---|
| `pzh doctor` | 環境（エンジン・ライブラリ）を確認する |
| `pzh transcribe AUDIO` | 音声 → `.asr.json` |
| `pzh ttml ASR_JSON` | `.asr.json` → `.ttml` |
| `pzh scaffold TTML` | `.ttml` → 翻訳データの枠 |
| `pzh build TTML` | `.ttml` + 翻訳データ → `.json` |
| `pzh check JSON` | 出来上がった JSON を検算する |
| `pzh all AUDIO` | transcribe → ttml → scaffold を一括 |

主なオプション：

```bash
pzh transcribe AUDIO --engine faster-whisper   # エンジンを指定
pzh transcribe AUDIO --model medium            # 軽いモデルを使う
pzh transcribe AUDIO --traditional             # 繁体字のまま残す
pzh ttml ASR_JSON --max-hanzi 30               # 1文を短めに切る
pzh scaffold TTML --chunk 150 --force          # 枠の分割数・上書き
```

---

## 中国語ならではの処理

英語向けの処理をそのまま当てると壊れるので、次を実装しています。

| 問題 | 対策 | 実装 |
|---|---|---|
| Whisperが繁体字を返す | OpenCC で簡体字に統一 | `postprocess.py` |
| 無音区間の定型幻聴（"请不吝点赞…"） | パターン照合で除去 | `postprocess.py` |
| 同じ語句の無限ループ | 反復検出・圧縮率・無音確率で除去 | `postprocess.py` |
| 句読点が出ないと文が切れない | `initial_prompt` で句読点を強制 | `asr/__init__.py` |
| 分かち書きしないので空白連結が壊れる | CJK同士は空白なしで連結 | `textutil.py` |
| 文が長すぎ／短すぎ | 読点で分割・断片は結合 | `segment.py` |
| ピンインの多音字 | pypinyin の語句辞書で文脈解決 | `pinyin_util.py` |
| 語彙選定のぶれ | jieba＋頻度＋品詞で候補を機械抽出 | `vocab.py` |

## 出力スキーマ

```json
{
  "metadata": {
    "title": "声动早咖啡 - 新能源汽车的出海之路",
    "channel": "声动早咖啡",
    "episode": "新能源汽车的出海之路",
    "publishDate": "2026-09-19",
    "sourceLanguage": "zh",
    "targetLanguage": "ja"
  },
  "segments": [
    {
      "id": 1,
      "begin": "00:00:00.000",
      "end": "00:00:03.500",
      "original": "大家好，欢迎收听今天的节目。",
      "translation": "みなさんこんにちは、今日の番組へようこそ。",
      "words": [
        {"word": "收听", "reading": "shōu tīng", "meaning": "聴取する", "pos": "動詞"}
      ],
      "grammar": "",
      "pinyin": "dà jiā hǎo， huān yíng shōu tīng jīn tiān de jié mù。"
    }
  ]
}
```

既存の `ttml-to-json` スキルと同じ形式です。`pinyin` と `reading` は自動生成されます。

## 翻訳のずれを防ぐ仕組み

このたぐいの作業でいちばん多く、いちばん気づきにくい事故が
**翻訳が1セグメントずれる**ことです。対策を2段構えにしています。

1. **枠を先に作る** — ID と原文は機械が書くので、Claude は並んだ枠を埋めるだけ
2. **原文コメントと TTML を照合する** — `pzh build` は枠に書かれた原文コメントを
   TTML と1件ずつ突き合わせ、食い違えば JSON を書き出さずに止まります

## うまくいかないとき

| 症状 | 対処 |
|---|---|
| `文字起こしエンジンが見つかりません` | `./setup_mac.sh` を実行、または `pip install mlx-whisper` |
| 文字起こしが極端に遅い | `--model medium` に落とす |
| メモリ不足で落ちる | `--engine whisper-cpp` と量子化モデルを使う |
| 句読点が出ず1文が長大になる | `--max-hanzi 30` で強制的に短く切る |
| 変な広告文が混ざる | `postprocess.py` の `HALLUCINATION_PATTERNS` に追記する |
| 字幕が音とずれる | `.asr.json` の `low_confidence` を手がかりに該当箇所を確認する |

## 開発

```bash
source .venv/bin/activate
pytest -q
```
