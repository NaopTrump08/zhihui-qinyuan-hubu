<p align="center">
  <img src="public/icon-192.png" alt="智慧琴园图标" width="96" />
</p>

<h1 align="center">智慧琴园</h1>

<p align="center">
  湖北大学课程表、智慧琴园直连工作台、桌面小组件与灵动岛提醒应用（Web / PWA + Android Capacitor）。
</p>

## 主要功能
- **强智教务 & 智慧琴园直连**：支持统一身份认证、课表 HTML / WakeUp CSV 导入、系统日历 `.ics` 导出。
- **周课表 & 长按拖拽调课**：支持单双周/跨周识别、非本周显示开关、长按拖拽调课与一键撤销。
- **3D 液态玻璃交互 & 主题系统**：支持 5 套主题配色、预设壁纸画廊、自定义图片背景，以及阻尼水滴光学折射底栏与主题自适应新拟态开关。
- **灵动岛与桌面小组件**：自定义课前提醒提前分钟数、灵动岛实时倒计时胶囊与 `2×2` / `4×2` 桌面小组件。
- **多端响应式适配**：自适应超窄手机、常规手机、平板及桌面端屏幕尺寸。

## 本地开发与打包

```bash
npm install
npm test
npm run build
npx cap sync android
```

推送至 `main` 分支后，GitHub Actions 会自动编译 `zhihui-qinyuan-v1.0.0.apk` 并发布至仓库 **Releases**。

---

该软件著作权归@余奕铭(2556551772)所有
