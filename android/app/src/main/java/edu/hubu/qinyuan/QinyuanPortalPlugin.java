package edu.hubu.qinyuan;

import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.Set;
import org.json.JSONObject;

@CapacitorPlugin(name = "QinyuanPortal")
public class QinyuanPortalPlugin extends Plugin {
    private static final String COOKIE_VAULT_PREFS = "hubu_portal_cookie_vault";
    private static final String KEY_COOKIE_MAP = "cookie_map";
    private static final String KEY_SAVED_AT = "saved_at";
    private static final long VAULT_TTL_MS = 30L * 24L * 3600L * 1000L;

    private static final String DEFAULT_TIMETABLE_URL = "https://jwxt.hubu.edu.cn/jsxsd/xskb/xskb_list.do";
    private static final String DEFAULT_EXAM_URL = "https://jwxt.hubu.edu.cn/jsxsd/xsks/xsksap_query";
    private static final String DEFAULT_WEBVPN_URL = "https://webvpn.hubu.edu.cn/";

    private static final String[] CORE_HUBU_COOKIE_URLS = {
        "https://sso.hubu.edu.cn/",
        "https://sso.hubu.edu.cn/lyuapServer/",
        "https://auth.hubu.edu.cn/",
        "https://one.hubu.edu.cn/",
        "https://webvpn.hubu.edu.cn/",
        "https://jwxt.hubu.edu.cn/",
        "https://jwxt.hubu.edu.cn/jsxsd/",
        "https://zhhq.hubu.edu.cn/",
        "https://zhhq.hubu.edu.cn/wap/",
        "https://jwc.hubu.edu.cn/",
        "https://lib.hubu.edu.cn/"
    };

    private static boolean coldStartCookiesRestored = false;

    private Dialog portalDialog;
    private MutableContextWrapper webViewContextWrapper;
    private WebView sharedWebView;
    private PluginCall activeCall;
    private Button activeExtractBtn;
    private boolean activeExamMode = false;
    private TextView activeTitleView;
    private ProgressBar activeProgressBar;
    private String activeTargetKeyword = "";
    private boolean settled = true;
    private boolean webvpnFallbackTriggered = false;
    private boolean awaitingIntranetLoad = false;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable intranetWatchdog = () -> {
        if (awaitingIntranetLoad && !webvpnFallbackTriggered && sharedWebView != null) {
            triggerWebVpnFallback(sharedWebView);
        }
    };
    private final Runnable intranetBlankProbe = () -> {
        if (!awaitingIntranetLoad || webvpnFallbackTriggered || sharedWebView == null) {
            return;
        }
        String cur = sharedWebView.getUrl();
        if (cur != null && !isCampusIntranetOnlyUrl(cur)) {
            awaitingIntranetLoad = false;
            mainHandler.removeCallbacks(intranetWatchdog);
            return;
        }
        sharedWebView.evaluateJavascript(
            "(function(){" +
            "  try{" +
            "    var txt=(document.body&&document.body.innerText?document.body.innerText:'').replace(/\\s+/g,'');" +
            "    if(txt.length>=12&&txt!=='正在登陆中'&&txt!=='正在登录中'&&txt.indexOf('404,页面未找到')<0) return 'OK';" +
            "    var root=document.getElementById('root');" +
            "    if(root&&root.querySelectorAll('a,button,img,input').length>=2) return 'OK';" +
            "    return 'BLANK';" +
            "  }catch(e){return 'BLANK';}" +
            "})();",
            val -> {
                if (val != null && val.contains("OK")) {
                    awaitingIntranetLoad = false;
                    mainHandler.removeCallbacks(intranetWatchdog);
                } else if (awaitingIntranetLoad && !webvpnFallbackTriggered && sharedWebView != null) {
                    triggerWebVpnFallback(sharedWebView);
                }
            }
        );
    };

    private static boolean isCampusIntranetOnlyUrl(String url) {
        return url != null && url.contains("zhhq.hubu.edu.cn");
    }

    private void armIntranetWatchdogIfNeeded(String targetUrl) {
        mainHandler.removeCallbacks(intranetWatchdog);
        mainHandler.removeCallbacks(intranetBlankProbe);
        if (isCampusIntranetOnlyUrl(targetUrl) && !webvpnFallbackTriggered) {
            awaitingIntranetLoad = true;
            mainHandler.postDelayed(intranetWatchdog, 3800L);
        } else {
            awaitingIntranetLoad = false;
        }
    }

    private void triggerWebVpnFallback(WebView view) {
        if (webvpnFallbackTriggered || view == null) return;
        webvpnFallbackTriggered = true;
        awaitingIntranetLoad = false;
        mainHandler.removeCallbacks(intranetWatchdog);
        mainHandler.removeCallbacks(intranetBlankProbe);
        try {
            view.stopLoading();
        } catch (Throwable ignored) {}
        activeTargetKeyword = "后勤";
        Context toastCtx = getContext();
        if (toastCtx != null) {
            Toast.makeText(
                toastCtx,
                "智慧后勤直连超时或空白，已自动切换至湖大官方 WebVPN 校外通道",
                Toast.LENGTH_LONG
            ).show();
        }
        view.loadUrl(DEFAULT_WEBVPN_URL);
    }

