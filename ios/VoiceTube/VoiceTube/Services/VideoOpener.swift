import UIKit

/// 話した言葉 → 検索 → Brave で開く、までの共通処理。アプリ画面と Siri の両方から使う。
enum VideoOpener {
    /// 開くべき YouTube の URL（動画ページ。取れなければ検索結果ページ）。
    static func youtubeURL(forQuery query: String) async -> URL {
        if let id = try? await YouTubeSearchService().firstVideoID(for: query) {
            return YouTubeURL.watch(videoID: id)
        }
        return YouTubeURL.search(query)
    }

    /// Brave が入っていれば Brave 用の URL、無ければそのまま（既定のブラウザで開く）。
    @MainActor
    static func browserURL(for youtubeURL: URL) -> URL {
        let brave = YouTubeURL.brave(opening: youtubeURL)
        return UIApplication.shared.canOpenURL(brave) ? brave : youtubeURL
    }

    @MainActor
    static var isBraveInstalled: Bool {
        UIApplication.shared.canOpenURL(URL(string: "brave://")!)
    }
}
