import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';

export default class EntryAbility extends UIAbility {
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(0x0000, 'ZhihuiQinyuan', 'EntryAbility onCreate');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        hilog.error(0x0000, 'ZhihuiQinyuan', 'loadContent failed: %{public}s', JSON.stringify(err));
        return;
      }

      try {
        const win = windowStage.getMainWindowSync();
        win.setWindowLayoutFullScreen(true);
        AppStorage.setOrCreate('mainWindow', win);

        const updateInsets = () => {
          const sysArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
          const cutoutArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT);
          const navArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
          const topPx = Math.max(sysArea.topRect.height, cutoutArea.topRect.height);
          const bottomPx = Math.max(sysArea.bottomRect.height, navArea.bottomRect.height);
          AppStorage.setOrCreate('safeTopVp', Math.round(px2vp(topPx)));
          AppStorage.setOrCreate('safeBottomVp', Math.round(px2vp(bottomPx)));
        };

        updateInsets();
        win.on('avoidAreaChange', () => {
          updateInsets();
        });
      } catch (e) {
        hilog.warn(0x0000, 'ZhihuiQinyuan', 'avoidArea setup warn: %{public}s', JSON.stringify(e));
      }
    });
  }
}