    /**
     * 运行在教务/门户页内的提取脚本：
     * 1. 先剔除 script/style/svg 等无关巨型标签，缩小体积并通过 HubuPortalBridge 直接传回（避免 evaluateJavascript JSON 转义截断）
     * 2. 遍历顶层与可访问的同源 iframe 查找强智/正方课表表格（#kbtable / #kbgrid_table_0 / table[id*="kb"]）
     * 3. 若当前在教务系统其它页（已登录态），自动用当前会话 Cookie fetch 个人课表查询接口 /jsxsd/xskb/xskb_list.do
     */
    private static final String EXTRACT_JS =
        "(async function() {" +
        "  try {" +
        "    var cleanDocHtml = function(doc) {" +
        "      if (!doc || !doc.documentElement) return '';" +
        "      var clone = doc.documentElement.cloneNode(true);" +
        "      var rm = clone.querySelectorAll('script,style,svg,noscript,link');" +
        "      for (var i = 0; i < rm.length; i++) { rm[i].remove(); }" +
        "      return clone.outerHTML || '';" +
        "    };" +
        "    var hasTimetable = function(doc) {" +
        "      if (!doc) return false;" +
        "      if (doc.querySelector('#kbtable, #kbgrid_table_0, table[id*=\"kb\"], table.kbcontent, .kbcontent')) return true;" +
        "      var tables = doc.querySelectorAll('table');" +
        "      for (var i = 0; i < tables.length; i++) {" +
        "        var t = tables[i].innerText || '';" +
        "        if (t.indexOf('星期一') >= 0 && (t.indexOf('第一节') >= 0 || t.indexOf('第1节') >= 0 || t.indexOf('01') >= 0)) return true;" +
        "      }" +
        "      return false;" +
        "    };" +
        "    var parts = [];" +
        "    var found = false;" +
        "    var collect = function(win) {" +
        "      try {" +
        "        if (win.document) {" +
        "          if (hasTimetable(win.document)) found = true;" +
        "          var h = cleanDocHtml(win.document);" +
        "          if (h) parts.push(h);" +
        "        }" +
        "        for (var i = 0; i < win.frames.length; i++) { collect(win.frames[i]); }" +
        "      } catch (e) {}" +
        "    };" +
        "    collect(window);" +
        "    if (!found && ((location.hostname && location.hostname.indexOf('jwxt') >= 0) || location.pathname.indexOf('/jsxsd/') >= 0)) {" +
        "      var jsxsdIdx = location.pathname.indexOf('/jsxsd/');" +
        "      var basePrefix = jsxsdIdx > 0 ? location.pathname.slice(0, jsxsdIdx) : '';" +
        "      var candidates = [basePrefix + '/jsxsd/xskb/xskb_list.do', basePrefix + '/jsxsd/xskb/xskb_list.do?xnxq01id='];" +
        "      for (var c = 0; c < candidates.length && !found; c++) {" +
        "        try {" +
        "          var resp = await fetch(candidates[c], { credentials: 'include' });" +
        "          if (resp && resp.ok) {" +
        "            var txt = await resp.text();" +
        "            if (txt && (txt.indexOf('kbtable') >= 0 || txt.indexOf('星期一') >= 0)) {" +
        "              var parser = new DOMParser();" +
        "              var fetchedDoc = parser.parseFromString(txt, 'text/html');" +
        "              if (hasTimetable(fetchedDoc)) {" +
        "                found = true;" +
        "                parts.unshift(cleanDocHtml(fetchedDoc) || txt);" +
        "              }" +
        "            }" +
        "          }" +
        "        } catch (fe) {}" +
        "      }" +
        "    }" +
        "    var payload = JSON.stringify({ url: location.href, title: document.title, htmlParts: parts });" +
        "    if (window.HubuPortalBridge && window.HubuPortalBridge.onExtractResult) {" +
        "      window.HubuPortalBridge.onExtractResult(payload, found, location.href || '');" +
        "    }" +
        "  } catch (err) {" +
        "    if (window.HubuPortalBridge && window.HubuPortalBridge.onExtractResult) {" +
        "      window.HubuPortalBridge.onExtractResult('', false, String(err));" +
        "    }" +
        "  }" +
        "})();";

