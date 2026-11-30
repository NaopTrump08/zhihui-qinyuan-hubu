import WidgetKit
import SwiftUI
#if canImport(ActivityKit)
import ActivityKit
#endif

// MARK: - 共享小组件模型
struct QinyuanWidgetPayload: Decodable {
    struct CourseRow: Decodable, Identifiable {
        var id: String { "\(startTime)-\(name)" }
        let startTime: String
        let endTime: String
        let name: String
        let location: String
        let sectionText: String
        let statusTag: String
        let isFinished: Bool?
        let isOngoing: Bool?
        let accentHex: String?
    }

    struct Spotlight: Decodable {
        let statusText: String
        let name: String
        let locationText: String
    }

    let datePillText: String?
    let statusPillText: String?
    let size: String?
    let gradColors: [String]?
    let isLightText: Bool?
    let accentHex: String?
    let spotlight: Spotlight?
    let items: [CourseRow]?
}

struct QinyuanWidgetEntry: TimelineEntry {
    let date: Date
    let payload: QinyuanWidgetPayload?
}

struct QinyuanProvider: TimelineProvider {
    private let suiteName = "group.edu.hubu.qinyuan"

    func placeholder(in context: Context) -> QinyuanWidgetEntry {
        QinyuanWidgetEntry(date: Date(), payload: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (QinyuanWidgetEntry) -> Void) {
        completion(QinyuanWidgetEntry(date: Date(), payload: loadPayload()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<QinyuanWidgetEntry>) -> Void) {
        let entry = QinyuanWidgetEntry(date: Date(), payload: loadPayload())
        let nextUpdate = Calendar.current.date(byAdding: .minute, value: 30, to: Date()) ?? Date()
        completion(Timeline(entries: [entry], policy: .after(nextUpdate)))
    }

    private func loadPayload() -> QinyuanWidgetPayload? {
        let defaults = UserDefaults(suiteName: suiteName) ?? UserDefaults.standard
        guard let raw = defaults.string(forKey: "hubu_widget_payload"),
              let data = raw.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(QinyuanWidgetPayload.self, from: data)
    }
}

struct QinyuanWidgetEntryView: View {
    var entry: QinyuanProvider.Entry
    @Environment(\.widgetFamily) var family

    var body: some View {
        let data = entry.payload
        let isLight = data?.isLightText ?? true
        let gradHex = data?.gradColors ?? ["#090F1E", "#13223D", "#0C2D27"]
        let accent = Color(hex: data?.accentHex ?? "#34D399")
        let mainText = isLight ? Color.white : Color(hex: "#0F172A")
        let subText = isLight ? Color.white.opacity(0.75) : Color(hex: "#475569")

        ZStack(alignment: .topLeading) {
            LinearGradient(
                colors: gradHex.map { Color(hex: $0) },
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )

            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Circle()
                        .fill(accent)
                        .frame(width: 7, height: 7)
                    Text(data?.datePillText ?? "智慧琴园 · 今日课表")
                        .font(.system(size: 11.5, weight: .bold))
                        .foregroundColor(mainText)
                        .lineLimit(1)
                    Spacer()
                    Text(data?.statusPillText ?? "待同步")
                        .font(.system(size: 10, weight: .bold))
                        .foregroundColor(mainText)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(isLight ? Color.white.opacity(0.18) : Color.black.opacity(0.08))
                        .clipShape(Capsule())
                }

                if family == .systemSmall || (data?.size == "compact" && data?.spotlight != nil) {
                    if let spot = data?.spotlight {
                        Spacer(minLength: 2)
                        Text(spot.statusText)
                            .font(.system(size: 11.5, weight: .bold))
                            .foregroundColor(accent)
                            .lineLimit(1)
                        Text(spot.name)
                            .font(.system(size: 16, weight: .bold))
                            .foregroundColor(mainText)
                            .lineLimit(2)
                        Text(spot.locationText)
                            .font(.system(size: 11))
                            .foregroundColor(subText)
                            .lineLimit(1)
                    } else {
                        Spacer()
                        Text("今日暂无排课")
                            .font(.system(size: 12))
                            .foregroundColor(subText)
                        Spacer()
                    }
                } else {
                    let rows = Array((data?.items ?? []).prefix(4))
                    if rows.isEmpty {
                        Spacer()
                        Text("今日与明日暂无排课 · 享受课余时光")
                            .font(.system(size: 12))
                            .foregroundColor(subText)
                            .frame(maxWidth: .infinity, alignment: .center)
                        Spacer()
                    } else {
                        VStack(spacing: 5) {
                            ForEach(rows) { row in
                                HStack(spacing: 7) {
                                    RoundedRectangle(cornerRadius: 2)
                                        .fill(Color(hex: row.accentHex ?? "#10B981"))
                                        .frame(width: 3.5, height: 22)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(row.startTime)
                                            .font(.system(size: 10.5, weight: .bold))
                                            .foregroundColor(mainText)
                                        Text(row.endTime)
                                            .font(.system(size: 9))
                                            .foregroundColor(subText)
                                    }
                                    .frame(width: 34, alignment: .leading)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(row.name)
                                            .font(.system(size: 11.5, weight: .bold))
                                            .foregroundColor(mainText)
                                            .lineLimit(1)
                                        Text("\(row.location) · \(row.sectionText)")
                                            .font(.system(size: 9.5))
                                            .foregroundColor(subText)
                                            .lineLimit(1)
                                    }
                                    Spacer()
                                    Text(row.statusTag)
                                        .font(.system(size: 9.5, weight: .bold))
                                        .foregroundColor((row.isOngoing ?? false) ? accent : mainText)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background((row.isOngoing ?? false) ? accent.opacity(0.22) : mainText.opacity(0.1))
                                        .clipShape(Capsule())
                                }
                                .padding(.horizontal, 8)
                                .padding(.vertical, 5)
                                .background(isLight ? Color.white.opacity(0.14) : Color.white.opacity(0.68))
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                                .opacity((row.isFinished ?? false) ? 0.56 : 1.0)
                            }
                        }
                    }
                }
            }
            .padding(12)
        }
    }
}

