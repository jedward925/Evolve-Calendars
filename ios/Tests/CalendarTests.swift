import XCTest

private struct Stopped: Error {}

@MainActor
final class CalendarTests: XCTestCase {
    private let app = XCUIApplication()
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private let server = URL(string: ProcessInfo.processInfo.environment["EVOLVE_URL"]!)!
    private var web: XCUIElement { app.webViews.firstMatch }

    func testCalendar() async throws {
        continueAfterFailure = false
        app.launchArguments = ["-address", server.absoluteString]
        app.launch()
        try signIn()
        try addEvent()
        try dragEvent()
        try goToDate()
        try printCalendar()
        try await alertArrives()
        try staysSignedIn()
        try changeAddress()
    }

    private func signIn() throws {
        let email = web.textFields["Email"]
        try wait(email, 60)
        picture("2 sign in")
        let password = web.secureTextFields["Password"]
        try focus(email)
        email.typeText("test@example.com")
        try focus(password)
        password.typeText("password1")
        web.buttons["Sign in"].tap()
        try wait(event("Dentist"), 60)
        picture("3 month")
    }

    private func addEvent() throws {
        web.buttons["Add event"].firstMatch.tap()
        let title = web.textFields["Title"]
        try wait(title)
        try focus(title)
        title.typeText("First event")
        picture("4 new event")
        web.buttons["Save"].tap()
        try wait(event("First event"))
        picture("5 saved")
    }

    private func dragEvent() throws {
        let from = event("Dentist").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        let day = web.buttons[ProcessInfo.processInfo.environment["EVOLVE_NEXT_DAY"]!]
        let to = day.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).withOffset(CGVector(dx: 0, dy: 30))
        from.press(forDuration: 0.8, thenDragTo: to, withVelocity: .slow, thenHoldForDuration: 0.3)
        try wait(web.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Moved “Dentist”'")).firstMatch)
        picture("6 dragged")
    }

    private func goToDate() throws {
        web.buttons["Go to date"].coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        let picker = app.datePickers.firstMatch
        try wait(picker)
        picture("7 go to date")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.97)).tap()
        if picker.exists { app.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.5)).tap() }
        try gone(picker, 10)
    }

    private func printCalendar() throws {
        web.buttons["Print"].firstMatch.tap()
        let printer = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] 'printer'")).firstMatch
        try wait(printer, 30)
        sleep(2)
        picture("8 print")
        let close = app.buttons.matching(NSPredicate(format: "label IN {'Cancel', 'Close', 'close'}")).firstMatch
        if close.exists { close.tap() } else { app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.9)).tap() }
        try gone(printer, 15)
    }

    private func alertArrives() async throws {
        try await addAlertFromAnotherDevice()
        let allow = springboard.buttons["Allow"]
        try wait(allow, 60)
        picture("9 permission")
        allow.tap()
        sleep(3)
        XCUIDevice.shared.press(.home)
        let alert = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Phone alert'")).firstMatch
        try wait(alert, 240)
        picture("10 alert")
        alert.tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30))
        try wait(event("Phone alert"), 60)
        picture("11 opened from alert")
    }

    private func staysSignedIn() throws {
        app.terminate()
        app.launch()
        try wait(event("First event"), 60)
        XCUIDevice.shared.orientation = .landscapeLeft
        sleep(2)
        picture("12 sideways")
        XCUIDevice.shared.orientation = .portrait
        sleep(1)
    }

    private func changeAddress() throws {
        web.buttons["Settings"].firstMatch.tap()
        let change = web.buttons["Use another address"]
        try wait(change)
        XCTAssertTrue(web.buttons["Turn off alerts on this device"].exists)
        picture("13 settings")
        for _ in 0..<8 where !change.isHittable { web.swipeUp() }
        change.tap()
        let field = app.textFields["address"]
        try wait(field)
        picture("14 change address")
        try type("localhost:1", into: field)
        try wait(app.staticTexts["That address could not be reached. Check it and your internet connection."], 30)
        try type(server.absoluteString, into: field)
        try gone(field, 30)
        try wait(event("First event"), 60)
        picture("15 connected again")
    }

    private func type(_ text: String, into field: XCUIElement) throws {
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 40) + text)
        app.buttons["Connect"].tap()
    }

    private func focus(_ field: XCUIElement, line: UInt = #line) throws {
        for _ in 0..<5 {
            field.tap()
            let focused = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hasKeyboardFocus == true"), object: field)
            let ready = XCTWaiter.wait(for: [focused], timeout: 5) == .completed
            let tip = app.buttons["Continue"]
            if tip.exists { tip.tap() } else if ready { return }
        }
        picture("failed")
        XCTFail("Could not type in: \(field)", line: line)
        throw Stopped()
    }

    private func event(_ title: String) -> XCUIElement {
        web.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", title)).firstMatch
    }

    private func wait(_ element: XCUIElement, _ seconds: Double = 20, line: UInt = #line) throws {
        if element.waitForExistence(timeout: seconds) { return }
        picture("failed")
        XCTFail("Not found: \(element)\n\(app.debugDescription)", line: line)
        throw Stopped()
    }

    private func gone(_ element: XCUIElement, _ seconds: Double, line: UInt = #line) throws {
        if element.waitForNonExistence(timeout: seconds) { return }
        picture("failed")
        XCTFail("Still there: \(element)\n\(app.debugDescription)", line: line)
        throw Stopped()
    }

    private func picture(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func addAlertFromAnotherDevice() async throws {
        let session = URLSession(configuration: .ephemeral)
        func call(_ method: String, _ path: String, _ body: [String: Any]? = nil) async throws -> [String: Any] {
            var request = URLRequest(url: server.appendingPathComponent("api/\(path)"))
            request.httpMethod = method
            request.setValue("1", forHTTPHeaderField: "x-evolve")
            request.setValue("application/json", forHTTPHeaderField: "content-type")
            request.httpBody = try body.map { try JSONSerialization.data(withJSONObject: $0) }
            let (data, response) = try await session.data(for: request)
            XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200, String(decoding: data, as: UTF8.self))
            return try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
        }
        _ = try await call("POST", "login", ["email": "test@example.com", "password": "password1"])
        let calendars = try await call("GET", "state")["calendars"] as? [[String: Any]]
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(identifier: "UTC")
        format.dateFormat = "yyyy-MM-dd'T'HH:mm"
        let start = format.string(from: Date(timeIntervalSinceNow: 150))
        _ = try await call("POST", "events", ["calendarId": calendars![0]["id"]!, "title": "Phone alert", "start": start, "end": start, "allDay": false, "tz": "UTC", "reminders": [["minutes": 0, "email": false, "alert": true]]])
    }
}
