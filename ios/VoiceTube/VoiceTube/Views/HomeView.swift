import SwiftUI

struct HomeView: View {
    @State private var model = SearchViewModel()
    @AppStorage("listenOnLaunch") private var listenOnLaunch = true
    @State private var didAutoStart = false
    @State private var showSettings = false
    @FocusState private var typing: Bool

    var body: some View {
        ScrollView {
            VStack(spacing: 28) {
                statusView
                    .frame(maxWidth: .infinity, minHeight: 110)

                MicButton(isListening: model.speech.isListening) {
                    typing = false
                    Task { await model.toggleListening() }
                }

                Text("例:「猫の動画が見たい」「米津玄師のLemonを再生して」")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)

                typeField

                if !model.isBraveInstalled {
                    Label("Brave が見つからないため、既定のブラウザで開きます。", systemImage: "exclamationmark.triangle")
                        .font(.footnote)
                        .foregroundStyle(.orange)
                }

                historySection
            }
            .padding(24)
            .frame(maxWidth: 600)
            .frame(maxWidth: .infinity)
        }
        .navigationTitle("VoiceTube")
        .toolbar {
            Button {
                showSettings = true
            } label: {
                Image(systemName: "gearshape")
            }
        }
        .sheet(isPresented: $showSettings) {
            SettingsView(listenOnLaunch: $listenOnLaunch)
        }
        .task {
            guard listenOnLaunch, !didAutoStart else { return }
            didAutoStart = true
            await model.startListening()
        }
    }

    @ViewBuilder
    private var statusView: some View {
        VStack(spacing: 10) {
            switch model.phase {
            case .idle:
                Text("マイクを押して、見たい動画を話してください")
                    .font(.title3)
                    .foregroundStyle(.secondary)
            case .listening:
                Text("聞いています…")
                    .font(.headline)
                    .foregroundStyle(Color.accentColor)
                Text(model.speech.transcript.isEmpty ? "　" : model.speech.transcript)
                    .font(.title2.bold())
            case .searching(let query):
                ProgressView()
                Text("「\(query)」を探しています")
                    .font(.title3)
            case .opened(let query):
                Label("「\(query)」を開きました", systemImage: "play.circle.fill")
                    .font(.title3)
                    .foregroundStyle(.green)
            case .error(let message):
                Label(message, systemImage: "xmark.octagon")
                    .foregroundStyle(.red)
            }
        }
        .multilineTextAlignment(.center)
        .animation(.default, value: model.phase)
    }

    private var typeField: some View {
        HStack {
            TextField("文字で入力することもできます", text: $model.typedQuery)
                .textFieldStyle(.roundedBorder)
                .submitLabel(.search)
                .focused($typing)
                .onSubmit { Task { await model.submitTyped() } }
            Button {
                typing = false
                Task { await model.submitTyped() }
            } label: {
                Image(systemName: "play.fill")
            }
            .buttonStyle(.borderedProminent)
            .disabled(model.typedQuery.trimmingCharacters(in: .whitespaces).isEmpty)
        }
    }

    @ViewBuilder
    private var historySection: some View {
        if !model.history.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("最近の検索").font(.headline)
                    Spacer()
                    Button("消去", role: .destructive) { model.clearHistory() }
                        .font(.footnote)
                }
                ForEach(model.history, id: \.self) { query in
                    Button {
                        Task { await model.play(spoken: query) }
                    } label: {
                        HStack {
                            Image(systemName: "clock.arrow.circlepath")
                                .foregroundStyle(.secondary)
                            Text(query)
                            Spacer()
                            Image(systemName: "play.fill")
                                .foregroundStyle(Color.accentColor)
                        }
                        .padding(.vertical, 10)
                        .padding(.horizontal, 14)
                        .background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 12))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}

#Preview {
    NavigationStack { HomeView() }
}
