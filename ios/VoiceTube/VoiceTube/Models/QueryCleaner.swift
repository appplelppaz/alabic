import Foundation

/// 話し言葉の「〜が見たい」「〜を再生して」などを取り除き、検索語だけにする。
/// 例: 「YouTubeで猫の動画が見たいです」→「猫」
enum QueryCleaner {
    // 長いものから順に並べる（「を見たい」を「見たい」より先に）。
    private static let suffixes: [String] = [
        "してください", "ください", "お願いします", "お願い", "してほしい",
        "が見たいです", "を見たいです", "見たいです", "が見たいな", "を見たいな", "見たいな",
        "が見たい", "を見たい", "見たい",
        "が観たい", "を観たい", "観たい",
        "を見せて", "見せて", "を再生して", "再生して", "を再生",
        "を流して", "をかけて",
        "を検索して", "検索して", "を探して", "探して",
        "の動画", "動画", "のビデオ", "ビデオ",
        // 「な」「の」「が」は単語の一部（バナナ、まんが）にもなるので削らない。
        "です", "を",
    ]

    private static let prefixes: [String] = [
        "youtubeで", "youtube で", "ユーチューブで", "ブレイブで", "braveで",
        "えっと", "えーと", "あの",
    ]

    private static let trimSet = CharacterSet.whitespacesAndNewlines
        .union(.punctuationCharacters)
        .union(.symbols)

    static func clean(_ raw: String) -> String {
        var text = raw.trimmingCharacters(in: trimSet)
        var changed = true
        while changed {
            changed = false
            for suffix in suffixes where text.lowercased().hasSuffix(suffix) && text.count > suffix.count {
                text = String(text.dropLast(suffix.count)).trimmingCharacters(in: trimSet)
                changed = true
                break
            }
            for prefix in prefixes where text.lowercased().hasPrefix(prefix) && text.count > prefix.count {
                text = String(text.dropFirst(prefix.count)).trimmingCharacters(in: trimSet)
                changed = true
                break
            }
        }
        return text.isEmpty ? raw.trimmingCharacters(in: trimSet) : text
    }
}
