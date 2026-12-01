import { webview } from '@kit.ArkWeb';
import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { formBindingData, formProvider } from '@kit.FormKit';
import { notificationManager } from '@kit.NotificationKit';
import { promptAction, window } from '@kit.ArkUI';
import {
  WIDGET_PREF_KEY_FORM_IDS,
  WIDGET_PREF_KEY_PAYLOAD,
  WIDGET_PREF_NAME,
} from '../entryformability/EntryFormAbility';

interface PortalOptions {
  url: string;
  title?: string;
  isCourseEntry?: boolean;
  targetKeyword?: string;
}

interface IslandPayload {
  id?: number;
  courseName?: string;
  location?: string;
  teacher?: string;
  startTime?: string;
  endTime?: string;
  isOngoing?: boolean;
  badge?: string;
  countdownText?: string;
}

interface ReminderScheduleItem extends IslandPayload {
  triggerAtMillis?: number;
}

const PORTAL_EXTRACT_JS = `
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
        if (t.indexOf('星期一') >= 0 && (t.indexOf('第一节') >= 0 || t.indexOf('第1节') >= 0)) return true;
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
      try {
        var resp = await fetch('/jsxsd/xskb/xskb_list.do', { credentials: 'include' });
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
    var payload = JSON.stringify({ url: location.href, title: document.title, htmlParts: parts });
    if (window.HubuPortalBridge && window.HubuPortalBridge.onExtractResult) {
      window.HubuPortalBridge.onExtractResult(payload, found, location.href || '');
    }
  } catch (err) {
    if (window.HubuPortalBridge && window.HubuPortalBridge.onExtractResult) {
      window.HubuPortalBridge.onExtractResult('', false, String(err));
    }
  }
})();
`;

@Entry
@Component
struct Index {
  private mainController: webview.WebviewController = new webview.WebviewController();
  private portalController: webview.WebviewController = new webview.WebviewController();

  @StorageProp('safeTopVp') safeTopVp: number = 0;
  @StorageProp('safeBottomVp') safeBottomVp: number = 0;

  @State portalVisible: boolean = false;
  @State portalMounted: boolean = false;
  @State portalUrl: string = 'https://jwxt.hubu.edu.cn/jsxsd/xskb/xskb_list.do';
  @State portalTitle: string = '智慧琴园 · 湖北大学';
  @State portalCourseEntry: boolean = true;
  @State portalKeyword: string = '';

  private harmonyBridge = {
    getSafeInsets: (): string => {
      return JSON.stringify({ top: this.safeTopVp, bottom: this.safeBottomVp });
    },
    setStatusBarAppearance: (isDarkSurface: boolean): void => {
      try {
        const win = AppStorage.get<window.Window>('mainWindow');
        win?.setWindowSystemBarProperties({
          statusBarContentColor: isDarkSurface ? '#FFFFFF' : '#0F172A',
          navigationBarContentColor: isDarkSurface ? '#FFFFFF' : '#0F172A',
        });
      } catch {
        // ignore
      }
    },
    openPortal: (optionsJson: string): void => {
      try {
        const opts = JSON.parse(optionsJson) as PortalOptions;
        const nextUrl = (opts.url || 'https://jwxt.hubu.edu.cn/jsxsd/xskb/xskb_list.do')
          .replace(/^http:\/\/jwxt\.hubu\.edu\.cn/, 'https://jwxt.hubu.edu.cn');
        this.portalUrl = nextUrl;
        this.portalTitle = opts.title || '智慧琴园 · 湖北大学';
        this.portalCourseEntry = opts.isCourseEntry !== false;
        this.portalKeyword = opts.targetKeyword || '';
        const wasMounted = this.portalMounted;
        this.portalMounted = true;
        this.portalVisible = true;
        if (wasMounted) {
          this.portalController.loadUrl(nextUrl);
        }
      } catch {
        this.portalMounted = true;
        this.portalVisible = true;
      }
    },
    requestNotificationPermission: (): boolean => {
      try {
        const ctx = getContext(this) as common.UIAbilityContext;
        notificationManager.requestEnableNotification(ctx).catch(() => {});
      } catch {
        // ignore
      }
      return true;
    },
    triggerIslandReminder: (payloadJson: string): void => {
      try {
        const p = JSON.parse(payloadJson) as IslandPayload;
        const req: notificationManager.NotificationRequest = {
          id: p.id || 202611,
          content: {
            notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
            normal: {
              title: `${p.badge ? `[${p.badge}] ` : (p.isOngoing ? '[正在上课] ' : '[下节课] ')}${p.courseName || '课程提醒'}`,
              text: `${p.location || ''} · ${p.startTime || ''}-${p.endTime || ''}${p.countdownText ? ` · ${p.countdownText}` : ''}`,
              additionalText: p.teacher || '智慧琴园',
            },
          },
        };
        notificationManager.publish(req).catch(() => {});
      } catch {
        // ignore
      }
    },
    scheduleDayReminders: (itemsJson: string): number => {
      try {
        const items = JSON.parse(itemsJson) as ReminderScheduleItem[];
        return items.length;
      } catch {
        return 0;
      }
    },
    clearIslandReminder: (): void => {
      notificationManager.cancel(202611).catch(() => {});
    },
    syncWidgetData: (payloadJson: string): void => {
      try {
        const ctx = getContext(this);
        const pref = preferences.getPreferencesSync(ctx, { name: WIDGET_PREF_NAME });
        pref.putSync(WIDGET_PREF_KEY_PAYLOAD, payloadJson);
        pref.flush();

        const rawIds = pref.getSync(WIDGET_PREF_KEY_FORM_IDS, '[]') as string;
        const formIds = JSON.parse(rawIds) as string[];
        const formData = formBindingData.createFormBindingData({
          widgetJson: payloadJson,
        });
        for (const id of formIds) {
          formProvider.updateForm(id, formData).catch(() => {});
        }
      } catch {
        // ignore
      }
    },
  };

