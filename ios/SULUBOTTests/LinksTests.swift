import XCTest
@testable import SULUBOT

final class LinksTests: XCTestCase {
    private let links = Links(home: URL(string: "https://my.example/app/sulubot")!)
    private func place(_ url: String, from page: String? = nil) -> Links.Place {
        links.place(for: URL(string: url)!, from: page.flatMap { URL(string: $0) })
    }

    func testOnlyMyWebsiteStaysInTheApp() {
        for url in ["https://my.example/app/sulubot", "https://my.example/login", "https://MY.example:443/app", "https://my.example/media/a/clip01.mp4?download=1",
                    "blob:https://my.example/123", "about:blank"] {
            XCTAssertEqual(place(url), .app, url)
        }
        for url in ["https://www.youtube.com/channel_switcher", "https://www.google.com/device", "https://accounts.google.com/o/oauth2/v2/auth",
                    "https://my.example.evil.com/app", "https://evil.com/my.example", "http://my.example/app", "https://my.example:8443/app", "https://user@evil.com/"] {
            XCTAssertEqual(place(url), .safari, url)
        }
    }

    func testSignInPagesThatNeedSafari() {
        XCTAssertEqual(place("https://my.example/auth/google/start?next=%2Fapp"), .safariSignIn)
        XCTAssertEqual(place("https://my.example/oauth/youtube/start"), .safariSignIn)
    }

    func testOtherKindsOfLinks() {
        XCTAssertEqual(place("mailto:me@my.example"), .system)
        XCTAssertEqual(place("tel:123"), .system)
        XCTAssertEqual(place("javascript:alert(1)"), .nowhere)
        XCTAssertEqual(place("file:///etc/hosts"), .nowhere)
        XCTAssertEqual(place("someapp://open"), .nowhere)
    }

    func testSigningInGoesToSulubot() {
        XCTAssertEqual(place("https://my.example/app", from: "https://my.example/login"), .home)
        XCTAssertEqual(place("https://my.example/app", from: "https://my.example/app/sulubot"), .app)
        XCTAssertEqual(place("https://my.example/app", from: "https://evil.com/login"), .app)
        XCTAssertEqual(place("https://my.example/app/videos", from: "https://my.example/login"), .app)
    }

    func testWhatIsSaidWhenAPageDoesNotLoad() {
        func says(_ code: Int, online: Bool) -> Problem? { Links.problem(NSError(domain: NSURLErrorDomain, code: code), online: online) }
        XCTAssertEqual(says(NSURLErrorNotConnectedToInternet, online: true), .offline)
        XCTAssertEqual(says(NSURLErrorTimedOut, online: false), .offline)
        XCTAssertEqual(says(NSURLErrorCannotConnectToHost, online: true), .server)
        XCTAssertEqual(says(NSURLErrorTimedOut, online: true), .server)
        XCTAssertNil(says(NSURLErrorCancelled, online: true))
        XCTAssertNil(Links.problem(NSError(domain: "WebKitErrorDomain", code: 102), online: true))     // it became a download
    }

    func testTheRealAddress() {
        XCTAssertEqual(Links.sulubot.scheme, "https")
        XCTAssertEqual(Links.sulubot.path(), "/app/sulubot")
        XCTAssertEqual(Links(home: Links.sulubot).place(for: Links.sulubot), .app)
    }

    func testWhatGoesToPhotos() {
        for name in ["a.mp4", "a.MOV", "a.jpg", "a.png"] { XCTAssertTrue(PhotoSaver.fits(URL(filePath: "/tmp/" + name)), name) }
        for name in ["clips.zip", "captions.srt", "sulubot-commands.json", "noending"] { XCTAssertFalse(PhotoSaver.fits(URL(filePath: "/tmp/" + name)), name) }
    }
}
