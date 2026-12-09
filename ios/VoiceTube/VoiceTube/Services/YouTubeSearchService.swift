import Foundation

/// YouTube の検索結果ページから、いちばん上の動画IDを取り出す。
/// APIキー不要。YouTube のページ構造が変わると取れなくなるので、その場合は nil を返し
/// 呼び出し側が検索結果ページを開く。
struct YouTubeSearchService {
    enum SearchError: Error { case badResponse }

    func firstVideoID(for query: String) async throws -> String? {
        // sp=EgIQAQ== は「種類: 動画」のフィルタ（チャンネルや再生リストを除く）
        let urlString = "https://www.youtube.com/results?search_query=\(YouTubeURL.encode(query))&sp=EgIQAQ%3D%3D"
        guard let url = URL(string: urlString) else { return nil }

        var request = URLRequest(url: url, timeoutInterval: 8)
        request.setValue("ja-JP,ja;q=0.9,en;q=0.8", forHTTPHeaderField: "Accept-Language")
        request.setValue(
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
            forHTTPHeaderField: "User-Agent")
        request.setValue("SOCS=CAI; CONSENT=YES+1", forHTTPHeaderField: "Cookie")

        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let html = String(data: data, encoding: .utf8) else {
            throw SearchError.badResponse
        }
        return Self.extractFirstVideoID(from: html)
    }

    /// 広告（promoted…）を避けるため、まず通常の videoRenderer を探す。
    static func extractFirstVideoID(from html: String) -> String? {
        let patterns = [
            #""videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})""#,
            #""videoId":"([A-Za-z0-9_-]{11})""#,
            #"/watch\?v=([A-Za-z0-9_-]{11})"#,
        ]
        let range = NSRange(html.startIndex..., in: html)
        for pattern in patterns {
            guard let regex = try? NSRegularExpression(pattern: pattern),
                  let match = regex.firstMatch(in: html, range: range),
                  let idRange = Range(match.range(at: 1), in: html) else { continue }
            return String(html[idRange])
        }
        return nil
    }
}
