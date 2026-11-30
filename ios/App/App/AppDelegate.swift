import UIKit
import Capacitor
import WebKit
import UserNotifications
#if canImport(WidgetKit)
import WidgetKit
#endif

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {}
    func applicationDidEnterBackground(_ application: UIApplication) {}
    func applicationWillEnterForeground(_ application: UIApplication) {}
    func applicationDidBecomeActive(_ application: UIApplication) {}
    func applicationWillTerminate(_ application: UIApplication) {}

    func application(
        _ app: UIApplication,
        open url: URL,
        options: [UIApplication.OpenURLOptionsKey: Any] = [:]
    ) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(
        _ application: UIApplication,
        continue userActivity: NSUserActivity,
        restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
    ) -> Bool {
        return ApplicationDelegateProxy.shared.application(
            application,
            continue: userActivity,
            restorationHandler: restorationHandler
        )
    }
}

class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(QinyuanPortalPlugin())
        bridge?.registerPluginInstance(IslandReminderPlugin())
        bridge?.registerPluginInstance(ScheduleWidgetPlugin())
    }
}

// MARK: - 内置教务与智慧琴园浏览器插件
@objc(QinyuanPortalPlugin)
public class QinyuanPortalPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "QinyuanPortalPlugin"
    public let jsName = "QinyuanPortal"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "openPortal", returnType: CAPPluginReturnPromise)
    ]

    @objc func openPortal(_ call: CAPPluginCall) {
        let urlStr = call.getString("url") ?? "http://jwxt.hubu.edu.cn/jsxsd/xskb/xskb_list.do"
        let title = call.getString("title") ?? "智慧琴园 · 湖北大学"
        let isCourseEntry = call.getBool("isCourseEntry") ?? true
        let targetKeyword = call.getString("targetKeyword") ?? ""

        DispatchQueue.main.async {
            guard let hostVC = self.bridge?.viewController else {
                call.reject("NO_VIEW_CONTROLLER")
                return
            }
            let portalVC = QinyuanPortalViewController(
                initialUrl: urlStr,
                titleText: title,
                isCourseEntry: isCourseEntry,
                targetKeyword: targetKeyword,
                call: call
            )
            portalVC.modalPresentationStyle = .fullScreen
            hostVC.present(portalVC, animated: true)
        }
    }
}