    /**
     * 考试安排提取脚本（适配湖北大学强智教务「考试安排查询」及「公共课期末考核安排」各类表格页）
     */
    private static final String EXTRACT_EXAM_JS =
        "(async function() {" +
        "  try {" +
        "    var cleanDocHtml = function(doc) {" +
        "      if (!doc || !doc.documentElement) return '';" +
        "      var clone = doc.documentElement.cloneNode(true);" +
        "      var rm = clone.querySelectorAll('script,style,svg,noscript,link');" +
        "      for (var i = 0; i < rm.length; i++) { rm[i].remove(); }" +
        "      return clone.outerHTML || '';" +
        "    };" +
        "    var hasExamTable = function(doc) {" +
        "      if (!doc) return false;" +
        "      var tables = doc.querySelectorAll('table');" +
        "      for (var i = 0; i < tables.length; i++) {" +
        "        var t = (tables[i].innerText || '').replace(/\\s+/g, ' ');" +
        "        var hasDate = /20\\d{2}[-\\/.年]\\d{1,2}[-\\/.月]\\d{1,2}/.test(t) || /\\d{1,2}:\\d{2}\\s*[~\\-至]\\s*\\d{1,2}:\\d{2}/.test(t);" +
        "        var hasExamWord = t.indexOf('考场') >= 0 || t.indexOf('考试时间') >= 0 || t.indexOf('考核时间') >= 0 || t.indexOf('考核地点') >= 0 || t.indexOf('考试地点') >= 0 || t.indexOf('座位号') >= 0 || t.indexOf('准考证') >= 0 || t.indexOf('公共课') >= 0;" +
        "        if (hasExamWord && (hasDate || tables[i].querySelectorAll('tr').length >= 2)) return true;" +
        "      }" +
        "      return false;" +
        "    };" +
        "    var parts = [];" +
        "    var found = false;" +
        "    var collect = function(win) {" +
        "      try {" +
        "        if (win.document) {" +
        "          if (hasExamTable(win.document)) found = true;" +
        "          var h = cleanDocHtml(win.document);" +
        "          if (h) parts.push(h);" +
        "        }" +
        "        for (var i = 0; i < win.frames.length; i++) { collect(win.frames[i]); }" +
        "      } catch (e) {}" +
        "    };" +
        "    collect(window);" +
        "    if (!found && ((location.hostname && location.hostname.indexOf('jwxt') >= 0) || location.pathname.indexOf('/jsxsd/') >= 0)) {" +
        "      var jsxsdIdx = location.pathname.indexOf('/jsxsd/');" +
        "      var basePrefix = jsxsdIdx > 0 ? location.pathname.slice(0, jsxsdIdx) : '';" +
        "      var candidates = [basePrefix + '/jsxsd/xsks/xsksap_list', basePrefix + '/jsxsd/xsks/xsksap_list?xnxqid='];" +
        "      for (var c = 0; c < candidates.length && !found; c++) {" +
        "        try {" +
        "          var resp = await fetch(candidates[c], { credentials: 'include' });" +
        "          if (resp && resp.ok) {" +
        "            var txt = await resp.text();" +
        "            if (txt && (txt.indexOf('考场') >= 0 || txt.indexOf('考试时间') >= 0 || txt.indexOf('考核') >= 0)) {" +
        "              var parser = new DOMParser();" +
        "              var fetchedDoc = parser.parseFromString(txt, 'text/html');" +
        "              if (hasExamTable(fetchedDoc)) {" +
        "                found = true;" +
        "                parts.unshift(cleanDocHtml(fetchedDoc) || txt);" +
        "              }" +
        "            }" +
        "          }" +
        "        } catch (fe) {}" +
        "      }" +
        "    }" +
        "    var payload = JSON.stringify({ url: location.href, title: document.title, htmlParts: parts });" +
        "    if (window.HubuPortalBridge && window.HubuPortalBridge.onExamExtractResult) {" +
        "      window.HubuPortalBridge.onExamExtractResult(payload, found, location.href || '');" +
        "    }" +
        "  } catch (err) {" +
        "    if (window.HubuPortalBridge && window.HubuPortalBridge.onExamExtractResult) {" +
        "      window.HubuPortalBridge.onExamExtractResult('', false, String(err));" +
        "    }" +
        "  }" +
        "})();";

    private static final String REMEMBER_ME_JS =
        "(function(){" +
        "  try {" +
        "    if (window.__hubuRememberAutoChecked) return;" +
        "    var cb = document.getElementById('rememberMe') || document.querySelector('input[type=\"checkbox\"][id*=\"remember\" i], input[type=\"checkbox\"][name*=\"remember\" i]');" +
        "    if (cb && !cb.checked) {" +
        "      window.__hubuRememberAutoChecked = true;" +
        "      cb.click();" +
        "    }" +
        "  } catch (e) {}" +
        "})();";

    @SuppressLint("SetJavaScriptEnabled")
    @PluginMethod
    public void openPortal(PluginCall call) {
        String rawUrl = call.getString("url", DEFAULT_TIMETABLE_URL);
        String url = normalizeHubuUrl(rawUrl);
        String title = call.getString("title", "智慧琴园 · 湖北大学");
        boolean isCourseEntry = call.getBoolean("isCourseEntry", true);
        boolean isExamEntry = call.getBoolean("isExamEntry", false);
        String targetKeyword = call.getString("targetKeyword", "");

        if (getActivity() == null) {
            call.reject("PORTAL_ACTIVITY_UNAVAILABLE");
            return;
        }

        getActivity().runOnUiThread(() -> {
            if (portalDialog != null && portalDialog.isShowing()) {
                portalDialog.dismiss();
            }

            settled = false;
            activeCall = call;
            activeExamMode = isExamEntry;
            activeTargetKeyword = targetKeyword != null ? targetKeyword : "";
            webvpnFallbackTriggered = false;
            awaitingIntranetLoad = false;
            mainHandler.removeCallbacks(intranetWatchdog);
            mainHandler.removeCallbacks(intranetBlankProbe);

            restoreCookiesOnceOnColdStart();

            Context ctx = getActivity();
            portalDialog = new Dialog(ctx, android.R.style.Theme_DeviceDefault_Light_NoActionBar) {
                @Override
                public void onBackPressed() {
                    if (sharedWebView != null && sharedWebView.canGoBack()) {
                        sharedWebView.goBack();
                    } else {
                        resolveCancelledIfPending();
                        dismiss();
                    }
                }
            };
            Window dialogWindow = portalDialog.getWindow();
            if (dialogWindow != null) {
                WindowCompat.setDecorFitsSystemWindows(dialogWindow, false);
                dialogWindow.setStatusBarColor(Color.parseColor("#0B7050"));
                dialogWindow.setNavigationBarColor(Color.WHITE);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    WindowManager.LayoutParams lp = dialogWindow.getAttributes();
                    lp.layoutInDisplayCutoutMode =
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                    dialogWindow.setAttributes(lp);
                }
                WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(dialogWindow, dialogWindow.getDecorView());
                if (controller != null) {
                    controller.setAppearanceLightStatusBars(false);
                    controller.setAppearanceLightNavigationBars(true);
                }
            }

            LinearLayout root = new LinearLayout(ctx);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setBackgroundColor(Color.WHITE);

            float density = ctx.getResources().getDisplayMetrics().density;
            int padH = Math.round(10 * density);
            int padV = Math.round(9 * density);

            // 1. 顶部原生操作栏（分离「后退」与「关闭」，避免重定向栈过深难退出）
            LinearLayout toolbar = new LinearLayout(ctx);
            toolbar.setOrientation(LinearLayout.HORIZONTAL);
            toolbar.setGravity(Gravity.CENTER_VERTICAL);
            toolbar.setBackgroundColor(Color.parseColor("#0B7050"));
            toolbar.setPadding(padH, Math.round(28 * density), padH, padV);

            Button backBtn = createToolbarButton("‹ 返回", "#2EFFFFFF", Color.WHITE, density, 10, 5);
            backBtn.setTextSize(12.5f);
            LinearLayout.LayoutParams backLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            );
            backLp.setMarginEnd(Math.round(6 * density));
            toolbar.addView(backBtn, backLp);

            Button closeBtn = createToolbarButton("✕ 关闭", "#24FFFFFF", Color.WHITE, density, 10, 5);
            LinearLayout.LayoutParams closeLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            );
            closeLp.setMarginEnd(Math.round(8 * density));
            toolbar.addView(closeBtn, closeLp);

