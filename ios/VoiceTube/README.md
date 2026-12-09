# VoiceTube — 声で見たい動画を言うと、Brave で YouTube を自動再生

iPhone / iPad 用アプリ。「猫の動画が見たい」と話すと、

1. 音声を文字にする（Speech フレームワーク・日本語）
2. 「〜が見たい」「〜を再生して」などを取り除いて検索語にする（→「猫」）
3. YouTube を検索して、いちばん上の動画を見つける（APIキー不要）
4. **Brave** でその動画ページを `autoplay=1` 付きで開く

Brave が入っていなければ既定のブラウザで開きます。動画が見つからなかったときは検索結果ページを開きます。

## 使い方

| 方法 | 操作 |
|---|---|
| アプリ | 起動するとすぐ聞き取り開始（設定で切替）。話し終えて1.5秒黙ると自動で検索・再生 |
| Siri | 「Hey Siri、VoiceTubeで動画を見る」→「どんな動画を見たいですか？」→ 答える |
| ショートカット | ショートカット App で「YouTubeで動画を再生」アクションを追加し、好きな名前（例「YouTube見たい」）を付けると、その言葉で Siri から呼べる |
| 文字入力・履歴 | 画面下の入力欄・最近の検索からも再生できる |

### 自動再生について（大事）

iOS のブラウザは「音つき自動再生」を制限しています。確実に自動で始まるようにするには、
**Brave の設定 → Shields とプライバシー（またはサイトの設定）→ 自動再生 を「許可」** にしてください。
許可しない場合は、動画ページが開いたあと再生ボタンを1回タップする必要があることがあります。

## 構成（MVVM）

```
ios/VoiceTube/
├── project.yml                 XcodeGen の設定（.xcodeproj はここから生成）
├── ExportOptions.plist         TestFlight 用
└── VoiceTube/
    ├── VoiceTubeApp.swift
    ├── ContentView.swift
    ├── Views/        HomeView, SettingsView
    ├── ViewModels/   SearchViewModel        画面の状態・検索〜再生の流れ
    ├── Models/       QueryCleaner           話し言葉 → 検索語
    │                 YouTubeURL             YouTube / brave:// の URL 組み立て
    ├── Services/     SpeechRecognizer       音声認識（無音で自動停止）
    │                 YouTubeSearchService   検索ページから先頭の動画IDを抽出
    │                 VideoOpener            アプリと Siri で共通の処理
    ├── Components/   MicButton
    ├── Intents/      PlayYouTubeVideoIntent Siri / ショートカット用（App Intents）
    └── Resources/    Assets.xcassets
```

Brave は `brave://open-url?url=<エンコードしたURL>` という URL スキームで開いています。

## Xcode で動かす

Mac で:

```bash
brew install xcodegen
cd ios/VoiceTube
xcodegen generate
open VoiceTube.xcodeproj
```

1. ターゲット VoiceTube → Signing & Capabilities → **Team** に自分の Apple ID を選ぶ
2. Bundle Identifier を自分用に変える（例 `com.<あなたの名前>.voicetube`）
3. iPhone/iPad をつないで ▶︎ 実行（初回は端末の 設定 → 一般 → VPNとデバイス管理 で信頼）

- 必要: Xcode 16 以降、iOS / iPadOS 18 以降
- 音声認識とマイクの許可を初回に求めます
- 無料の Apple ID だと7日ごとに入れ直しが必要。有料の開発者登録なら TestFlight で配布できます

## TestFlight へ自動アップロード（GitHub Actions）

`.github/workflows/voicetube-ios.yml`:

- `ios/VoiceTube/` を変更して push すると、署名なしでビルドが通るかを確認
- Actions タブ → **VoiceTube iOS** → Run workflow で「TestFlight にアップロードする」に✔︎ すると、アーカイブして TestFlight に送る

事前準備（リポジトリの Settings → Secrets and variables → Actions）:

| 名前 | 種類 | 中身 |
|---|---|---|
| `ASC_KEY_ID` | Secret | App Store Connect API キーの Key ID |
| `ASC_ISSUER_ID` | Secret | Issuer ID |
| `ASC_KEY_P8_BASE64` | Secret | `base64 -i AuthKey_XXXX.p8` の出力 |
| `APPLE_TEAM_ID` | Secret | 開発者チームID |
| `VOICETUBE_BUNDLE_ID` | Variable | 例 `com.yourname.voicetube` |

App Store Connect 側で、同じ Bundle ID のアプリを先に1つ作っておいてください。

## 制限

- 先頭の動画は YouTube の検索ページの HTML から取り出しています。YouTube がページ構造を変えると取れなくなることがあり、その場合は検索結果ページを開きます。
- 公開ストアに出すより、自分用（Xcode 直接インストール / TestFlight）での利用を想定しています。
