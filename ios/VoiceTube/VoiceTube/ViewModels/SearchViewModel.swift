import SwiftUI

@MainActor
@Observable
final class SearchViewModel {
    enum Phase: Equatable {
        case idle
        case listening
        case searching(String)
        case opened(String)
        case error(String)
    }

    var phase: Phase = .idle
    var typedQuery = ""
    private(set) var history: [String] = []

    let speech = SpeechRecognizer()

    private let historyKey = "searchHistory"
    private let maxHistory = 20

    init() {
        history = UserDefaults.standard.stringArray(forKey: historyKey) ?? []
        speech.onFinish = { [weak self] text in
            Task { await self?.play(spoken: text) }
        }
    }

    var isBraveInstalled: Bool { VideoOpener.isBraveInstalled }

    // MARK: - 操作

    func toggleListening() async {
        if speech.isListening {
            speech.finish()
            if phase == .listening { phase = .idle }
        } else {
            await startListening()
        }
    }

    func startListening() async {
        guard await speech.requestAuthorization() else {
            phase = .error("マイクと音声認識の許可が必要です。設定アプリ > VoiceTube から許可してください。")
            return
        }
        do {
            try speech.start()
            phase = .listening
        } catch {
            phase = .error(error.localizedDescription)
        }
    }

    func submitTyped() async {
        let text = typedQuery
        typedQuery = ""
        await play(spoken: text)
    }

    /// 話した（入力した）言葉で検索し、Brave で動画を開く。
    func play(spoken: String) async {
        let query = QueryCleaner.clean(spoken)
        guard !query.isEmpty else {
            phase = .idle
            return
        }
        phase = .searching(query)
        let youtube = await VideoOpener.youtubeURL(forQuery: query)
        let url = VideoOpener.browserURL(for: youtube)
        let opened = await UIApplication.shared.open(url)
        phase = opened ? .opened(query) : .error("ブラウザを開けませんでした。")
        remember(query)
    }

    func clearHistory() {
        history = []
        UserDefaults.standard.removeObject(forKey: historyKey)
    }

    private func remember(_ query: String) {
        history.removeAll { $0 == query }
        history.insert(query, at: 0)
        history = Array(history.prefix(maxHistory))
        UserDefaults.standard.set(history, forKey: historyKey)
    }
}
