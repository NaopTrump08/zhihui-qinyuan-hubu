package edu.hubu.qinyuan;

import android.annotation.SuppressLint;
import android.app.Dialog;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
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
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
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

@CapacitorPlugin(name = "QinyuanPortal")
public class QinyuanPortalPlugin extends Plugin {
    private Dialog portalDialog;
    private boolean settled;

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
        "    if (!found && location.hostname && location.hostname.indexOf('jwxt') >= 0) {" +
        "      var candidates = ['/jsxsd/xskb/xskb_list.do', '/jsxsd/xskb/xskb_list.do?xnxq01id='];" +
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

    @SuppressLint("SetJavaScriptEnabled")
    @PluginMethod
    public void openPortal(PluginCall call) {
        String url = call.getString("url", "http://jwxt.hubu.edu.cn/jsxsd/xskb/xskb_list.do");
        String title = call.getString("title", "智慧琴园 · 湖北大学");
        boolean isCourseEntry = call.getBoolean("isCourseEntry", true);
        String targetKeyword = call.getString("targetKeyword", "");

        settled = false;

        getActivity().runOnUiThread(() -> {
            if (portalDialog != null && portalDialog.isShowing()) {
                portalDialog.dismiss();
            }

            portalDialog = new Dialog(getContext(), android.R.style.Theme_DeviceDefault_Light_NoActionBar);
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

            LinearLayout root = new LinearLayout(getContext());
            root.setOrientation(LinearLayout.VERTICAL);
            root.setBackgroundColor(Color.WHITE);

            float density = getContext().getResources().getDisplayMetrics().density;
            int padH = Math.round(12 * density);
            int padV = Math.round(10 * density);

            // 顶部原生操作栏（自动避让挖孔/状态栏）
            LinearLayout toolbar = new LinearLayout(getContext());
            toolbar.setOrientation(LinearLayout.HORIZONTAL);
            toolbar.setGravity(Gravity.CENTER_VERTICAL);
            toolbar.setBackgroundColor(Color.parseColor("#0B7050"));
            toolbar.setPadding(padH, Math.round(28 * density), padH, padV);

            Button closeBtn = createToolbarButton("关闭", "#24FFFFFF", Color.WHITE, density);
            LinearLayout.LayoutParams closeLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            );
            closeLp.setMarginEnd(Math.round(8 * density));
            toolbar.addView(closeBtn, closeLp);

            TextView titleView = new TextView(getContext());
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

            Button extractBtn = createToolbarButton("一键提取课表", "#FFFFFF", Color.parseColor("#0B7050"), density);
            extractBtn.setVisibility(isCourseEntry ? View.VISIBLE : View.GONE);
            toolbar.addView(extractBtn);

            ProgressBar progressBar = new ProgressBar(
                getContext(),
                null,
                android.R.attr.progressBarStyleHorizontal
            );
            progressBar.setMax(100);
            progressBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Math.round(3 * density)
            ));

            WebView webView = new WebView(getContext());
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

            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            cookieManager.setAcceptThirdPartyCookies(webView, true);

            WebSettings ws = webView.getSettings();
            ws.setJavaScriptEnabled(true);
            ws.setDomStorageEnabled(true);
            ws.setDatabaseEnabled(true);
            ws.setSupportZoom(true);
            ws.setBuiltInZoomControls(true);
            ws.setDisplayZoomControls(false);
            ws.setUseWideViewPort(true);
            ws.setLoadWithOverviewMode(true);
            ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