private class QinyuanPortalViewController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private let initialUrl: String
    private let titleText: String
    private var isCourseEntry: Bool
    private let targetKeyword: String
    private let pluginCall: CAPPluginCall
    private var settled = false

    private var webView: WKWebView!
    private let headerBg = UIView()
    private let titleLabel = UILabel()
    private let extractButton = UIButton(type: .system)
    private let closeButton = UIButton(type: .system)
    private let progressView = UIProgressView(progressViewStyle: .default)
    private var progressObservation: NSKeyValueObservation?

    private static let extractJS = """
    (async function() {
      try {
        var cleanDocHtml = function(doc) {
          if (!doc || !doc.documentElement) return '';
          var clone = doc.documentElement.cloneNode(true);
          var rm = clone.querySelectorAll('script,style,svg,noscript,link');
          for (var i = 0; i < rm.length; i++) { rm[i].remove(); }
          return clone.outerHTML || '';
        };
        var hasTimetable = function(doc) {
          if (!doc) return false;
          if (doc.querySelector('#kbtable, #kbgrid_table_0, table[id*="kb"], .kbcontent')) return true;
          var tables = doc.querySelectorAll('table');
          for (var i = 0; i < tables.length; i++) {
            var t = tables[i].innerText || '';
            if (t.indexOf('星期一') >= 0 && (t.indexOf('第一节') >= 0 || t.indexOf('第1节') >= 0 || t.indexOf('01') >= 0)) return true;
          }
          return false;
        };
        var parts = [];
        var found = false;
        var collect = function(win) {
          try {
            if (win.document) {
              if (hasTimetable(win.document)) found = true;
              var h = cleanDocHtml(win.document);
              if (h) parts.push(h);
            }
            for (var i = 0; i < win.frames.length; i++) { collect(win.frames[i]); }
          } catch (e) {}
        };
        collect(window);
        if (!found && location.hostname && location.hostname.indexOf('jwxt') >= 0) {
          var candidates = ['/jsxsd/xskb/xskb_list.do', '/jsxsd/xskb/xskb_list.do?xnxq01id='];
          for (var c = 0; c < candidates.length && !found; c++) {
            try {
              var resp = await fetch(candidates[c], { credentials: 'include' });
              if (resp && resp.ok) {
                var txt = await resp.text();
                if (txt && (txt.indexOf('kbtable') >= 0 || txt.indexOf('星期一') >= 0)) {
                  var doc = new DOMParser().parseFromString(txt, 'text/html');
                  if (hasTimetable(doc)) {
                    found = true;
                    parts.unshift(cleanDocHtml(doc) || txt);
                  }
                }
              }
            } catch (fe) {}
          }
        }
        var payload = JSON.stringify({ url: location.href, title: document.title, htmlParts: parts });
        if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.HubuPortalBridge) {
          window.webkit.messageHandlers.HubuPortalBridge.postMessage({
            payloadJson: payload,
            foundTable: found,
            currentHref: location.href || ''
          });
        }
      } catch (err) {
        if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.HubuPortalBridge) {
          window.webkit.messageHandlers.HubuPortalBridge.postMessage({
            payloadJson: '',
            foundTable: false,
            currentHref: String(err)
          });
        }
      }
    })();
    """

    init(
        initialUrl: String,
        titleText: String,
        isCourseEntry: Bool,
        targetKeyword: String,
        call: CAPPluginCall
    ) {
        self.initialUrl = initialUrl
        self.titleText = titleText
        self.isCourseEntry = isCourseEntry
        self.targetKeyword = targetKeyword
        self.pluginCall = call
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        return .lightContent
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController.add(self, name: "HubuPortalBridge")
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.translatesAutoresizingMaskIntoConstraints = false

        headerBg.backgroundColor = UIColor(red: 11 / 255.0, green: 112 / 255.0, blue: 80 / 255.0, alpha: 1.0)
        headerBg.translatesAutoresizingMaskIntoConstraints = false

        closeButton.setTitle("关闭", for: .normal)
        closeButton.setTitleColor(.white, for: .normal)
        closeButton.titleLabel?.font = .systemFont(ofSize: 13.5, weight: .semibold)
        closeButton.backgroundColor = UIColor.white.withAlphaComponent(0.18)
        closeButton.layer.cornerRadius = 15
        closeButton.contentEdgeInsets = UIEdgeInsets(top: 6, left: 12, bottom: 6, right: 12)
        closeButton.addTarget(self, action: #selector(handleCloseTap), for: .touchUpInside)
        closeButton.translatesAutoresizingMaskIntoConstraints = false

        titleLabel.text = titleText
        titleLabel.textColor = .white
        titleLabel.font = .systemFont(ofSize: 15, weight: .bold)
        titleLabel.lineBreakMode = .byTruncatingTail
        titleLabel.translatesAutoresizingMaskIntoConstraints = false

        extractButton.setTitle("一键提取课表", for: .normal)
        extractButton.setTitleColor(UIColor(red: 11 / 255.0, green: 112 / 255.0, blue: 80 / 255.0, alpha: 1.0), for: .normal)
        extractButton.titleLabel?.font = .systemFont(ofSize: 13, weight: .bold)
        extractButton.backgroundColor = .white
        extractButton.layer.cornerRadius = 15
        extractButton.contentEdgeInsets = UIEdgeInsets(top: 6, left: 12, bottom: 6, right: 12)
        extractButton.isHidden = !isCourseEntry
        extractButton.addTarget(self, action: #selector(handleExtractTap), for: .touchUpInside)
        extractButton.translatesAutoresizingMaskIntoConstraints = false

        progressView.progressTintColor = UIColor(red: 16 / 255.0, green: 185 / 255.0, blue: 129 / 255.0, alpha: 1.0)
        progressView.trackTintColor = UIColor.black.withAlphaComponent(0.08)
        progressView.translatesAutoresizingMaskIntoConstraints = false

        view.addSubview(headerBg)
        headerBg.addSubview(closeButton)
        headerBg.addSubview(titleLabel)
        headerBg.addSubview(extractButton)
        view.addSubview(progressView)
        view.addSubview(webView)

        NSLayoutConstraint.activate([
            headerBg.topAnchor.constraint(equalTo: view.topAnchor),
            headerBg.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            headerBg.trailingAnchor.constraint(equalTo: view.trailingAnchor),

            closeButton.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 6),
            closeButton.leadingAnchor.constraint(equalTo: headerBg.leadingAnchor, constant: 12),
            closeButton.bottomAnchor.constraint(equalTo: headerBg.bottomAnchor, constant: -10),

            extractButton.centerYAnchor.constraint(equalTo: closeButton.centerYAnchor),
            extractButton.trailingAnchor.constraint(equalTo: headerBg.trailingAnchor, constant: -12),

            titleLabel.centerYAnchor.constraint(equalTo: closeButton.centerYAnchor),
            titleLabel.leadingAnchor.constraint(equalTo: closeButton.trailingAnchor, constant: 10),
            titleLabel.trailingAnchor.constraint(lessThanOrEqualTo: extractButton.leadingAnchor, constant: -8),

            progressView.topAnchor.constraint(equalTo: headerBg.bottomAnchor),
            progressView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            progressView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            progressView.heightAnchor.constraint(equalToConstant: 2.5),

            webView.topAnchor.constraint(equalTo: progressView.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])

        progressObservation = webView.observe(\.estimatedProgress, options: [.new]) { [weak self] view, _ in
            DispatchQueue.main.async {
                guard let self = self else { return }
                let p = Float(view.estimatedProgress)
                self.progressView.setProgress(p, animated: true)
                self.progressView.isHidden = p >= 1.0
            }
        }

        if let url = URL(string: initialUrl) {
            webView.load(URLRequest(url: url))
        }
    }

    @objc private func handleCloseTap() {
        if webView.canGoBack {
            webView.goBack()
            return
        }
        dismissPortal(result: ["closedByUser": true])
    }

    @objc private func handleExtractTap() {
        extractButton.isEnabled = false
        extractButton.setTitle("正在提取…", for: .normal)
        webView.evaluateJavaScript(Self.extractJS, completionHandler: nil)
    }

    private func dismissPortal(result: [String: Any]) {
        guard !settled else { return }
        settled = true
        progressObservation?.invalidate()
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "HubuPortalBridge")
        dismiss(animated: true) {
            self.pluginCall.resolve(result)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if let t = webView.title?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty {
            titleLabel.text = t
        }
        if let current = webView.url?.absoluteString,
           current.contains("jwxt.hubu.edu.cn") || current.contains("xskb") {
            extractButton.isHidden = false
        }
        if !targetKeyword.isEmpty {
            let kw = targetKeyword.replacingOccurrences(of: "'", with: "")
            let js = "(function(){var kw='\(kw)';var els=document.querySelectorAll('a,button,div,span');for(var i=0;i<els.length;i++){var t=(els[i].innerText||'').trim();if(t&&t.length<24&&t.indexOf(kw)>=0){els[i].style.outline='2px solid #10B981';els[i].scrollIntoView({block:'center'});break;}}})();"
            webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "HubuPortalBridge",
              let body = message.body as? [String: Any] else { return }

        let payloadJson = body["payloadJson"] as? String ?? ""
        let foundTable = body["foundTable"] as? Bool ?? false
        let currentHref = body["currentHref"] as? String ?? ""

        DispatchQueue.main.async {
            self.extractButton.isEnabled = true
            self.extractButton.setTitle("一键提取课表", for: .normal)

            if foundTable && !payloadJson.isEmpty {
                self.dismissPortal(result: ["extractedPayload": payloadJson])
                return
            }

            if currentHref.contains("jwxt.hubu.edu.cn") && !currentHref.contains("xskb_list.do") {
                if let url = URL(string: "http://jwxt.hubu.edu.cn/jsxsd/xskb/xskb_list.do") {
                    self.webView.load(URLRequest(url: url))
                }
                return
            }

            let alert = UIAlertController(
                title: "未检测到课表表格",
                message: "请先完成统一身份认证登录，并打开「个人课表查询」页面后再点提取。",
                preferredStyle: .alert
            )
            alert.addAction(UIAlertAction(title: "好的", style: .default))
            self.present(alert, animated: true)
        }
    }
}

// MARK: - iOS 系统级课前提醒与状态栏外观同步
@objc(IslandReminderPlugin)
public class IslandReminderPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "IslandReminderPlugin"
    public let jsName = "IslandReminder"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkPermissionsStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openOverlaySettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setStatusBarAppearance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showLiveNotification", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scheduleDayReminders", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearLiveNotification", returnType: CAPPluginReturnPromise)
    ]

    @objc func requestPermission(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            call.resolve([
                "granted": granted,
                "notificationsGranted": granted,
                "overlayGranted": false
            ])
        }
    }

    @objc func checkPermissionsStatus(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let ok = settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
            call.resolve([
                "notificationsGranted": ok,
                "overlayGranted": false,
                "canScheduleExact": true
            ])
        }
    }

    @objc func openOverlaySettings(_ call: CAPPluginCall) {
        call.resolve(["opened": false])
    }

    @objc func setStatusBarAppearance(_ call: CAPPluginCall) {
        let isDarkSurface = call.getBool("isDarkSurface") ?? false
        DispatchQueue.main.async {
            if let vc = self.bridge?.viewController as? CAPBridgeViewController {
                vc.statusBarStyle = isDarkSurface ? .lightContent : .darkContent
                vc.setNeedsStatusBarAppearanceUpdate()
            }
            call.resolve()
        }
    }

    @objc func showLiveNotification(_ call: CAPPluginCall) {
        let courseName = call.getString("courseName") ?? "课程提醒"
        let location = call.getString("location") ?? ""
        let startTime = call.getString("startTime") ?? ""
        let endTime = call.getString("endTime") ?? ""
        let isOngoing = call.getBool("isOngoing") ?? false

        let targetMs = call.getDouble("targetTimestamp") ?? 0
        let remainMin = targetMs > 0
            ? Int(ceil((targetMs / 1000.0 - Date().timeIntervalSince1970) / 60.0))
            : 0
        let remainText = Self.reminderRemainText(remainMin, ongoing: isOngoing)
        let content = UNMutableNotificationContent()
        content.title = isOngoing ? "正在上课：\(courseName)" : "\(remainText)：\(courseName)"
        content.body = "\(location) · \(startTime)-\(endTime) · \(remainText)"
        content.sound = .default
        if #available(iOS 15.0, *) {
            content.interruptionLevel = .timeSensitive
        }

        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)
        let req = UNNotificationRequest(identifier: "hubu-island-live", content: content, trigger: trigger)
        UNUserNotificationCenter.current().add(req) { _ in
            call.resolve(["shown": true])
        }
    }

    @objc func scheduleDayReminders(_ call: CAPPluginCall) {
        let center = UNUserNotificationCenter.current()
        let oldIds = (0..<24).map { "hubu-class-\($0)" }
        center.removePendingNotificationRequests(withIdentifiers: oldIds)

        let items = call.getArray("items", [String: Any].self) ?? []
        let nowMs = Date().timeIntervalSince1970 * 1000.0
        var count = 0

        for item in items {
            if count >= 24 { break }
            let triggerMs = (item["triggerAtMillis"] as? NSNumber)?.doubleValue ?? 0
            let deltaSec = (triggerMs - nowMs) / 1000.0
            if deltaSec <= 5 { continue }

            let name = item["courseName"] as? String ?? "即将上课"
            let loc = item["location"] as? String ?? ""
            let st = item["startTime"] as? String ?? ""
            let et = item["endTime"] as? String ?? ""

            let content = UNMutableNotificationContent()
            content.title = "即将上课：\(name)"
            content.body = "\(loc) · \(st)-\(et)"
            content.sound = .default
            if #available(iOS 15.0, *) {
                content.interruptionLevel = .timeSensitive
            }

            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: deltaSec, repeats: false)
            let req = UNNotificationRequest(identifier: "hubu-class-\(count)", content: content, trigger: trigger)
            center.add(req, withCompletionHandler: nil)
            count += 1
        }
        call.resolve(["scheduled": count])
    }

    @objc func clearLiveNotification(_ call: CAPPluginCall) {
        let center = UNUserNotificationCenter.current()
        center.removeDeliveredNotifications(withIdentifiers: ["hubu-island-live"])
        center.removePendingNotificationRequests(withIdentifiers: ["hubu-island-live"])
        call.resolve()
    }

    private static func reminderRemainText(_ minutes: Int, ongoing: Bool) -> String {
        if minutes <= 0 { return ongoing ? "进行中" : "即将开始" }
        if minutes < 60 { return ongoing ? "距下课 \(minutes) 分钟" : "\(minutes) 分钟后" }
        let days = minutes / 1440
        let hours = (minutes % 1440) / 60
        let mins = minutes % 60
        var parts: [String] = []
        if days > 0 { parts.append("\(days) 天") }
        if hours > 0 { parts.append("\(hours) 小时") }
        if mins > 0 { parts.append("\(mins) 分钟") }
        let text = parts.joined(separator: " ")
        return ongoing ? "距下课 \(text)" : "\(text)后"
    }
}

