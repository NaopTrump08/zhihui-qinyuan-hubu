# 智慧琴园 — iOS 安装与扩展指南

v1.3.3 的 GitHub Release 不编译、不上传 IPA。上一版安装包仍在 v1.3.2 Release 里，文件名是 **`zhihui-qinyuan-ios-v1.3.2.ipa`**。

## 已内置的 iOS 原生能力
- **全屏沉浸与安全区避让**：禁用自动冗余内边距（`contentInset: 'never'`），状态栏亮度跟随主题/壁纸自动切换。
- **内置智慧琴园抓课表**：`AppDelegate.swift` 内建 `QinyuanPortalPlugin`（`WKWebView` + `WKScriptMessageHandler`），完整复用自动跳过 script/style 与同源 `fetch` 抓取逻辑，支持 HTTP 教务页面访问。
- **课前系统时敏通知**：`IslandReminderPlugin` 对接 `UNUserNotificationCenter`（`.timeSensitive`），在课前指定分钟数触发强提醒。
- **原厂灵动岛 + WidgetKit 源码**：`ios/WidgetExtension/QinyuanWidgetBundle.swift` 已包含 iPhone 桌面小组件与 `ActivityKit` 原厂灵动岛界面源码。

## 如何安装 `.ipa` 到 iPhone

1. **个人免费自签安装（适合自己或小范围使用）**
   - 在电脑安装 **爱思助手 / Sideloadly / AltStore**（或 iPhone 上使用 **SideStore**），登录个人 Apple ID 将 `zhihui-qinyuan-ios-v1.3.2.ipa` 签名后直接安装到 iPhone（免费个人证书需每 7 天续签一次）。
2. **正式全校分发 + 启用桌面小组件/原厂灵动岛（推荐 Apple Developer 账号）**
   - 在 Mac 上用 Xcode 打开 `ios/App/App.xcworkspace`；
   - 点击 `File -> New -> Target -> Widget Extension`，勾选 `Include Live Activity`，替换为 `ios/WidgetExtension/QinyuanWidgetBundle.swift`；
   - 主 App 与 Widget Extension 均开启 `Signing & Capabilities -> App Groups`，共同勾选 `group.edu.hubu.qinyuan`；
   - Archive 并上传至 **TestFlight**，生成公开测试链接发给同学一键安装。
