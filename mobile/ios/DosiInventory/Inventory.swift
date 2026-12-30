import SwiftUI
import WebKit
import UniformTypeIdentifiers

@main
struct DosiInventory: App {
    var body: some Scene {
        WindowGroup { InventoryScreen() }
    }
}

struct InventoryScreen: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> InventoryController { InventoryController() }
    func updateUIViewController(_ controller: InventoryController, context: Context) {}
}

// WKUserContentController retains registered message handlers.
final class ExportHandler: NSObject, WKScriptMessageHandler {
    weak var owner: InventoryController?
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.protocol == "https",
              message.frameInfo.securityOrigin.host == InventoryController.home.host,
              let payload = message.body as? String else { return }
        if message.name == "DosiReload" {
            owner?.loadInventory()
        } else if message.name == "DosiFeedback" {
            if payload == "step" { UISelectionFeedbackGenerator().selectionChanged() }
            if payload == "saved" { UINotificationFeedbackGenerator().notificationOccurred(.success) }
        } else if message.name == "DosiExport" {
            owner?.saveCSV(payload)
        }
    }
}

final class InventoryController: UIViewController, WKNavigationDelegate, WKUIDelegate, UIDocumentPickerDelegate {
    static let home = URL(string: "https://inventory.dosispices.site/dashboard/")!
    private var web: WKWebView!
    private let message = UILabel()
    private let retry = UIButton(type: .system)
    private let spinner = UIActivityIndicatorView(style: .large)
    private var exportFolder: URL?
    private var failed = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let config = WKWebViewConfiguration()
        let handler = ExportHandler()
        handler.owner = self
        config.userContentController.add(handler, name: "DosiExport")
        config.userContentController.add(handler, name: "DosiFeedback")
        config.userContentController.add(handler, name: "DosiReload")
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.translatesAutoresizingMaskIntoConstraints = false

        message.numberOfLines = 0
        message.textAlignment = .center
        message.font = .preferredFont(forTextStyle: .headline)
        retry.configuration = .filled()
        retry.tintColor = UIColor(red: 0.68, green: 0.15, blue: 0.12, alpha: 1)
        retry.setTitle("Try again", for: .normal)
        retry.addTarget(self, action: #selector(loadInventory), for: .touchUpInside)
        let status = UIStackView(arrangedSubviews: [spinner, message, retry])
        status.axis = .vertical
        status.alignment = .center
        status.spacing = 20
        status.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(status)
        view.addSubview(web)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            status.centerYAnchor.constraint(equalTo: safe.centerYAnchor),
            status.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 28),
            status.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -28),
            web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            web.topAnchor.constraint(equalTo: safe.topAnchor),
            web.bottomAnchor.constraint(equalTo: safe.bottomAnchor)
        ])
        loadInventory()
    }

    @objc fileprivate func loadInventory() {
        failed = false
        web.isHidden = true
        retry.isHidden = true
        spinner.startAnimating()
        message.text = "Opening Dosi Inventory…"
        guard let url = Bundle.main.url(forResource: "dashboard", withExtension: "html"),
              let html = try? String(contentsOf: url, encoding: .utf8) else {
            showError()
            return
        }
        web.loadHTMLString(html, baseURL: Self.home)
    }

    private func showError() {
        failed = true
        web.isHidden = true
        spinner.stopAnimating()
        message.text = "Couldn’t open inventory. Check your internet connection and try again."
        retry.isHidden = false
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let allowed = web.isHidden && action.targetFrame?.isMainFrame == true &&
            action.navigationType == .other && action.request.url == Self.home
        decisionHandler(allowed ? .allow : .cancel)
        if !allowed && web.isHidden { showError() }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard response.isForMainFrame, response.response.url == Self.home else {
            decisionHandler(.cancel)
            showError()
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard !failed, webView.url == Self.home else { return }
        spinner.stopAnimating()
        message.text = nil
        web.isHidden = false
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showError() }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showError() }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { showError() }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage text: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame, webView.url == Self.home, presentedViewController == nil else {
            completionHandler(false)
            return
        }
        let alert = UIAlertController(title: "Dosi Inventory", message: text, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "Continue", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func saveCSV(_ payload: String) {
        guard web.url == Self.home, presentedViewController == nil else { return }
        let parts = payload.split(separator: "\n", maxSplits: 1)
        guard parts.count == 2, payload.utf8.count <= 8 * 1024 * 1024,
              String(parts[0]).range(of: #"^[a-z0-9-]{1,96}\.csv$"#, options: .regularExpression) != nil else {
            exportError()
            return
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let file = folder.appendingPathComponent(String(parts[0]))
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
            exportFolder = folder
            try Data(parts[1].utf8).write(to: file, options: [.atomic, .completeFileProtection])
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            present(picker, animated: true)
        } catch {
            cleanup()
            exportError()
        }
    }

    private func exportError() {
        let alert = UIAlertController(title: "Unable to save CSV", message: "Try a smaller report.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }
    private func cleanup() {
        if let folder = exportFolder { try? FileManager.default.removeItem(at: folder) }
        exportFolder = nil
    }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { cleanup() }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { cleanup() }
}
