import Capacitor
import Foundation
import UserNotifications

private struct BetterBfPendingNotification {
    let id: Int
    let title: String
    let body: String
    let at: Date
}

@objc(BetterBfNotificationsPlugin)
class BetterBfNotificationsPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    let identifier = "BetterBfNotificationsPlugin"
    let jsName = "BetterBfNotifications"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise)
    ]

    private let notificationIdsKey = "better_bf_notification_ids"

    override func load() {
        bridge?.notificationRouter.localNotificationHandler = self
    }

    @objc func sync(_ call: CAPPluginCall) {
        guard let notifications = call.getArray("notifications", JSObject.self) else {
            call.reject("notifications must be an array")
            return
        }

        let pending = normalize(notifications)
        if pending.isEmpty {
            cancelStoredNotifications()
            call.resolve(["scheduled": 0])
            return
        }

        UNUserNotificationCenter.current().getNotificationSettings { [weak self] settings in
            guard let self = self else { return }
            guard self.canPost(settings) else {
                self.cancelStoredNotifications()
                call.resolve(["scheduled": 0])
                return
            }

            self.replaceScheduledNotifications(pending, call)
        }
    }

    @objc override func checkPermissions(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { [weak self] settings in
            call.resolve(["display": self?.permissionText(settings) ?? "prompt"])
        }
    }

    @objc override func requestPermissions(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { [weak self] settings in
            guard let self = self else { return }

            if settings.authorizationStatus == .denied || self.canPost(settings) {
                call.resolve(["display": self.permissionText(settings)])
                return
            }

            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
                call.resolve(["display": granted ? "granted" : "denied"])
            }
        }
    }

    func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        if notification.request.content.userInfo["better_bf_notification_id"] != nil {
            return [.banner, .list, .sound]
        }
        return []
    }

    func didReceive(response: UNNotificationResponse) {
        // Tapping the notification opens the app; no route-specific action yet.
    }

    private func replaceScheduledNotifications(_ notifications: [BetterBfPendingNotification], _ call: CAPPluginCall) {
        let center = UNUserNotificationCenter.current()
        let ids = notifications.map { String($0.id) }
        let idsToRemove = Array(Set(storedNotificationIds()).union(ids))

        center.removePendingNotificationRequests(withIdentifiers: idsToRemove)

        let group = DispatchGroup()
        let lock = NSLock()
        var scheduled = 0
        var firstError: Error?

        for notification in notifications {
            let content = UNMutableNotificationContent()
            content.title = notification.title
            content.body = notification.body
            content.sound = .default
            content.userInfo = ["better_bf_notification_id": notification.id]

            let delay = max(1, notification.at.timeIntervalSinceNow)
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false)
            let request = UNNotificationRequest(
                identifier: String(notification.id),
                content: content,
                trigger: trigger)

            group.enter()
            center.add(request) { error in
                lock.lock()
                if let error = error, firstError == nil {
                    firstError = error
                } else if error == nil {
                    scheduled += 1
                }
                lock.unlock()
                group.leave()
            }
        }

        group.notify(queue: .main) { [weak self] in
            if let firstError = firstError {
                call.reject(firstError.localizedDescription)
                return
            }

            self?.saveNotificationIds(ids)
            call.resolve(["scheduled": scheduled])
        }
    }

    private func normalize(_ notifications: [JSObject]) -> [BetterBfPendingNotification] {
        let now = Date()

        return notifications.compactMap { notification in
            guard
                let id = intValue(notification["id"]),
                id > 0,
                let atMs = doubleValue(notification["at"]),
                let title = stringValue(notification["title"])?.trimmingCharacters(in: .whitespacesAndNewlines),
                !title.isEmpty
            else {
                return nil
            }

            let at = Date(timeIntervalSince1970: atMs / 1000)
            guard at > now else { return nil }

            return BetterBfPendingNotification(
                id: id,
                title: title,
                body: stringValue(notification["body"]) ?? "",
                at: at)
        }
    }

    private func intValue(_ value: Any?) -> Int? {
        if let int = value as? Int { return int }
        if let number = value as? NSNumber { return number.intValue }
        if let string = value as? String { return Int(string) }
        return nil
    }

    private func doubleValue(_ value: Any?) -> Double? {
        if let double = value as? Double { return double }
        if let number = value as? NSNumber { return number.doubleValue }
        if let string = value as? String { return Double(string) }
        return nil
    }

    private func stringValue(_ value: Any?) -> String? {
        if let string = value as? String { return string }
        if let number = value as? NSNumber { return number.stringValue }
        return nil
    }

    private func canPost(_ settings: UNNotificationSettings) -> Bool {
        switch settings.authorizationStatus {
        case .authorized, .ephemeral, .provisional:
            return settings.alertSetting == .enabled || settings.notificationCenterSetting == .enabled
        default:
            return false
        }
    }

    private func permissionText(_ settings: UNNotificationSettings) -> String {
        switch settings.authorizationStatus {
        case .authorized, .ephemeral, .provisional:
            return "granted"
        case .denied:
            return "denied"
        case .notDetermined:
            return "prompt"
        @unknown default:
            return "prompt"
        }
    }

    private func storedNotificationIds() -> [String] {
        UserDefaults.standard.stringArray(forKey: notificationIdsKey) ?? []
    }

    private func saveNotificationIds(_ ids: [String]) {
        UserDefaults.standard.set(ids, forKey: notificationIdsKey)
    }

    private func cancelStoredNotifications() {
        let ids = storedNotificationIds()
        guard !ids.isEmpty else { return }

        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ids)
        saveNotificationIds([])
    }
}
