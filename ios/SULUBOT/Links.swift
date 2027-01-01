import Foundation

/// Decides where an address opens. Only my own website stays in the app.
struct Links {
    enum Place: Equatable {
        case app            // my website
        case home           // the front page the website shows right after signing in: SULUBOT opens instead
        case safari         // every other website
        case safariSignIn   // my website's pages that go on to Google and the like: Safari from the first step
        case system         // mail, phone, messages
        case nowhere
    }

    /// The website the app shows. This is the only place with its address.
    static let sulubot = URL(string: "https://magic-aqua-squirrel-24356.zap.cloud/app/sulubot")!

    let home: URL

    func isMine(_ url: URL) -> Bool {
        func port(_ u: URL) -> Int { u.port ?? (u.scheme?.lowercased() == "https" ? 443 : 80) }
        return url.scheme?.lowercased() == home.scheme?.lowercased()
            && url.host()?.lowercased() == home.host()?.lowercased()
            && port(url) == port(home)
    }

    /// `page` is the page that is open now.
    func place(for url: URL, from page: URL? = nil) -> Place {
        switch url.scheme?.lowercased() {
        case "http", "https":
            guard isMine(url) else { return .safari }
            // Google refuses to sign people in inside an app. Its sign-in can only be finished by the browser that
            // started it, so it has to start in Safari too.
            if url.path().hasPrefix("/auth/google/") || url.path().hasPrefix("/oauth/") { return .safariSignIn }
            if url.path() == "/app", url.query() == nil, let page, isMine(page), page.path() == "/login" { return .home }
            return .app
        case "about", "blob":
            return .app
        case "mailto", "tel", "sms":
            return .system
        default:
            return .nowhere
        }
    }

    /// What to say when a page doesn't load. Nothing (nil) when there is nothing wrong: a page that was left early,
    /// or one that turned into a download.
    static func problem(_ error: Error, online: Bool) -> Problem? {
        let e = error as NSError
        if e.domain == "WebKitErrorDomain" { return nil }
        guard e.domain == NSURLErrorDomain else { return online ? .server : .offline }
        switch e.code {
        case NSURLErrorCancelled:
            return nil
        case NSURLErrorNotConnectedToInternet, NSURLErrorDataNotAllowed, NSURLErrorInternationalRoamingOff:
            return .offline
        default:
            return online ? .server : .offline
        }
    }
}

enum Problem: Equatable {
    case offline   // the iPhone has no internet
    case server    // the internet works, the website doesn't answer
}
