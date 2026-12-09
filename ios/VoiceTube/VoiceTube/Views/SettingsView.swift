import SwiftUI

struct SettingsView: View {
    @Binding var listenOnLaunch: Bool
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("起動したらすぐ聞き取りを始める", isOn: $listenOnLaunch)
                }
                Section("Siri で使う") {
                    Text("「Hey Siri、VoiceTubeで動画を見る」と話すと、見たい動画を聞き返してくれます。")
                    Text("ショートカット App で「YouTubeで動画を再生」アクションを追加すれば、好きな呼びかけ（例:「YouTube見たい」）にできます。")
                }
                .font(.callout)
                Section("自動再生について") {
                    Text("Brave の設定 > サイトの設定（Shields）で「自動再生」を許可すると、開いた動画がすぐ再生されやすくなります。")
                        .font(.callout)
                }
            }
            .navigationTitle("設定")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完了") { dismiss() }
                }
            }
        }
    }
}