// MARK: - iOS 桌面 WidgetKit 数据同步插件
@objc(ScheduleWidgetPlugin)
public class ScheduleWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ScheduleWidgetPlugin"
    public let jsName = "ScheduleWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "syncWidgetData", returnType: CAPPluginReturnPromise)
    ]

    @objc func syncWidgetData(_ call: CAPPluginCall) {
        var cleanDict: [String: Any] = [:]
        if let opts = call.options {
            for (k, v) in opts {
                guard let key = k as? String, key != "customBgBase64" else { continue }
                cleanDict[key] = v
            }
        }

        if JSONSerialization.isValidJSONObject(cleanDict),
           let data = try? JSONSerialization.data(withJSONObject: cleanDict, options: []),
           let jsonStr = String(data: data, encoding: .utf8) {
            UserDefaults.standard.set(jsonStr, forKey: "hubu_widget_payload")
            if let groupDefaults = UserDefaults(suiteName: "group.edu.hubu.qinyuan") {
                groupDefaults.set(jsonStr, forKey: "hubu_widget_payload")
            }
        }

        #if canImport(WidgetKit)
        if #available(iOS 14.0, *) {
            WidgetCenter.shared.reloadAllTimelines()
        }
        #endif

        call.resolve(["updated": true])
    }
}