struct QinyuanScheduleWidget: Widget {
    let kind = "QinyuanScheduleWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: QinyuanProvider()) { entry in
            QinyuanWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("智慧琴园今日课表")
        .description("实时显示今日待上课程与上课地点，样式与 App 同步。")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

// MARK: - iPhone 14 Pro+ 原厂系统灵动岛 Live Activity (ActivityKit)
#if canImport(ActivityKit)
@available(iOS 16.2, *)
struct QinyuanIslandAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        var statusLabel: String
        var targetDate: Date
        var isOngoing: Bool
    }
    var courseName: String
    var location: String
    var teacher: String
}

@available(iOS 16.2, *)
struct QinyuanIslandLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: QinyuanIslandAttributes.self) { context in
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(context.state.statusLabel)
                        .font(.caption.bold())
                        .foregroundColor(.mint)
                    Text(context.attributes.courseName)
                        .font(.headline.bold())
                        .foregroundColor(.white)
                    Text("\(context.attributes.location) · \(context.attributes.teacher)")
                        .font(.caption)
                        .foregroundColor(.white.opacity(0.75))
                }
                Spacer()
                Text(context.state.targetDate, style: .timer)
                    .font(.title3.monospacedDigit().bold())
                    .foregroundColor(.mint)
            }
            .padding(14)
            .activityBackgroundTint(Color(hex: "#080D16"))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(context.state.statusLabel)
                        .font(.caption2.bold())
                        .foregroundColor(.mint)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.state.targetDate, style: .timer)
                        .font(.caption.monospacedDigit().bold())
                        .foregroundColor(.mint)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.attributes.courseName).font(.headline.bold())
                        Text("\(context.attributes.location) · \(context.attributes.teacher)")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } compactLeading: {
                Image(systemName: "graduationcap.fill")
                    .foregroundColor(.mint)
            } compactTrailing: {
                Text(context.state.targetDate, style: .timer)
                    .font(.caption2.monospacedDigit())
                    .foregroundColor(.mint)
            } minimal: {
                Image(systemName: "clock.fill")
                    .foregroundColor(.mint)
            }
        }
    }
}
#endif

@main
struct QinyuanWidgetBundle: WidgetBundle {
    var body: some Widget {
        QinyuanScheduleWidget()
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            QinyuanIslandLiveActivity()
        }
        #endif
    }
}

private extension Color {
    init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&int)
        let r = Double((int >> 16) & 0xFF) / 255.0
        let g = Double((int >> 8) & 0xFF) / 255.0
        let b = Double(int & 0xFF) / 255.0
        self.init(.sRGB, red: r, green: g, blue: b, opacity: 1.0)
    }
}
