import XCTest

/// The real app on a simulated iPhone, with this repository's own SuluClip running beside it (ios/ci/test_site.py).
/// The real website is never touched.
final class AppTests: XCTestCase {
    private let site = "http://localhost:8799"
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() { continueAfterFailure = false }

    // MARK: the tests

    func test1SignInThenStaySignedIn() {
        var app = launch(clean: true)
        XCTAssertTrue(app.webViews.secureTextFields.firstMatch.waitForExistence(timeout: 90), "no sign-in page")
        picture("1 Sign in")
        signIn(app)
        XCTAssertTrue(appears(sulubot(app), in: app), "signing in did not open SULUBOT")
        picture("2 SULUBOT")
        sleep(3)
        app.terminate()
        app = launch()
        XCTAssertTrue(appears(sulubot(app), in: app), "not signed in any more after closing the app")
        XCTAssertFalse(app.webViews.secureTextFields.firstMatch.exists)
    }

    func test2PullToRefresh() {
        let app = signedIn("/app/sulubot")
        XCTAssertTrue(appears(sulubot(app), in: app))
        let before = loads(app)
        XCTAssertGreaterThan(before, 0)
        let window = app.windows.firstMatch
        window.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.45))
            .press(forDuration: 0.02, thenDragTo: window.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.85)))
        let end = Date(timeIntervalSinceNow: 20)
        while loads(app) <= before, Date() < end { usleep(300_000) }
        XCTAssertGreaterThan(loads(app), before, "the page did not load again")
    }

    func test3OtherWebsitesOpenInSafari() {
        let app = signedIn("/terms")
        let link = app.webViews.links["Google API Services User Data Policy"].firstMatch
        XCTAssertTrue(appears(link, in: app))
        link.tap()
        tapIfThere(springboard.buttons["Open"])
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 30), "Safari did not open")
        picture("3 Safari")
        app.activate()
        XCTAssertTrue(app.webViews.staticTexts["Terms of Service"].firstMatch.waitForExistence(timeout: 20), "the app left its own page")
    }

    func test4DownloadToPhotos() {
        let app = signedIn("/app/videos")
        let link = app.webViews.links["Download"].firstMatch
        let save = app.buttons["Save to Photos"]
        for _ in 1...3 where !save.exists {             // again if a pop-up got in between
            XCTAssertTrue(appears(link, in: app), "no clip to download")
            link.tap()
            _ = save.waitForExistence(timeout: 20)
        }
        XCTAssertTrue(save.exists, "the clip did not download")
        picture("4 Downloaded")
        save.tap()
        for name in ["Allow", "OK", "Add Photos Only"] where tapIfThere(springboard.buttons[name], wait: 4) { break }
        XCTAssertTrue(app.staticTexts["Saved to Photos"].waitForExistence(timeout: 20), "Photos did not take the clip")
        picture("5 Saved to Photos")
    }

    func test5UploadFromPhotos() {
        let app = signedIn("/app/videos")
        openUpload(app)
        picture("6 Upload menu")
        button(app, startsWith: "Photo Library").tap()
        let photo = app.images.matching(NSPredicate(format: "label CONTAINS[c] 'video' OR label CONTAINS[c] 'photo'")).firstMatch
        XCTAssertTrue(photo.waitForExistence(timeout: 30), "Photos did not open")
        picture("7 Photos")
        photo.tap()
        for name in ["Add", "Done"] where tapIfThere(app.buttons[name].firstMatch, wait: 4) { break }
        let row = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] '.mp4' OR label CONTAINS[c] '.mov'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 60), "the video did not reach the page")
        picture("8 Video chosen")
    }

    func test6UploadFromFilesOpens() {
        let app = signedIn("/app/videos")
        openUpload(app)
        button(app, startsWith: "Choose File").tap()
        let files = app.descendants(matching: .any).matching(NSPredicate(format: "label IN {'Recents', 'Browse', 'On My iPhone', 'Cancel'}")).firstMatch
        XCTAssertTrue(files.waitForExistence(timeout: 30), "Files did not open")
        picture("9 Files")
    }

    func test7NoAnswerShowsTryAgain() {
        let app = launch(site: "http://localhost:8798")         // nothing runs there
        XCTAssertTrue(app.staticTexts["SULUBOT doesn't answer"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Try again"].isHittable)
        picture("10 No answer")
        app.buttons["Try again"].tap()
        XCTAssertTrue(app.staticTexts["SULUBOT doesn't answer"].waitForExistence(timeout: 60))
    }

    // MARK: helpers

    private func launch(_ page: String = "/app/sulubot", clean: Bool = false, site: String? = nil) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["SULUBOT_TEST_SITE"] = (site ?? self.site) + page
        if clean { app.launchEnvironment["SULUBOT_TEST_CLEAN"] = "1" }
        app.launch()
        return app
    }

    /// Opens one of the website's pages, signing in first if that is needed.
    private func signedIn(_ page: String) -> XCUIApplication {
        let first = launch()
        let form = first.webViews.secureTextFields.firstMatch, end = Date(timeIntervalSinceNow: 60)
        while !form.exists, !sulubot(first).exists, !first.webViews.buttons["Got it"].exists, Date() < end { usleep(300_000) }
        if form.exists {
            signIn(first)
            XCTAssertTrue(appears(sulubot(first), in: first))
            sleep(3)
        }
        if page == "/app/sulubot" { return first }
        first.terminate()
        return launch(page)
    }

    private func signIn(_ app: XCUIApplication) {
        let name = app.webViews.textFields.firstMatch, password = app.webViews.secureTextFields.firstMatch
        name.tap()
        name.typeText("test@example.com")
        password.tap()
        password.typeText("test-password-1\n")
        tapIfThere(app.buttons["Not Now"], wait: 3)             // the iPhone offers to keep the password
        tapIfThere(springboard.buttons["Not Now"], wait: 1)
    }

    private func sulubot(_ app: XCUIApplication) -> XCUIElement {
        app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS 'SULUBOT is ready to be switched on'")).firstMatch
    }

    private func loads(_ app: XCUIApplication) -> Int {
        let page = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'web-'")).firstMatch
        return page.exists ? Int(page.identifier.dropFirst(4)) ?? 0 : 0
    }

    private func openUpload(_ app: XCUIApplication) {
        let upload = app.webViews.buttons["Upload"].firstMatch
        XCTAssertTrue(appears(upload, in: app), "no upload button")
        upload.tap()
        XCTAssertTrue(button(app, startsWith: "Photo Library").waitForExistence(timeout: 15), "the upload menu did not open")
    }

    private func button(_ app: XCUIApplication, startsWith text: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", text)).firstMatch
    }

    /// Waits for something in the page, and closes SuluClip's own pop-ups on the way, as a person would: while "What's new"
    /// is open, the page behind it can't be used, and the card about publishing lies over the clip's buttons.
    private func appears(_ element: XCUIElement, in app: XCUIApplication) -> Bool {
        let end = Date(timeIntervalSinceNow: 90)
        var calm = 0
        while Date() < end {
            if let popup = [app.webViews.buttons["Got it"].firstMatch, app.webViews.buttons["Close"].firstMatch].first(where: { $0.exists && $0.isHittable }) {
                popup.tap()
                calm = 0
            } else if element.exists {
                calm += 1
                if calm > 2 { return true }         // there, and nothing opened over it for a moment
            }
            usleep(700_000)
        }
        print("ON SCREEN for \(name):")
        for line in app.debugDescription.split(separator: "\n").filter({ $0.contains("label:") || $0.contains("identifier:") }).prefix(70) {
            print("ON SCREEN", line.trimmingCharacters(in: .whitespaces).prefix(170))
        }
        return false
    }

    @discardableResult
    private func tapIfThere(_ element: XCUIElement, wait: TimeInterval = 3) -> Bool {
        guard element.waitForExistence(timeout: wait), element.isHittable else { return false }
        element.tap()
        return true
    }

    private func picture(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot(), quality: .medium)
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
