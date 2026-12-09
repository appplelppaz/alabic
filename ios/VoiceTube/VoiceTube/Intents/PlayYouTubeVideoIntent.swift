import AppIntents
import Foundation

/// Siri / ショートカットから呼べるアクション。アプリを開かずに Brave で動画を開く。
struct PlayYouTubeVideoIntent: AppIntent {
    static let title: LocalizedStringResource = "YouTubeで動画を再生"
    static let description = IntentDescription("見たい動画を伝えると、Brave で YouTube を開いて再生します。")

    @Parameter(title: "見たい動画", requestValueDialog: IntentDialog("どんな動画を見たいですか？"))
    var query: String

    static var parameterSummary: some ParameterSummary {
        Summary("YouTubeで \(\.$query) を再生")
    }

    func perform() async throws -> some IntentResult & OpensIntent {
        let cleaned = QueryCleaner.clean(query)
        let youtube = await VideoOpener.youtubeURL(forQuery: cleaned)
        let url = await VideoOpener.browserURL(for: youtube)
        return .result(opensIntent: OpenURLIntent(url))
    }
}

struct VoiceTubeShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: PlayYouTubeVideoIntent(),
            phrases: [
                "\(.applicationName)で動画を見る",
                "\(.applicationName)で再生",
                "\(.applicationName)で動画を探して",
            ],
            shortTitle: "動画を再生",
            systemImageName: "play.rectangle.fill"
        )
    }
}
