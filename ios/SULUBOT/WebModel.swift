import Combine
import Network
import SwiftUI
import WebKit

/// The website, and everything around it: where links open, downloads, refreshing, and what to show when it can't load.
@MainActor
final class WebModel: NSObject, ObservableObject {
    enum Screen: Equatable { case loading, page, failed(Problem) }

    struct Saved: Identifiable, Equatable {
        let id = UUID()
        let file: URL
    }

    struct Note: Identifiable {
        let id = UUID()
        let title: String
        let text: String
        var settings = false        // with a button to the iPhone's settings
    }

    static let pullNeeded: CGFloat = 120

    @Published private(set) var screen: Screen = .loading
    @Published private(set) var pull: CGFloat = 0
    @Published private(set) var refreshing = false
    @Published private(set) var downloading = false
    @Published private(set) var downloaded: Double = 0
    @Published private(set) var saving = false
    @Published private(set) var toast: String?
    @Published var saved: Saved?
    @Published var sharing: Saved?
    @Published var note: Note?
    @Published var askReload = false
    @Published var askSafari: URL?

    let web: WKWebView
    private let links: Links
    private let network = NWPathMonitor()
    private var online = true
    private var uploads = 0
    #if DEBUG
    private var loads = 0
    #endif
    private var current: WKDownload?
    private var currentFile: URL?
    private var watching: AnyCancellable?

    override init() {
        #if DEBUG
        // the tests use a SuluClip of their own, never the real website
        let test = ProcessInfo.processInfo.environment["SULUBOT_TEST_SITE"]
        let home = test.flatMap { URL(string: $0) } ?? Links.sulubot
        #else
        let home = Links.sulubot
        #endif
        links = Links(home: home)

        let setup = WKWebViewConfiguration()
        setup.websiteDataStore = .default()                 // kept on the iPhone: you stay signed in
        setup.allowsInlineMediaPlayback = true
        setup.mediaTypesRequiringUserActionForPlayback = .audio
        setup.preferences.isElementFullscreenEnabled = true
        setup.ignoresViewportScaleLimits = true             // zooming with two fingers works, as in Safari
        setup.applicationNameForUserAgent = "SULUBOT-iPhone"
        setup.userContentController.addUserScript(
            WKUserScript(source: PageScript.source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: setup)
        super.init()

        setup.userContentController.add(self, name: "sulubot")
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        try? FileManager.default.removeItem(at: Self.folder)        // downloads left over from last time

        network.pathUpdateHandler = { [weak self] path in
            let online = path.status == .satisfied
            Task { @MainActor in self?.networkChanged(online) }
        }
        network.start(queue: .main)

        #if DEBUG
        web.isInspectable = true
        if ProcessInfo.processInfo.environment["SULUBOT_TEST_CLEAN"] != nil {
            WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) {
                Task { @MainActor in self.open(home) }
            }
            return
        }
        #endif
        open(home)
    }

    // MARK: loading

    private func open(_ url: URL) {
        web.load(URLRequest(url: url, timeoutInterval: 30))
    }

    func tryAgain() {
        screen = .loading
        if let url = web.url, links.isMine(url) { open(url) } else { open(links.home) }
    }

    private func networkChanged(_ now: Bool) {
        online = now
        if now, screen == .failed(.offline) { tryAgain() }
    }

    private func loaded() {
        refreshing = false
        screen = .page
        #if DEBUG
        loads += 1
        web.accessibilityIdentifier = "web-\(loads)"       // the tests see from this that the page really loaded again
        #endif
    }

    private func failed(_ error: Error) {
        refreshing = false
        if let problem = Links.problem(error, online: online) {
            screen = .failed(problem)
        } else if screen == .loading, !web.isLoading {
            screen = web.url == nil ? .failed(.server) : .page
        }
    }

    // MARK: pull to refresh

    private func pulled(_ amount: CGFloat, go: Bool) {
        guard screen == .page, !refreshing else { pull = 0; return }
        let before = pull
        pull = amount
        if before < Self.pullNeeded, amount >= Self.pullNeeded { UIImpactFeedbackGenerator(style: .medium).impactOccurred() }
        if go, before >= Self.pullNeeded { refresh() }
    }

    private func refresh() {
        guard uploads == 0 else { askReload = true; return }
        web.evaluateJavaScript(PageScript.unsaved) { [weak self] unsaved, _ in
            let wait = unsaved as? Bool ?? false
            Task { @MainActor in
                if wait { self?.askReload = true } else { self?.reload() }
            }
        }
    }

    func reload() {
        refreshing = true
        web.reload()
    }

    private func uploading(_ count: Int) {
        uploads = count
        UIApplication.shared.isIdleTimerDisabled = count > 0        // an upload stops when the iPhone locks itself
    }

    // MARK: other apps

    /// Always Safari, also when the YouTube app or another browser would like to have the link: making the SULUBOT channel
    /// and typing Google's code only work in a browser. If an iPhone doesn't know Safari's own kind of address, the
    /// normal way is used.
    func safari(_ url: URL) {
        let url = url.absoluteURL
        guard let direct = URL(string: "x-safari-" + url.absoluteString) else { UIApplication.shared.open(url); return }
        UIApplication.shared.open(direct, options: [:]) { done in
            if !done { UIApplication.shared.open(url) }
        }
    }