            TextView titleView = new TextView(ctx);
            titleView.setText(title);
            titleView.setTextColor(Color.WHITE);
            titleView.setTextSize(14.5f);
            titleView.setSingleLine(true);
            titleView.setEllipsize(TextUtils.TruncateAt.END);
            LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                0,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                1f
            );
            toolbar.addView(titleView, titleLp);

            Button extractBtn = createToolbarButton(
                isExamEntry ? "一键提取考试" : "一键提取课表",
                "#FFFFFF",
                Color.parseColor("#0B7050"),
                density,
                12,
                5
            );
            extractBtn.setVisibility((isCourseEntry || isExamEntry) ? View.VISIBLE : View.GONE);
            toolbar.addView(extractBtn);

            activeTitleView = titleView;
            activeExtractBtn = extractBtn;

            // 2. 门户内同会话快捷切换条（不断会话即可一键切换课表 / 智慧后勤 / 办事大厅 / 退出重登）
            HorizontalScrollView quickStripScroll = new HorizontalScrollView(ctx);
            quickStripScroll.setHorizontalScrollBarEnabled(false);
            quickStripScroll.setBackgroundColor(Color.parseColor("#F0FDF4"));
            LinearLayout quickStrip = new LinearLayout(ctx);
            quickStrip.setOrientation(LinearLayout.HORIZONTAL);
            quickStrip.setGravity(Gravity.CENTER_VERTICAL);
            quickStrip.setPadding(padH, Math.round(6 * density), padH, Math.round(6 * density));
            quickStripScroll.addView(quickStrip);

            addQuickChip(quickStrip, "个人课表", "#E6F4EF", "#0B7050", density, v -> {
                activeExamMode = false;
                if (activeExtractBtn != null) {
                    activeExtractBtn.setText("一键提取课表");
                    activeExtractBtn.setVisibility(View.VISIBLE);
                }
                if (sharedWebView != null) {
                    sharedWebView.loadUrl(DEFAULT_TIMETABLE_URL);
                }
            });
            addQuickChip(quickStrip, "考试安排", "#FEF3C7", "#B45309", density, v -> {
                activeExamMode = true;
                if (activeExtractBtn != null) {
                    activeExtractBtn.setText("一键提取考试");
                    activeExtractBtn.setVisibility(View.VISIBLE);
                }
                if (sharedWebView != null) {
                    sharedWebView.loadUrl(DEFAULT_EXAM_URL);
                }
            });
            addQuickChip(quickStrip, "智慧后勤", "#E6F4EF", "#0B7050", density, v -> {
                activeExamMode = false;
                if (activeExtractBtn != null) activeExtractBtn.setVisibility(View.GONE);
                if (sharedWebView != null) {
                    webvpnFallbackTriggered = false;
                    String target = "https://zhhq.hubu.edu.cn/wap/#/index";
                    armIntranetWatchdogIfNeeded(target);
                    sharedWebView.loadUrl(target);
                }
            });
            addQuickChip(quickStrip, "校外 WebVPN", "#EFF6FF", "#1D4ED8", density, v -> {
                activeExamMode = false;
                if (activeExtractBtn != null) activeExtractBtn.setVisibility(View.GONE);
                mainHandler.removeCallbacks(intranetWatchdog);
                mainHandler.removeCallbacks(intranetBlankProbe);
                awaitingIntranetLoad = false;
                if (sharedWebView != null) {
                    sharedWebView.loadUrl(DEFAULT_WEBVPN_URL);
                }
            });
            addQuickChip(quickStrip, "办事大厅", "#E6F4EF", "#0B7050", density, v -> {
                activeExamMode = false;
                if (activeExtractBtn != null) activeExtractBtn.setVisibility(View.GONE);
                if (sharedWebView != null) {
                    sharedWebView.loadUrl("https://one.hubu.edu.cn/");
                }
            });
            addQuickChip(quickStrip, "选课中心", "#E6F4EF", "#0B7050", density, v -> {
                activeExamMode = false;
                if (activeExtractBtn != null) activeExtractBtn.setVisibility(View.GONE);
                if (sharedWebView != null) {
                    sharedWebView.loadUrl("https://jwxt.hubu.edu.cn/jsxsd/xsxk/xklc_list");
                }
            });
            addQuickChip(quickStrip, "刷新", "#FFFFFF", "#334155", density, v -> {
                if (sharedWebView != null) {
                    sharedWebView.reload();
                }
            });
            addQuickChip(quickStrip, "退出重登", "#FEE2E2", "#B91C1C", density, v -> clearPortalSessionAndReload());

            ProgressBar progressBar = new ProgressBar(
                ctx,
                null,
                android.R.attr.progressBarStyleHorizontal
            );
            progressBar.setMax(100);
            progressBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Math.round(3 * density)
            ));
            activeProgressBar = progressBar;

            WebView webView = ensureSharedWebView(ctx);
            if (webView.getParent() instanceof ViewGroup) {
                ((ViewGroup) webView.getParent()).removeView(webView);
            }
            webView.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            ));

            if (dialogWindow != null) {
                ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
                    Insets bars = insets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    toolbar.setPadding(padH, Math.max(bars.top + Math.round(6 * density), padV), padH, padV);
                    webView.setPadding(0, 0, 0, bars.bottom);
                    return insets;
                });
            }

            backBtn.setOnClickListener(v -> {
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    resolveCancelledIfPending();
                    portalDialog.dismiss();
                }
            });

            closeBtn.setOnClickListener(v -> {
                resolveCancelledIfPending();
                portalDialog.dismiss();
            });

            extractBtn.setOnClickListener(v -> {
                extractBtn.setEnabled(false);
                extractBtn.setText(activeExamMode ? "提取考试中…" : "正在提取…");
                webView.evaluateJavascript(activeExamMode ? EXTRACT_EXAM_JS : EXTRACT_JS, null);
            });

            portalDialog.setOnDismissListener(d -> {
                mainHandler.removeCallbacks(intranetWatchdog);
                mainHandler.removeCallbacks(intranetBlankProbe);
                awaitingIntranetLoad = false;
                if (sharedWebView != null) {
                    persistPortalCookies(sharedWebView.getUrl());
                    if (sharedWebView.getParent() instanceof ViewGroup) {
                        ((ViewGroup) sharedWebView.getParent()).removeView(sharedWebView);
                    }
                    if (webViewContextWrapper != null && getContext() != null) {
                        webViewContextWrapper.setBaseContext(getContext().getApplicationContext());
                    }
                }
                activeExtractBtn = null;
                activeTitleView = null;
                activeProgressBar = null;
                resolveCancelledIfPending();
            });

            root.addView(toolbar);
            root.addView(quickStripScroll);
            root.addView(progressBar);
            root.addView(webView);
            portalDialog.setContentView(root);
            portalDialog.show();

            String existingUrl = webView.getUrl();
            if (!shouldReuseLoadedUrl(existingUrl, url)) {
                try {
                    webView.clearHistory();
                } catch (Throwable ignored) {}
                armIntranetWatchdogIfNeeded(url);
                webView.loadUrl(url);
            } else {
                progressBar.setVisibility(View.GONE);
                String loadedTitle = webView.getTitle();
                if (loadedTitle != null && !loadedTitle.trim().isEmpty()) {
                    titleView.setText(loadedTitle.trim());
                }
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (sharedWebView != null) {
            persistPortalCookies(sharedWebView.getUrl());
        } else {
            CookieManager.getInstance().flush();
        }
        super.handleOnDestroy();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView ensureSharedWebView(Context activityCtx) {
        if (sharedWebView != null) {
            if (webViewContextWrapper != null) {
                webViewContextWrapper.setBaseContext(activityCtx);
            }
            return sharedWebView;
        }

        webViewContextWrapper = new MutableContextWrapper(activityCtx);
        WebView wv = new WebView(webViewContextWrapper);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(wv, true);

        WebSettings ws = wv.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setSupportZoom(true);
        ws.setBuiltInZoomControls(true);
        ws.setDisplayZoomControls(false);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);

        String defaultUa = ws.getUserAgentString();
        if (defaultUa != null && !defaultUa.isEmpty()) {
            ws.setUserAgentString(
                defaultUa.replace("; wv", "").replace("Version/4.0 ", "")
            );
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            wv.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
        }

        wv.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void onExtractResult(String payloadJson, boolean foundTable, String currentHref) {
                mainHandler.post(() -> {
                    if (activeExtractBtn != null) {
                        activeExtractBtn.setEnabled(true);
                        activeExtractBtn.setText(activeExamMode ? "一键提取考试" : "一键提取课表");
                    }

                    if (foundTable && payloadJson != null && !payloadJson.isEmpty()) {
                        persistPortalCookies(currentHref);
                        if (!settled && activeCall != null) {
                            settled = true;
                            JSObject ret = new JSObject();
                            ret.put("extractedPayload", payloadJson);
                            PluginCall targetCall = activeCall;
                            activeCall = null;
                            if (portalDialog != null && portalDialog.isShowing()) {
                                portalDialog.dismiss();
                            }
                            targetCall.resolve(ret);
                        }
                        return;
                    }

                    Context toastCtx = getContext();
                    if (toastCtx == null) return;
                    if (currentHref != null && currentHref.contains("jwxt.hubu.edu.cn") && !currentHref.contains("xskb_list.do")) {
                        Toast.makeText(toastCtx, "未在当前子页检测到课表，正跳转个人课表查询页…", Toast.LENGTH_SHORT).show();
                        wv.loadUrl(DEFAULT_TIMETABLE_URL);
                    } else if (currentHref != null && (currentHref.contains("sso.hubu.edu.cn") || currentHref.contains("auth.hubu.edu.cn") || currentHref.contains("one.hubu.edu.cn"))) {
                        Toast.makeText(toastCtx, "请先完成统一身份认证登录，再进入教务个人课表页面点击提取", Toast.LENGTH_LONG).show();
                    } else {
                        Toast.makeText(toastCtx, "当前页面暂未加载出课表表格，请确认已打开「个人课表查询」列表", Toast.LENGTH_LONG).show();
                    }
                });
            }

            @JavascriptInterface
            public void onExamExtractResult(String payloadJson, boolean foundExam, String currentHref) {
                mainHandler.post(() -> {
                    if (activeExtractBtn != null) {
                        activeExtractBtn.setEnabled(true);
                        activeExtractBtn.setText("一键提取考试");
                    }

                    if (payloadJson != null && !payloadJson.isEmpty() && foundExam) {
                        persistPortalCookies(currentHref);
                        if (!settled && activeCall != null) {
                            settled = true;
                            JSObject ret = new JSObject();
                            ret.put("extractedExamPayload", payloadJson);
                            PluginCall targetCall = activeCall;
                            activeCall = null;
                            if (portalDialog != null && portalDialog.isShowing()) {
                                portalDialog.dismiss();
                            }
                            targetCall.resolve(ret);
                        }
                        return;
                    }

                    Context toastCtx = getContext();
                    if (toastCtx == null) return;
                    if (currentHref != null && (currentHref.contains("sso.hubu.edu.cn") || currentHref.contains("auth.hubu.edu.cn"))) {
                        Toast.makeText(toastCtx, "请先完成统一身份认证登录，再打开「考试安排 / 公共课期末考核安排」页面点击提取", Toast.LENGTH_LONG).show();
                    } else {
                        Toast.makeText(toastCtx, "暂未在当前页面检测到考试安排表格，请点击查询展开列表后再点「一键提取考试」", Toast.LENGTH_LONG).show();
                    }
                });
            }
        }, "HubuPortalBridge");

        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (activeProgressBar != null) {
                    activeProgressBar.setProgress(newProgress);
                    activeProgressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
                }
            }
        });

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String startedUrl, Bitmap favicon) {
                super.onPageStarted(view, startedUrl, favicon);
                if (isCampusIntranetOnlyUrl(startedUrl)) {
                    armIntranetWatchdogIfNeeded(startedUrl);
                } else if (startedUrl != null && (startedUrl.contains("sso.hubu.edu.cn") || startedUrl.contains("auth.hubu.edu.cn") || startedUrl.contains("webvpn.hubu.edu.cn"))) {
                    awaitingIntranetLoad = false;
                    mainHandler.removeCallbacks(intranetWatchdog);
                    mainHandler.removeCallbacks(intranetBlankProbe);
                }
            }

            @TargetApi(Build.VERSION_CODES.M)
            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
                super.onReceivedHttpError(view, request, errorResponse);
                if (request != null && request.isForMainFrame() && request.getUrl() != null && errorResponse != null) {
                    if (isCampusIntranetOnlyUrl(request.getUrl().toString()) && errorResponse.getStatusCode() >= 400) {
                        triggerWebVpnFallback(view);
                    }
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                String errUrl = error != null ? error.getUrl() : null;
                if (isCampusIntranetOnlyUrl(errUrl) || awaitingIntranetLoad) {
                    handler.cancel();
                    triggerWebVpnFallback(view);
                    return;
                }
                super.onReceivedSslError(view, handler, error);
            }

            @TargetApi(Build.VERSION_CODES.M)
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame() && request.getUrl() != null) {
                    String failedUrl = request.getUrl().toString();
                    if (isCampusIntranetOnlyUrl(failedUrl)) {
                        triggerWebVpnFallback(view);
                    }
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                super.onReceivedError(view, errorCode, description, failingUrl);
                if (isCampusIntranetOnlyUrl(failingUrl)) {
                    triggerWebVpnFallback(view);
                }
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                if (uri == null) return false;
                String scheme = uri.getScheme();
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme) || "about".equalsIgnoreCase(scheme)) {
                    return false;
                }
                try {
                    Intent ext = new Intent(Intent.ACTION_VIEW, uri);
                    ext.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(ext);
                } catch (Throwable ignored) {}
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String loadedUrl) {
                super.onPageFinished(view, loadedUrl);
                persistPortalCookies(loadedUrl);
                if (awaitingIntranetLoad && isCampusIntranetOnlyUrl(loadedUrl)) {
                    // 页面 HTML 已到达，取消 3.8s 网络连接超时看门狗，交由 2.2s DOM 白屏探针精准判断
                    mainHandler.removeCallbacks(intranetWatchdog);
                    mainHandler.removeCallbacks(intranetBlankProbe);
                    mainHandler.postDelayed(intranetBlankProbe, 2200L);
                } else if (loadedUrl != null && !isCampusIntranetOnlyUrl(loadedUrl)) {
                    awaitingIntranetLoad = false;
                    mainHandler.removeCallbacks(intranetWatchdog);
                    mainHandler.removeCallbacks(intranetBlankProbe);
                }

                String pageTitle = view.getTitle();
                if (activeTitleView != null) {
                    String cleanTitle = resolveFriendlyPortalTitle(loadedUrl, pageTitle);
                    if (!TextUtils.isEmpty(cleanTitle)) {
                        activeTitleView.setText(cleanTitle);
                    }
                }
                if (activeExtractBtn != null && loadedUrl != null) {
                    if (loadedUrl.contains("xsks") || loadedUrl.contains("ksap") || loadedUrl.contains("kcap")) {
                        activeExamMode = true;
                        activeExtractBtn.setText("一键提取考试");
                        activeExtractBtn.setVisibility(View.VISIBLE);
                    } else if (loadedUrl.contains("xskb")) {
                        activeExamMode = false;
                        activeExtractBtn.setText("一键提取课表");
                        activeExtractBtn.setVisibility(View.VISIBLE);
                    } else if (loadedUrl.contains("jwxt.hubu.edu.cn") || loadedUrl.contains("/jsxsd/")) {
                        activeExtractBtn.setVisibility(View.VISIBLE);
                    }
                }

                if (loadedUrl != null && (loadedUrl.contains("sso.hubu.edu.cn") || loadedUrl.contains("auth.hubu.edu.cn"))) {
                    view.evaluateJavascript(REMEMBER_ME_JS, null);
                    mainHandler.postDelayed(() -> {
                        if (sharedWebView != null) {
                            sharedWebView.evaluateJavascript(REMEMBER_ME_JS, null);
                        }
                    }, 650L);
                }

                if (activeTargetKeyword != null && !activeTargetKeyword.isEmpty()) {
                    String kwEscaped = activeTargetKeyword.replace("'", "");
                    String hlJs = "(function(){var kw='" + kwEscaped + "';if(!kw)return;" +
                        "var els=document.querySelectorAll('a,button,div,span');" +
                        "for(var i=0;i<els.length;i++){var t=(els[i].innerText||'').trim();" +
                        "if(t.length>0&&t.length<24&&t.indexOf(kw)>=0){" +
                        "els[i].style.outline='2px solid #10B981';els[i].style.borderRadius='8px';" +
                        "try{els[i].scrollIntoView({behavior:'smooth',block:'center'});}catch(e){}" +
                        "break;}}})();";
                    view.evaluateJavascript(hlJs, null);
                }
            }
        });

        sharedWebView = wv;
        return sharedWebView;
    }

    private void resolveCancelledIfPending() {
        if (!settled && activeCall != null) {
            settled = true;
            JSObject ret = new JSObject();
            ret.put("closedByUser", true);
            PluginCall targetCall = activeCall;
            activeCall = null;
            targetCall.resolve(ret);
        }
    }

    private void clearPortalSessionAndReload() {
        try {
            Context ctx = getContext();
            if (ctx != null) {
                ctx.getSharedPreferences(COOKIE_VAULT_PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .clear()
                    .apply();
            }
            CookieManager cm = CookieManager.getInstance();
            cm.removeAllCookies(value -> {
                cm.flush();
                mainHandler.post(() -> {
                    if (sharedWebView != null) {
                        sharedWebView.evaluateJavascript(
                            "try{localStorage.clear();sessionStorage.clear();}catch(e){}",
                            null
                        );
                        sharedWebView.loadUrl("https://sso.hubu.edu.cn/");
                    }
                    if (getContext() != null) {
                        Toast.makeText(getContext(), "已清除本地门户登录状态，可重新登录其他账号", Toast.LENGTH_SHORT).show();
                    }
                });
            });
        } catch (Throwable ignored) {}
    }

    private void persistPortalCookies(String currentUrl) {
        try {
            Context ctx = getContext();
            if (ctx == null) return;
            CookieManager cm = CookieManager.getInstance();
            cm.flush();

            SharedPreferences prefs = ctx.getSharedPreferences(COOKIE_VAULT_PREFS, Context.MODE_PRIVATE);
            JSONObject map;
            try {
                map = new JSONObject(prefs.getString(KEY_COOKIE_MAP, "{}"));
            } catch (Exception e) {
                map = new JSONObject();
            }

            Set<String> urlsToSnapshot = new LinkedHashSet<>();
            for (String u : CORE_HUBU_COOKIE_URLS) {
                urlsToSnapshot.add(u);
            }
            if (!TextUtils.isEmpty(currentUrl) && (currentUrl.startsWith("http://") || currentUrl.startsWith("https://"))) {
                Uri uri = Uri.parse(currentUrl);
                if (uri.getScheme() != null && uri.getHost() != null) {
                    String origin = uri.getScheme() + "://" + uri.getHost() + "/";
                    urlsToSnapshot.add(origin);
                    String path = uri.getPath();
                    if (path != null && path.length() > 1) {
                        int secondSlash = path.indexOf('/', 1);
                        String prefix = secondSlash > 0 ? path.substring(0, secondSlash + 1) : (path + "/");
                        urlsToSnapshot.add(uri.getScheme() + "://" + uri.getHost() + prefix);
                    }
                }
            }

            for (String targetUrl : urlsToSnapshot) {
                String cookies = cm.getCookie(targetUrl);
                if (cookies != null && !cookies.trim().isEmpty()) {
                    map.put(targetUrl, cookies);
                } else if (currentUrl != null && currentUrl.startsWith(targetUrl)) {
                    map.remove(targetUrl);
                }
            }

            prefs.edit()
                .putString(KEY_COOKIE_MAP, map.toString())
                .putLong(KEY_SAVED_AT, System.currentTimeMillis())
                .apply();
        } catch (Throwable ignored) {}
    }

    private void restoreCookiesOnceOnColdStart() {
        if (coldStartCookiesRestored) {
            return;
        }
        coldStartCookiesRestored = true;

        try {
            Context ctx = getContext();
            if (ctx == null) return;
            SharedPreferences prefs = ctx.getSharedPreferences(COOKIE_VAULT_PREFS, Context.MODE_PRIVATE);
            long savedAt = prefs.getLong(KEY_SAVED_AT, 0L);
            if (savedAt <= 0L || System.currentTimeMillis() - savedAt > VAULT_TTL_MS) {
                return;
            }
            String raw = prefs.getString(KEY_COOKIE_MAP, "{}");
            JSONObject map = new JSONObject(raw);
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);

            Iterator<String> keys = map.keys();
            while (keys.hasNext()) {
                String targetUrl = keys.next();
                String savedCookies = map.optString(targetUrl, "");
                if (TextUtils.isEmpty(savedCookies)) continue;

                String live = cm.getCookie(targetUrl);
                String compactLive = live != null ? (";" + live).replace(" ", "") : "";

                String[] pairs = savedCookies.split(";");
                for (String rawPair : pairs) {
                    String pair = rawPair.trim();
                    if (pair.isEmpty()) continue;
                    int eq = pair.indexOf('=');
                    if (eq <= 0) continue;
                    String name = pair.substring(0, eq).trim();
                    if (compactLive.indexOf(";" + name + "=") < 0) {
                        cm.setCookie(targetUrl, pair);
                    }
                }
            }
            cm.flush();
        } catch (Throwable ignored) {}
    }

    private static String resolveFriendlyPortalTitle(String url, String rawTitle) {
        String trimmed = rawTitle != null ? rawTitle.trim() : "";
        boolean looksLikeUrl = trimmed.isEmpty()
            || trimmed.startsWith("http://")
            || trimmed.startsWith("https://")
            || trimmed.contains("://")
            || trimmed.startsWith("about:");
        if (!looksLikeUrl) {
            return trimmed;
        }
        if (url != null) {
            if (url.contains("sso.hubu.edu.cn") || url.contains("auth.hubu.edu.cn")) {
                return "统一身份认证登录";
            }
            if (url.contains("webvpn.hubu.edu.cn")) {
                return "湖大校外 WebVPN";
            }
            if (url.contains("zhhq.hubu.edu.cn")) {
                return "智慧后勤";
            }
            if (url.contains("xsks") || url.contains("ksap")) {
                return "强智教务 · 考试安排";
            }
            if (url.contains("xskb")) {
                return "强智教务 · 个人课表";
            }
            if (url.contains("jwxt.hubu.edu.cn") || url.contains("/jsxsd/")) {
                return "强智教务系统";
            }
            if (url.contains("one.hubu.edu.cn")) {
                return "智慧琴园办事大厅";
            }
        }
        return "";
    }

    private static String normalizeHubuUrl(String url) {
        if (TextUtils.isEmpty(url)) {
            return DEFAULT_TIMETABLE_URL;
        }
        if (url.startsWith("http://jwxt.hubu.edu.cn")) {
            return "https://jwxt.hubu.edu.cn" + url.substring("http://jwxt.hubu.edu.cn".length());
        }
        return url;
    }

    private static boolean shouldReuseLoadedUrl(String existingUrl, String requestedUrl) {
        if (TextUtils.isEmpty(existingUrl) || "about:blank".equals(existingUrl) || TextUtils.isEmpty(requestedUrl)) {
            return false;
        }
        if (isCampusIntranetOnlyUrl(requestedUrl)) {
            return false;
        }
        String a = existingUrl.endsWith("/") ? existingUrl.substring(0, existingUrl.length() - 1) : existingUrl;
        String b = requestedUrl.endsWith("/") ? requestedUrl.substring(0, requestedUrl.length() - 1) : requestedUrl;
        return a.equals(b);
    }

    private void addQuickChip(
        LinearLayout parent,
        String label,
        String bgHex,
        String textHex,
        float density,
        View.OnClickListener onClick
    ) {
        TextView chip = new TextView(parent.getContext());
        chip.setText(label);
        chip.setTextSize(12f);
        chip.setTextColor(Color.parseColor(textHex));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(bgHex));
        bg.setCornerRadius(Math.round(14 * density));
        bg.setStroke(Math.round(1 * density), Color.parseColor("#D1FAE5"));
        chip.setBackground(bg);
        chip.setPadding(Math.round(10 * density), Math.round(4 * density), Math.round(10 * density), Math.round(4 * density));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        lp.setMarginEnd(Math.round(6 * density));
        chip.setOnClickListener(onClick);
        parent.addView(chip, lp);
    }

    private Button createToolbarButton(
        String label,
        String bgHex,
        int textColor,
        float density,
        int padHDp,
        int padVDp
    ) {
        Button btn = new Button(getContext());
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextSize(12.5f);
        btn.setTextColor(textColor);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(bgHex));
        bg.setCornerRadius(Math.round(16 * density));
        btn.setBackground(bg);
        int ph = Math.round(padHDp * density);
        int pv = Math.round(padVDp * density);
        btn.setPadding(ph, pv, ph, pv);
        btn.setMinHeight(0);
        btn.setMinimumHeight(0);
        btn.setMinWidth(0);
        btn.setMinimumWidth(0);
        return btn;
    }
}
