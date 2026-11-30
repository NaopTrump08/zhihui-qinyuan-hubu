# 智慧琴园 — HarmonyOS NEXT（纯血鸿蒙 5.0+）原生工程说明

本目录包含可直接用华为 **DevEco Studio 5.0+**（Windows / macOS 均可）打开编译的鸿蒙 Stage 模型原生工程，完整保留前端液态玻璃界面，并通过 `ArkWeb JavaScriptProxy` 与 `FormKit` 对接：

- **全面屏避让**：`EntryAbility.ets` 启用 `setWindowLayoutFullScreen(true)` 并监听刘海/手势区，自动向前端注入 `--safe-top` / `--safe-bottom`。
- **内置门户抓课表**：点击「智慧琴园 -> 个人课表查询」直接弹出原生 `Web` 抽屉并运行同源自动 `fetch` 提取脚本。
- **鸿蒙万能卡片（桌面小组件）**：`WidgetCard.ets` 支持 `2x2`（焦点课）与 `2x4`（今日列表），与 App 内选择的 5 套小组件皮肤、亮暗文字实时同步。

## 编译运行步骤

1. 在项目根目录同步最新网页产物到鸿蒙资源目录：
   ```bash
   npm run build
   npm run sync:harmony
   ```
2. 使用 **DevEco Studio** 打开本目录下的 `harmonyos` 文件夹。
3. 连接鸿蒙真机（或启动 HarmonyOS 模拟器），点击 `File -> Project Structure -> Signing Configs`，勾选 **Automatically generate signature** 登录免费华为账号自动签名。
4. 点击顶部绿色 **Run** 按钮安装 `.hap`，或在桌面长按「智慧琴园」图标上滑即可添加「智慧琴园今日课表」万能卡片。