  private portalBridge = {
    onExtractResult: (payloadJson: string, foundTable: boolean, currentHref: string): void => {
      if (foundTable && payloadJson) {
        this.portalVisible = false;
        const escaped = JSON.stringify(JSON.stringify({ extractedPayload: payloadJson }));
        this.mainController.runJavaScript(
          `window.__onHarmonyPortalResult && window.__onHarmonyPortalResult(${escaped});`,
        );
        return;
      }
      if (currentHref.includes('jwxt.hubu.edu.cn') && !currentHref.includes('xskb_list.do')) {
        promptAction.showToast({ message: '正在前往个人课表查询页…' });
        this.portalController.loadUrl('https://jwxt.hubu.edu.cn/jsxsd/xskb/xskb_list.do');
      } else {
        promptAction.showToast({ message: '请先登录并打开「个人课表查询」页面后再提取' });
      }
    },
  };

  build() {
    Stack() {
      Web({ src: $rawfile('www/index.html'), controller: this.mainController })
        .domStorageAccess(true)
        .javaScriptAccess(true)
        .fileAccess(true)
        .mixedMode(MixedMode.All)
        .javaScriptProxy({
          object: this.harmonyBridge,
          name: 'HarmonyQinyuanBridge',
          methodList: [
            'getSafeInsets',
            'setStatusBarAppearance',
            'openPortal',
            'requestNotificationPermission',
            'triggerIslandReminder',
            'scheduleDayReminders',
            'clearIslandReminder',
            'syncWidgetData',
          ],
          controller: this.mainController,
        })
        .onPageEnd(() => {
          const js = `document.documentElement.style.setProperty('--safe-top','${this.safeTopVp}px');` +
            `document.documentElement.style.setProperty('--safe-bottom','${this.safeBottomVp}px');`;
          this.mainController.runJavaScript(js);
        })
        .width('100%')
        .height('100%')

      if (this.portalMounted) {
        Column() {
          Row() {
            Button('关闭')
              .backgroundColor('#28FFFFFF')
              .fontColor('#FFFFFF')
              .fontSize(13)
              .height(34)
              .onClick(() => {
                try {
                  webview.WebCookieManager.saveCookieAsync().catch(() => {});
                } catch {}
                this.portalVisible = false;
                this.mainController.runJavaScript(
                  'window.__onHarmonyPortalResult && window.__onHarmonyPortalResult("{\\"closedByUser\\":true}");',
                );
              })

            Text(this.portalTitle)
              .fontColor('#FFFFFF')
              .fontSize(15)
              .fontWeight(FontWeight.Bold)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
              .margin({ left: 10, right: 10 })

            if (this.portalCourseEntry) {
              Button('一键提取课表')
                .backgroundColor('#FFFFFF')
                .fontColor('#0B7050')
                .fontSize(13)
                .fontWeight(FontWeight.Bold)
                .height(34)
                .onClick(() => {
                  this.portalController.runJavaScript(PORTAL_EXTRACT_JS);
                })
            }
          }
          .width('100%')
          .padding({ left: 12, right: 12, top: Math.max(12, this.safeTopVp + 6), bottom: 10 })
          .backgroundColor('#0B7050')

          Web({ src: this.portalUrl, controller: this.portalController })
            .domStorageAccess(true)
            .databaseAccess(true)
            .javaScriptAccess(true)
            .mixedMode(MixedMode.All)
            .javaScriptProxy({
              object: this.portalBridge,
              name: 'HubuPortalBridge',
              methodList: ['onExtractResult'],
              controller: this.portalController,
            })
            .onTitleReceive((event) => {
              if (event?.title) {
                this.portalTitle = event.title;
              }
            })
            .onPageEnd((event) => {
              try {
                webview.WebCookieManager.saveCookieAsync().catch(() => {});
              } catch {}
              const loaded = event?.url || '';
              if (loaded.includes('sso.hubu.edu.cn') || loaded.includes('auth.hubu.edu.cn')) {
                this.portalController.runJavaScript(
                  '(function(){try{if(window.__hubuRememberAutoChecked)return;var cb=document.getElementById("rememberMe")||document.querySelector("input[type=\\"checkbox\\"][id*=\\"remember\\" i]");if(cb&&!cb.checked){window.__hubuRememberAutoChecked=true;cb.click();}}catch(e){}})();',
                );
              }
              if (this.portalKeyword) {
                const kw = this.portalKeyword.replace(/'/g, '');
                this.portalController.runJavaScript(
                  `(function(){var kw='${kw}';var els=document.querySelectorAll('a,button,div,span');for(var i=0;i<els.length;i++){var t=(els[i].innerText||'').trim();if(t&&t.length<24&&t.indexOf(kw)>=0){els[i].style.outline='2px solid #10B981';els[i].scrollIntoView({block:'center'});break;}}})();`,
                );
              }
            })
            .layoutWeight(1)
            .width('100%')
        }
        .width('100%')
        .height('100%')
        .backgroundColor('#FFFFFF')
        .visibility(this.portalVisible ? Visibility.Visible : Visibility.None)
      }
    }
    .width('100%')
    .height('100%')
  }
}
