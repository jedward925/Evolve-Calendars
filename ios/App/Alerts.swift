import BackgroundTasks
import Foundation
import UserNotifications
import WebKit

@MainActor
enum Alerts {
    nonisolated static let refreshTask = "com.evolvecalendars.app.refresh"
    private struct Upcoming: Decodable { let key: String; let at: Double; let title: String; let body: String; let day: String }
    private static let center = UNUserNotificationCenter.current()
    private static var waiting: Task<Void, Never>?

    private static var wanted: Bool {
        get { UserDefaults.standard.object(forKey: "alerts") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "alerts") }
    }

    static func on() async -> Bool {
        guard wanted else { return false }
        return await center.notificationSettings().authorizationStatus == .authorized
    }

    static func turnOn() async -> String? {
        wanted = true
        guard (try? await center.requestAuthorization(options: [.alert, .sound])) == true else {
            return "Alerts are blocked for this app. Open the Settings app on this device, choose Evolve Calendars, then Notifications, and allow them."
        }
        updateSoon()
        return nil
    }

    static func turnOff() {
        wanted = false
        clear()
    }

    static func clear() {
        waiting?.cancel()
        center.removeAllPendingNotificationRequests()
    }

    static func updateSoon() {
        waiting?.cancel()
        waiting = Task {
            try? await Task.sleep(nanoseconds: 400_000_000)
            if !Task.isCancelled { await update() }
        }
    }

    static func update(tries: Int = 6) async {
        guard wanted else { return }
        let server = Address.saved
        var request = URLRequest(url: server.appendingPathComponent("api/upcoming"), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.httpShouldHandleCookies = false
        let cookies = await WKWebsiteDataStore.default().httpCookieStore.allCookies().filter { $0.domain == server.host && (!$0.isSecure || server.scheme == "https") }
        HTTPCookie.requestHeaderFields(with: cookies).forEach { request.setValue($1, forHTTPHeaderField: $0) }
        guard let (data, response) = try? await URLSession.shared.data(for: request), !Task.isCancelled else { return }
        let status = (response as? HTTPURLResponse)?.statusCode
        if status == 401 { return center.removeAllPendingNotificationRequests() }
        guard status == 200, let list = try? JSONDecoder().decode([Upcoming].self, from: data) else { return }
        if !list.isEmpty, await center.notificationSettings().authorizationStatus == .notDetermined {
            _ = try? await center.requestAuthorization(options: [.alert, .sound])
        }
        let old = await center.pendingNotificationRequests().map(\.identifier)
        guard !Task.isCancelled, wanted, Address.saved == server else { return }
        center.removePendingNotificationRequests(withIdentifiers: Array(Set(old).subtracting(list.map(\.key))))
        var refused = false
        for alert in list {
            let seconds = alert.at / 1000 - Date().timeIntervalSince1970
            guard seconds > 0 else { continue }
            if Task.isCancelled { return }
            let content = UNMutableNotificationContent()
            content.title = alert.title
            content.body = alert.body
            content.sound = .default
            content.userInfo = ["day": alert.day]
            do {
                try await center.add(UNNotificationRequest(identifier: alert.key, content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)))
            } catch {
                refused = true
            }
        }
        guard refused, tries > 1, await center.notificationSettings().authorizationStatus == .authorized else { return }
        try? await Task.sleep(nanoseconds: 500_000_000)
        if !Task.isCancelled { await update(tries: tries - 1) }
    }

    nonisolated static func planRefresh() {
        let request = BGAppRefreshTaskRequest(identifier: refreshTask)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 3600)
        try? BGTaskScheduler.shared.submit(request)
    }
}
