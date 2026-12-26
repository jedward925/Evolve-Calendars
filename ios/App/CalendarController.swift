import SwiftUI
import UIKit
import WebKit

final class CalendarController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    private static weak var current: CalendarController?
    private static var day: String?
    private lazy var web: WKWebView = {
        let settings = WKWebViewConfiguration()
        settings.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "evolve")
        return WKWebView(frame: .zero, configuration: settings)
    }()
    private var shown = false
    private var bottom: NSLayoutConstraint!
    private var theme: NSKeyValueObservation?

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    static func open(day: String) {
        guard let current, current.shown else { return Self.day = day }
        current.web.callAsyncJavaScript("dispatchEvent(new CustomEvent('evolve-day', { detail: day }))", arguments: ["day": day], in: nil, in: .page)
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        Self.current = self
        view.backgroundColor = UIColor(named: "Bar")
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsLinkPreview = false
        web.isOpaque = false
        web.backgroundColor = .systemBackground
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        bottom = web.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            web.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            bottom,
        ])
        theme = web.observe(\.themeColor) { [weak self] web, _ in
            if let color = web.themeColor { self?.view.backgroundColor = color }
        }
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(keyboardMoved), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        center.addObserver(self, selector: #selector(keyboardHid), name: UIResponder.keyboardWillHideNotification, object: nil)
        if let server = Address.saved { load(server) }
    }

    @objc private func keyboardMoved(_ note: Notification) {
        guard let window = view.window, let end = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        let keys = view.convert(window.convert(end, from: window.screen.coordinateSpace), from: window)
        let docked = keys.maxY >= view.bounds.maxY - 1 && keys.width >= view.bounds.width - 1
        fit(above: docked ? max(0, view.bounds.maxY - keys.minY) : 0)
    }

    @objc private func keyboardHid() {
        fit(above: 0)
    }

    private func fit(above height: CGFloat) {
        bottom.constant = -height
        view.layoutIfNeeded()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if Address.saved == nil, presentedViewController == nil { askAddress() }
    }

    private func load(_ page: URL) {
        shown = false
        var parts = URLComponents(url: page, resolvingAgainstBaseURL: false)
        if let day = Self.day, parts?.query == nil { parts?.queryItems = [URLQueryItem(name: "day", value: day)] }
        Self.day = nil
        web.load(URLRequest(url: parts?.url ?? page))
    }

    private func askAddress() {
        let first = Address.saved == nil
        let form = AddressView(onConnect: { [weak self] server, page in
            if Address.saved != server { Alerts.clear() }
            Address.saved = server
            self?.dismiss(animated: true)
            self?.load(page)
        }, onCancel: first ? nil : { [weak self] in
            self?.dismiss(animated: true)
            if self?.shown == false, let server = Address.saved { self?.load(server) }
        })
        let host = UIHostingController(rootView: form)
        host.modalPresentationStyle = first ? .fullScreen : .formSheet
        host.isModalInPresentation = true
        present(host, animated: !first)
    }

    private func unreachable() {
        guard presentedViewController == nil else { return }
        let box = UIAlertController(title: "The calendar cannot be reached", message: "\(Address.saved?.host ?? "")\n\nCheck your internet connection.", preferredStyle: .alert)
        box.addAction(UIAlertAction(title: "Try again", style: .default) { [weak self] _ in
            if let server = Address.saved { self?.load(server) }
        })
        box.addAction(UIAlertAction(title: "Use another address", style: .default) { [weak self] _ in self?.askAddress() })
        present(box, animated: true)
    }

    private func printPage() {
        let info = UIPrintInfo(dictionary: nil)
        info.jobName = "Evolve Calendars"
        info.orientation = .landscape
        let printer = UIPrintInteractionController.shared
        printer.printInfo = info
        printer.printFormatter = web.viewPrintFormatter()
        if traitCollection.userInterfaceIdiom == .pad {
            printer.present(from: CGRect(x: view.bounds.maxX - 80, y: view.safeAreaInsets.top + 40, width: 1, height: 1), in: view, animated: true)
        } else {
            printer.present(animated: true)
        }
    }

    private func isOurs(_ url: URL?) -> Bool {
        guard let url, let server = Address.saved else { return false }
        return Address.origin(url) == server
    }

    private func openOutside(_ url: URL?) {
        guard let url, ["http", "https", "mailto", "tel"].contains(url.scheme?.lowercased()) else { return }
        UIApplication.shared.open(url)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard message.frameInfo.isMainFrame, isOurs(message.frameInfo.request.url) else { return (nil, "Not allowed.") }
        switch message.body as? String {
        case "sync": Alerts.updateSoon()
        case "print": printPage()
        case "address": askAddress()
        case "alertsOn": return (await Alerts.on(), nil)
        case "turnOn": return (await Alerts.turnOn(), nil)
        case "turnOff": Alerts.turnOff()
        default: return (nil, "Not known.")
        }
        return (NSNull(), nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let frame = action.targetFrame, frame.isMainFrame, !isOurs(action.request.url) else { return .allow }
        openOutside(action.request.url)
        return .cancel
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        guard response.isForMainFrame, let status = (response.response as? HTTPURLResponse)?.statusCode, status >= 500 else { return .allow }
        unreachable()
        return .cancel
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        shown = true
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let error = error as NSError
        if error.domain == NSURLErrorDomain, error.code != NSURLErrorCancelled { unreachable() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if let server = Address.saved { load(server) }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        openOutside(action.request.url)
        return nil
    }
}
