import SwiftUI
import WebKit

/// SuluClip's own colors (web/index.html): orange, dark brown and white.
extension Color {
    static let brand = Color("Brand")
    static let ink = Color("Ink")
    static let soft = Color("Soft")
}

struct MainView: View {
    @EnvironmentObject private var model: WebModel

    var body: some View {
        ZStack {
            Color.white.ignoresSafeArea()
            WebPage(view: model.web)        // below the clock: SuluClip's pages leave no room for it. They do for the bottom edge
                .ignoresSafeArea(.container, edges: .bottom)
                .ignoresSafeArea(.keyboard)
                .accessibilityHidden(model.screen != .page)

            if model.pull > 0 || model.refreshing {
                PullBadge(part: model.pull / WebModel.pullNeeded, spinning: model.refreshing)
                    .frame(maxHeight: .infinity, alignment: .top)
                    .allowsHitTesting(false)
            }

            VStack(spacing: 10) {
                Spacer()
                if let text = model.toast { Toast(text: text) }
                if model.downloading { DownloadCard() }
                if let item = model.saved { SavedCard(item: item) }
            }
            .padding(12)
            .animation(.snappy, value: model.saved)
            .animation(.snappy, value: model.downloading)
            .animation(.snappy, value: model.toast)

            switch model.screen {
            case .loading: LoadingView().transition(.opacity)
            case .failed(let problem): ProblemView(problem: problem).transition(.opacity)
            case .page: EmptyView()
            }
        }
        .animation(.easeOut(duration: 0.25), value: model.screen)
        .sheet(item: $model.sharing) { ShareSheet(file: $0.file).presentationDetents([.medium, .large]) }
        .alert(model.note?.title ?? "", isPresented: shown($model.note), presenting: model.note) { note in
            if note.settings { Button("Open Settings") { model.openSettings() } }
            Button("OK", role: .cancel) {}
        } message: { Text($0.text) }
        .alert("Refresh anyway?", isPresented: $model.askReload) {
            Button("Refresh", role: .destructive) { model.reload() }
            Button("Cancel", role: .cancel) {}
        } message: { Text("Something is still uploading or not saved yet. Refreshing stops it.") }
        .alert("This opens in Safari", isPresented: shown($model.askSafari), presenting: model.askSafari) { url in
            Button("Open Safari") { model.safari(url) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in Text("Google and other sign-in pages need Safari. Signing in there doesn't sign you in here: in the app, use the sign-in form.") }
    }

    private func shown<T>(_ value: Binding<T?>) -> Binding<Bool> {
        Binding(get: { value.wrappedValue != nil }, set: { if !$0 { value.wrappedValue = nil } })
    }
}

private struct WebPage: UIViewRepresentable {
    let view: WKWebView
    func makeUIView(context: Context) -> WKWebView { view }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

/// The same picture in the same place as the launch screen, so the one turns into the other without a jump.
private struct LoadingView: View {
    var body: some View {
        ZStack {
            Color.brand
            Image("Robot")
            VStack(spacing: 14) {
                Spacer()
                ProgressView().controlSize(.large).tint(Color.ink)
                Text("Loading SULUBOT").font(.headline).foregroundStyle(Color.ink)
            }
            .padding(.bottom, 90)
        }
        .ignoresSafeArea()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("loading")
    }
}

private struct ProblemView: View {
    @EnvironmentObject private var model: WebModel
    let problem: Problem

