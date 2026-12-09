import Foundation

/// YouTube と Brave 用の URL を組み立てる。
enum YouTubeURL {
    /// URL のクエリ値として安全な文字（RFC 3986 の unreserved）。
    private static let unreserved = CharacterSet(charactersIn:
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

    static func encode(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: unreserved) ?? value
    }

    /// 動画ページ（autoplay=1 で自動再生を要求する）。
    static func watch(videoID: String) -> URL {
        URL(string: "https://m.youtube.com/watch?v=\(encode(videoID))&autoplay=1")!
    }

    /// 検索結果ページ（動画IDが取れなかったときの代わり）。
    static func search(_ query: String) -> URL {
        URL(string: "https://m.youtube.com/results?search_query=\(encode(query))")!
    }

    /// Brave で指定の URL を開くための URL。
    /// `brave://open-url?url=<エンコード済みURL>` は Brave iOS が公式に受け付ける形式。
    static func brave(opening url: URL) -> URL {
        URL(string: "brave://open-url?url=\(encode(url.absoluteString))")!
    }
}
