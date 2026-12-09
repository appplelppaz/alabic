# VoiceTube（Web版）— 声で見たい動画を言うと、全画面で再生

iPhone / iPad の Brave（ほかのブラウザでも可）で開くWebアプリ。

1. マイクを押して「猫の動画が見たい」と話す
2. 「〜が見たい」「〜を再生して」を取り除いて検索語にする（→「猫」）
3. YouTube を検索し、いちばん上の動画を **画面いっぱい** で再生
4. 埋め込み再生が禁止された動画なら、自動で次の候補へ

再生中の画面上部のボタン：✕ 閉じる ／ 🎤 別の動画を話す ／ ☰ ほかの候補（サムネイル一覧）

## 全画面と自動再生について

| 端末 | 全画面 |
|---|---|
| iPad | マイクや ▶ を押した瞬間にブラウザごと全画面になる（Fullscreen API） |
| iPhone | iPhone のブラウザはページの全画面化に対応していないため、プレイヤーを画面いっぱいに広げる。**ホーム画面に追加**して起動すると、アドレスバーも消えて完全な全画面になる |

- Brave でホーム画面に追加：共有ボタン → 「ホーム画面に追加」
- iOS は「音つき自動再生」を制限しているため、止められた場合は消音で再生を始めて
  「🔊 タップして音を出す」を表示します。1回タップすれば音が出ます。
- Brave の Shields が YouTube の広告を消してくれます。

## 音声入力

- ブラウザの音声認識（Web Speech API）が使えれば、マイクボタンで話すだけ。
- 使えないブラウザでは、マイクを押すと入力欄が出るので、キーボードの 🎤（音声入力）で話して ▶ を押す。

## Siri から使う（iOS ショートカット）

`https://<公開したURL>/?q=猫` のように開くと、すぐ検索して再生します。ショートカット App で：

1. 「テキストを音声入力」（言語：日本語）
2. 「URL」: `https://<公開したURL>/?q=` の後ろに「音声入力されたテキスト」を挟む
3. 「URL を開く」
4. ショートカット名を「YouTube見たい」にする →「Hey Siri、YouTube見たい」

Brave で開きたいときは 2 の URL を `brave://open-url?url=https%3A%2F%2F<公開したURL>%2F%3Fq%3D` ＋テキスト にする。

## しくみ

```
web/
├── index.html / style.css / app.js   画面（ホーム ↔ 全画面プレイヤー）
├── query.js                          話し言葉 → 検索語
├── manifest.webmanifest, icons/      ホーム画面に追加したときの設定（display: fullscreen）
├── lib/youtube.mjs                   YouTube の検索ページから動画一覧を取り出す（APIキー不要）
├── lib/handler.mjs                   GET /api/search?q=… の処理
├── api/search.js                     Vercel 用の入口
├── netlify/functions/search.mjs      Netlify 用の入口
├── server.mjs                        ローカル確認用サーバ（依存なし）
└── test/                             node --test
```

ブラウザから YouTube の検索ページは直接読めない（CORS）ため、`/api/search` だけ小さなサーバ関数で動かしています。

## 動かす

```bash
cd web
npm test          # テスト
npm run dev       # http://localhost:8080
```

マイクは HTTPS か localhost でしか使えないので、iPhone で使うには公開が必要です。

- **Vercel**: リポジトリを取り込み、Root Directory を `web` にする（設定はそれだけ）
- **Netlify**: Base directory を `web` にする（`netlify.toml` が publish と functions を指定済み）

## 制限

- 動画一覧は YouTube の検索ページの HTML から取り出しています。YouTube がページの作りを変えると取れなくなることがあります。
- YouTube はデータセンターの IP からの再生を止めることがあります。公開先の検索は動いても、再生は利用者の端末から行うので影響しません。