    var body: some View {
        ZStack {
            Color.white.ignoresSafeArea()
            ScrollView {
                VStack(spacing: 14) {
                    Image("RobotAsleep").resizable().scaledToFit().frame(width: 190).accessibilityHidden(true)
                    Text(problem == .offline ? "No internet" : "SULUBOT doesn't answer")
                        .font(.title.bold()).foregroundStyle(Color.ink)
                    Text(problem == .offline
                         ? "Check Wi-Fi or mobile data, then try again."
                         : "Your internet works, but the website is not there right now. It may be restarting. Try again in a minute.")
                        .foregroundStyle(Color.ink.opacity(0.75))
                    MainButton("Try again") { model.tryAgain() }.padding(.top, 10)
                }
                .multilineTextAlignment(.center)
                .frame(maxWidth: 340)
                .frame(maxWidth: .infinity)
                .padding(24)
                .containerRelativeFrame(.vertical) { height, _ in max(height, 420) }
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }
}

private struct PullBadge: View {
    let part: CGFloat
    let spinning: Bool

    var body: some View {
        ZStack {
            Circle().fill(.white).shadow(color: Color.ink.opacity(0.2), radius: 8, y: 2)
            if spinning {
                ProgressView().tint(Color.ink)
            } else {
                Circle().trim(from: 0, to: min(part, 1)).stroke(Color.brand, style: .init(lineWidth: 4, lineCap: .round))
                    .rotationEffect(.degrees(-90)).padding(7)
                Image(systemName: "arrow.down").font(.footnote.bold()).foregroundStyle(Color.ink)
                    .rotationEffect(.degrees(part >= 1 ? 180 : 0)).animation(.snappy, value: part >= 1)
            }
        }
        .frame(width: 42, height: 42)
        .padding(.top, spinning ? 14 : min(part, 1.3) * 34 - 20)
        .opacity(spinning ? 1 : min(part * 1.6, 1))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spinning ? "Refreshing" : "Pull to refresh")
        .accessibilityIdentifier(spinning ? "refreshing" : "pulling")
    }
}

private struct DownloadCard: View {
    @EnvironmentObject private var model: WebModel

    var body: some View {
        HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Downloading").font(.subheadline.weight(.semibold)).foregroundStyle(Color.ink)
                ProgressView(value: min(max(model.downloaded, 0), 1)).tint(Color.brand)
            }
            Button("Stop") { model.stopDownload() }.font(.subheadline.weight(.semibold)).foregroundStyle(Color.ink).frame(minWidth: 44, minHeight: 44)
        }
        .card()
    }
}

private struct SavedCard: View {
    @EnvironmentObject private var model: WebModel
    let item: WebModel.Saved

    var body: some View {
        VStack(spacing: 10) {
            Text("Your clip is downloaded").font(.headline).foregroundStyle(Color.ink)
            Text(item.file.deletingPathExtension().lastPathComponent).font(.subheadline).foregroundStyle(Color.ink.opacity(0.75)).lineLimit(1)
            MainButton(model.saving ? "Saving…" : "Save to Photos") { model.saveToPhotos(item) }.disabled(model.saving).padding(.top, 4)
            Button { model.share(item) } label: {
                Text("Share or save to Files").fontWeight(.semibold).frame(maxWidth: .infinity, minHeight: 48)
                    .background(Color.soft, in: .rect(cornerRadius: 12))
            }
            .foregroundStyle(Color.ink)
            Button("Not now") { model.saved = nil }.foregroundStyle(Color.ink.opacity(0.75)).frame(minHeight: 44)
        }
        .card()
    }
}

private struct Toast: View {
    let text: String
    var body: some View {
        Text(text).font(.subheadline.weight(.semibold)).foregroundStyle(.white)
            .padding(.horizontal, 18).padding(.vertical, 12)
            .background(Color.ink, in: .capsule)
    }
}

private struct MainButton: View {
    let title: String
    let action: () -> Void
    init(_ title: String, action: @escaping () -> Void) { self.title = title; self.action = action }

    var body: some View {
        Button(action: action) {
            Text(title).font(.headline).foregroundStyle(Color.ink).frame(maxWidth: .infinity, minHeight: 52)
                .background(Color.brand, in: .rect(cornerRadius: 12))
        }
    }
}

private extension View {
    func card() -> some View {
        padding(16).frame(maxWidth: 440).background(.white, in: .rect(cornerRadius: 20))
            .shadow(color: Color.ink.opacity(0.22), radius: 20, y: 6)
    }
}

private struct ShareSheet: UIViewControllerRepresentable {
    let file: URL
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: [file], applicationActivities: nil) }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