    func openSettings() {
        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
    }

    // MARK: saving a clip

    func saveToPhotos(_ item: Saved) {
        guard !saving else { return }
        saving = true
        Task {
            let outcome = await PhotoSaver.save(item.file)
            saving = false
            switch outcome {
            case .saved:
                saved = nil
                try? FileManager.default.removeItem(at: item.file)
                say("Saved to Photos")
            case .notAllowed:
                note = Note(title: "Photos is switched off", text: "Allow SULUBOT to add to Photos in Settings, then try again.", settings: true)
            case .failed:
                note = Note(title: "Photos didn't take it", text: "Use Share or save to Files instead.")
            }
        }
    }

    func share(_ item: Saved) {
        saved = nil
        sharing = item
    }

    private func say(_ text: String) {
        toast = text
        Task {
            try? await Task.sleep(for: .seconds(2.5))
            if toast == text { toast = nil }
        }
    }

    func stopDownload() {
        current?.cancel()
        endDownload()
    }

    private func endDownload() {
        watching = nil
        current = nil
        currentFile = nil
        downloading = false
        downloaded = 0
    }

    private func begin(_ new: WKDownload) {
        current?.cancel()
        current = new
        currentFile = nil
        downloading = true
        downloaded = 0
        new.delegate = self
        watching = new.progress.publisher(for: \.fractionCompleted).receive(on: DispatchQueue.main)
            .sink { [weak self] part in self?.downloaded = part }
    }

    private static let folder = FileManager.default.temporaryDirectory.appending(path: "downloads", directoryHint: .isDirectory)
}

// MARK: - where pages open

extension WebModel: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        let place = links.place(for: url, from: webView.url)
        if navigationAction.shouldPerformDownload, place == .app { return decisionHandler(.download) }
        if let frame = navigationAction.targetFrame, !frame.isMainFrame { return decisionHandler(.allow) }   // a player inside a page
        if place == .app { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        switch place {
        case .app, .nowhere: break
        case .home: open(links.home)
        case .safari: safari(url)
        case .safariSignIn: askSafari = url
        case .system: UIApplication.shared.open(url)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void) {
        let answer = navigationResponse.response as? HTTPURLResponse
        let attached = answer?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") ?? false
        if navigationResponse.isForMainFrame, let answer, answer.statusCode >= 500 {        // the server is restarting
            decisionHandler(.cancel)
            refreshing = false
            screen = .failed(.server)
        } else if attached || !navigationResponse.canShowMIMEType {
            decisionHandler(.download)
        } else if navigationResponse.isForMainFrame, answer?.mimeType == "application/json" {
            // a download the website refused: it answers with a message for programs, not with a page
            decisionHandler(.cancel)
            note = Note(title: "That download didn't work", text: "Pull down to refresh the page, then try again.")
        } else {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        uploading(0)
        pull = 0
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loaded() }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {      // the iPhone needed the memory
        screen = .loading
        tryAgain()
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { begin(download) }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { begin(download) }
}

// MARK: - downloads

extension WebModel: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping @MainActor @Sendable (URL?) -> Void) {
        let folder = Self.folder.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        do {
            if let status = (response as? HTTPURLResponse)?.statusCode, status >= 400 { throw URLError(.badServerResponse) }
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let name = suggestedFilename.replacingOccurrences(of: "/", with: "-")
            let file = folder.appending(path: name.isEmpty ? "clip.mp4" : name)
            if download === current { currentFile = file }
            completionHandler(file)
        } catch {
            completionHandler(nil)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard download === current else { return }
        let file = currentFile
        endDownload()
        guard let file else { return }
        if PhotoSaver.fits(file) { saved = Saved(file: file) } else { sharing = Saved(file: file) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        guard download === current else { return }
        endDownload()
        note = Note(title: "The download stopped", text: "Check your internet and try again.")
    }
}

// MARK: - messages from the page, and the website's own pop-ups

extension WebModel: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let body = message.body as? [String: Any] else { return }
        if let count = body["uploads"] as? Int { uploading(count) }
        if let amount = body["pull"] as? Double { pulled(amount, go: body["go"] as? Bool ?? false) }
    }
}

extension WebModel: WKUIDelegate {
    /// A link that wants a new window. My own pages open in the one there is; the others were sent to Safari before this.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, links.isMine(url) { webView.load(navigationAction.request) }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor @Sendable () -> Void) {
        ask(message, [("OK", .default, { completionHandler() })]) { completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
        ask(message, [("Cancel", .cancel, { completionHandler(false) }), ("OK", .default, { completionHandler(true) })]) { completionHandler(false) }
    }

    private func ask(_ text: String, _ buttons: [(String, UIAlertAction.Style, () -> Void)], orElse: () -> Void) {
        var top = web.window?.rootViewController
        while let next = top?.presentedViewController { top = next }
        guard let top, !top.isBeingDismissed else { return orElse() }
        let alert = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        for (title, style, action) in buttons { alert.addAction(UIAlertAction(title: title, style: style) { _ in action() }) }
        top.present(alert, animated: true)
    }
}
