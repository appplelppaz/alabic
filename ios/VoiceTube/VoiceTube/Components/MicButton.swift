import SwiftUI

/// 大きなマイクボタン。聞き取り中は波紋が広がる。
struct MicButton: View {
    let isListening: Bool
    let action: () -> Void

    @State private var pulse = false

    var body: some View {
        Button(action: action) {
            ZStack {
                if isListening {
                    Circle()
                        .stroke(Color.accentColor.opacity(0.4), lineWidth: 6)
                        .scaleEffect(pulse ? 1.45 : 1.0)
                        .opacity(pulse ? 0 : 1)
                        .animation(.easeOut(duration: 1.1).repeatForever(autoreverses: false), value: pulse)
                }
                Circle()
                    .fill(isListening ? Color.accentColor : Color.accentColor.opacity(0.9))
                    .shadow(color: .accentColor.opacity(0.45), radius: isListening ? 22 : 10)
                Image(systemName: isListening ? "waveform" : "mic.fill")
                    .font(.system(size: 64, weight: .semibold))
                    .foregroundStyle(.white)
                    .symbolEffect(.variableColor.iterative, isActive: isListening)
            }
            .frame(width: 170, height: 170)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(isListening ? "聞き取りを終える" : "話しかける")
        .onChange(of: isListening, initial: true) { _, listening in
            pulse = listening
        }
    }
}

#Preview {
    VStack(spacing: 40) {
        MicButton(isListening: false) {}
        MicButton(isListening: true) {}
    }
}