            final Handler mainHandler = new Handler(Looper.getMainLooper());
            webView.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void onExtractResult(String payloadJson, boolean foundTable, String currentHref) {
                    mainHandler.post(() -> {
                        extractBtn.setEnabled(true);
                        extractBtn.setText("一键提取课表");

                        if (foundTable && payloadJson != null && !payloadJson.isEmpty()) {
                            if (!settled) {
                                settled = true;
                                CookieManager.getInstance().flush();
                                JSObject ret = new JSObject();
                                ret.put("extractedPayload", payloadJson);
                                portalDialog.dismiss();
                                call.resolve(ret);
                            }
                            return;
                        }

                        // 未在当前页面直接找到课表表格时，不关窗报错，而是给出清晰提示并尝试智能跳转
                        if (currentHref != null && currentHref.contains("jwxt.hubu.edu.cn") && !currentHref.contains("xskb_list.do")) {
                            Toast.makeText(getContext(), "未在当前子页检测到课表，正跳转个人课表查询页…", Toast.LENGTH_SHORT).show();
                            webView.loadUrl("http://jwxt.hubu.edu.cn/jsxsd/xskb/xskb_list.do");
                        } else if (currentHref != null && (currentHref.contains("auth.hubu.edu.cn") || currentHref.contains("one.hubu.edu.cn"))) {
                            Toast.makeText(getContext(), "请先完成统一身份认证登录，再进入教务个人课表页面点击提取", Toast.LENGTH_LONG).show();
                        } else {
                            Toast.makeText(getContext(), "当前页面暂未加载出课表表格，请确认已打开「个人课表查询」列表", Toast.LENGTH_LONG).show();
                        }
                    });
                }
            }, "HubuPortalBridge");

            webView.setWebChromeClient(new WebChromeClient() {
                @Override
                public void onProgressChanged(WebView view, int newProgress) {
                    progressBar.setProgress(newProgress);
                    progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
                }
            });

            webView.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return false;
                }

                @Override
                public void onPageFinished(WebView view, String loadedUrl) {
                    super.onPageFinished(view, loadedUrl);
                    CookieManager.getInstance().flush();
                    String pageTitle = view.getTitle();
                    if (pageTitle != null && !pageTitle.trim().isEmpty()) {
                        titleView.setText(pageTitle.trim());
                    }
                    if (loadedUrl != null && (loadedUrl.contains("jwxt.hubu.edu.cn") || loadedUrl.contains("xskb"))) {
                        extractBtn.setVisibility(View.VISIBLE);
                    }
                    if (targetKeyword != null && !targetKeyword.isEmpty()) {
                        String kwEscaped = targetKeyword.replace("'", "");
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

            closeBtn.setOnClickListener(v -> {
                if (webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                if (!settled) {
                    settled = true;
                    JSObject ret = new JSObject();
                    ret.put("closedByUser", true);
                    call.resolve(ret);
                }
                portalDialog.dismiss();
            });

            closeBtn.setOnLongClickListener(v -> {
                if (!settled) {
                    settled = true;
                    JSObject ret = new JSObject();
                    ret.put("closedByUser", true);
                    call.resolve(ret);
                }
                portalDialog.dismiss();
                return true;
            });

            extractBtn.setOnClickListener(v -> {
                extractBtn.setEnabled(false);
                extractBtn.setText("正在提取…");
                webView.evaluateJavascript(EXTRACT_JS, null);
            });

            portalDialog.setOnDismissListener(d -> {
                webView.destroy();
                if (!settled) {
                    settled = true;
                    JSObject ret = new JSObject();
                    ret.put("closedByUser", true);
                    call.resolve(ret);
                }
            });

            root.addView(toolbar);
            root.addView(progressBar);
            root.addView(webView);
            portalDialog.setContentView(root);
            portalDialog.show();
            webView.loadUrl(url);
        });
    }

    private Button createToolbarButton(String label, String bgHex, int textColor, float density) {
        Button btn = new Button(getContext());
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextSize(12.5f);
        btn.setTextColor(textColor);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(bgHex));
        bg.setCornerRadius(Math.round(16 * density));
        btn.setBackground(bg);
        int ph = Math.round(12 * density);
        int pv = Math.round(5 * density);
        btn.setPadding(ph, pv, ph, pv);
        btn.setMinHeight(0);
        btn.setMinimumHeight(0);
        return btn;
    }
}
