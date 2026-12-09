import AVFoundation
import Foundation
import Speech

/// 日本語の音声をリアルタイムで文字にする。話し終わって少し黙ると自動で止まる。
@MainActor
@Observable
final class SpeechRecognizer {
    enum SpeechError: LocalizedError {
        case unavailable
        var errorDescription: String? { "音声認識が今は使えません。ネット接続を確認してください。" }
    }

    private(set) var transcript = ""
    private(set) var isListening = false

    /// 認識が終わったときに、最終的な文字列を渡す。
    var onFinish: ((String) -> Void)?

    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "ja-JP"))
    private let audioEngine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var silenceTimer: Task<Void, Never>?

    /// 話し終わったと判断するまでの無音時間
    private let silenceAfterSpeech: Duration = .seconds(1.5)
    /// 何も話さなかったときに諦めるまでの時間
    private let silenceBeforeSpeech: Duration = .seconds(8)

    // MARK: - 許可

    func requestAuthorization() async -> Bool {
        guard await Self.speechAuthorization() == .authorized else { return false }
        return await AVAudioApplication.requestRecordPermission()
    }

    nonisolated private static func speechAuthorization() async -> SFSpeechRecognizerAuthorizationStatus {
        await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
        }
    }

    // MARK: - 開始・停止

    func start() throws {
        cancel()
        guard let recognizer, recognizer.isAvailable else { throw SpeechError.unavailable }

        transcript = ""
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .measurement, options: .duckOthers)
        try session.setActive(true, options: .notifyOthersOnDeactivation)

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = false
        request.taskHint = .search
        self.request = request

        Self.installTap(on: audioEngine.inputNode, request: request)
        audioEngine.prepare()
        try audioEngine.start()

        task = Self.makeTask(recognizer: recognizer, request: request) { [weak self] text, isFinal, failed in
            Task { @MainActor in
                self?.handle(text: text, isFinal: isFinal, failed: failed)
            }
        }
        isListening = true
        restartSilenceTimer(after: silenceBeforeSpeech)
    }

    /// 聞き取りを終えて、聞き取れた文字列を onFinish に渡す。
    func finish() {
        guard isListening else { return }
        let text = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
        cancel()
        if !text.isEmpty { onFinish?(text) }
    }

    /// 結果を使わずに止める。
    func cancel() {
        silenceTimer?.cancel()
        silenceTimer = nil
        if audioEngine.isRunning { audioEngine.stop() }
        audioEngine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        request = nil
        task?.cancel()
        task = nil
        isListening = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    // MARK: - 内部

    private func handle(text: String?, isFinal: Bool, failed: Bool) {
        guard isListening else { return }
        if let text, !text.isEmpty {
            transcript = text
            restartSilenceTimer(after: silenceAfterSpeech)
        }
        if isFinal || failed { finish() }
    }

    private func restartSilenceTimer(after delay: Duration) {
        silenceTimer?.cancel()
        silenceTimer = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled else { return }
            self?.finish()
        }
    }

    // 音声スレッドで呼ばれるクロージャは MainActor から切り離して作る。
    nonisolated private static func installTap(on input: AVAudioInputNode,
                                               request: SFSpeechAudioBufferRecognitionRequest) {
        let format = input.outputFormat(forBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            request.append(buffer)
        }
    }

    nonisolated private static func makeTask(
        recognizer: SFSpeechRecognizer,
        request: SFSpeechAudioBufferRecognitionRequest,
        handler: @escaping @Sendable (String?, Bool, Bool) -> Void
    ) -> SFSpeechRecognitionTask {
        recognizer.recognitionTask(with: request) { result, error in
            handler(result?.bestTranscription.formattedString, result?.isFinal ?? false, error != nil)
        }
    }
}
