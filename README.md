<p align="center">
  <img src="public/icon-192.png" alt="智慧琴园图标" width="96" />
</p>

<h1 align="center">智慧琴园</h1>

<p align="center">
  湖北大学课程表、智慧琴园直连工作台、桌面小组件与灵动岛提醒应用（Web / PWA + Android Capacitor + Windows 桌面版）。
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

推送至 `main` 分支后，GitHub Actions 会发布 **v1.3.3**，其中只有 `zhihui-qinyuan-v1.3.3.apk` 和鸿蒙工程包。这次发布不编译、不上传 IPA，也不会改写已经封存的 v1.3.2。

## Windows 桌面版

桌面端用 Electron 加载现有网页构建结果，课表、作息和设置与网页相同。窗口标题是「智慧琴园」，图标沿用应用图标，关于页仍是 v1.3.3，并注明 Windows 桌面版。安装包只做 Windows x64，包含 NSIS 安装程序和便携版 exe。

课前、开始上课和下课使用 Windows 系统通知，不使用悬浮窗。安装版会创建开始菜单快捷方式，通知才能稳定挂到「智慧琴园」上。便携版没有开始菜单项，系统可能不显示通知，需要提醒时请安装。

### 在 Windows x64 上构建

```bash
npm ci
npm test
npm run desktop:dist
```

产物在 `release/windows/`：

- `zhihui-qinyuan-setup-1.3.3.exe`：安装程序，可选目录，并创建桌面和开始菜单快捷方式
- `zhihui-qinyuan-portable-1.3.3.exe`：免安装，双击即用

只想打开看看，不打安装包：

```bash
npm run desktop:dev
```

### 安装、启动和通知

1. 运行安装程序，按提示安装。当前安装包没有代码签名，Windows 智能屏幕可能提示风险，需要选择仍要运行。
2. 从开始菜单或桌面图标打开「智慧琴园」。关闭窗口后程序留在右下角托盘，提醒继续；右键托盘图标选「退出」才会结束。托盘菜单里的「开机自动启动」对安装版可靠，便携版如果挪了位置需要重新勾选。
3. 打开应用里的「联动系统通知实时提醒」。再到 Windows「设置 → 系统 → 通知」，打开通知总开关，并允许「智慧琴园」。专注助手或勿扰会挡住通知。设置页可以点「预览课前提醒」和「打开 Windows 通知设置」检查。
4. 退出程序后不再提醒。电脑重启后，需要再次打开应用，或事先勾选开机自动启动。

### CI

工作流 **Build Windows desktop** 可以在 Actions 里手动运行，也会在 pull request 上运行。产物是名为 `zhihui-qinyuan-windows-x64` 的 artifact，不创建 GitHub Release，也不改动已经发布的 v1.3.2 / v1.3.3。它和安卓、商店发布工作流分开，不会上传 IPA。安装包在 `windows-latest` 上构建；Linux 上的 `desktop:dist` 不能代替这条 Windows 作业。

---

该软件著作权归@余奕铭(2556551772)所有
