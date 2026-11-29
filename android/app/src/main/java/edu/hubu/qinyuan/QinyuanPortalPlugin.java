package edu.hubu.qinyuan;

import android.annotation.SuppressLint;
import android.app.Dialog;
import android.graphics.Color;
import android.os.Build;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONTokener;

@CapacitorPlugin(name = "QinyuanPortal")
public class QinyuanPortalPlugin extends Plugin {

    private static final String EXTRACT_JS =
        "(function(){" +
        "var parts=[];" +
        "function collect(w){" +
        "  try{" +
        "    if(w.document&&w.document.documentElement){parts.push(w.document.documentElement.outerHTML);}" +
        "    for(var i=0;i<w.frames.length;i++){collect(w.frames[i]);}" +
        "  }catch(e){}" +
        "}" +
        "collect(window);" +
        "return JSON.stringify({url:location.href,title:document.title,htmlParts:parts});" +
        "})();";

    @SuppressLint("SetJavaScriptEnabled")
    @PluginMethod
    public void openPortal(PluginCall call) {
        String url = call.getString("url", "https://sso.hubu.edu.cn");
        String title = call.getString("title", "智慧琴园");

        getActivity().runOnUiThread(() -> {
            Dialog dialog = new Dialog(getActivity(), android.R.style.Theme_DeviceDefault_Light_NoActionBar_Fullscreen);
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);

            LinearLayout root = new LinearLayout(getActivity());
            root.setOrientation(LinearLayout.VERTICAL);
            root.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));

            // 湖大绿 (#0B7050) 顶部工具栏
            LinearLayout toolbar = new LinearLayout(getActivity());
            toolbar.setOrientation(LinearLayout.HORIZONTAL);
            toolbar.setGravity(Gravity.CENTER_VERTICAL);
            toolbar.setBackgroundColor(Color.parseColor("#0B7050"));
            int padH = dpToPx(10);
            int padV = dpToPx(8);
            toolbar.setPadding(padH, padV, padH, padV);

            Button backBtn = createToolbarButton("返回", "#14FFFFFF");
            Button refreshBtn = createToolbarButton("刷新", "#14FFFFFF");
            Button extractBtn = createToolbarButton("一键提取课表", "#FFFFFF");
            extractBtn.setTextColor(Color.parseColor("#0B7050"));
            Button closeBtn = createToolbarButton("关闭", "#14FFFFFF");

            TextView titleView = new TextView(getActivity());
            titleView.setText(title);
            titleView.setTextColor(Color.WHITE);
            titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            titleView.setSingleLine(true);
            titleView.setPadding(dpToPx(8), 0, dpToPx(8), 0);
            LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
            );
            titleView.setLayoutParams(titleParams);

            toolbar.addView(backBtn);
            toolbar.addView(titleView);
            toolbar.addView(refreshBtn);
            toolbar.addView(extractBtn);
            toolbar.addView(closeBtn);

            ProgressBar progressBar = new ProgressBar(getActivity(), null, android.R.attr.progressBarStyleHorizontal);
            progressBar.setMax(100);
            progressBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dpToPx(3)
            ));

            WebView webView = new WebView(getActivity());
            webView.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
            ));

            WebSettings settings = webView.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(true);
            settings.setSupportZoom(true);
            settings.setBuiltInZoomControls(true);
            settings.setDisplayZoomControls(false);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            }

            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                cookieManager.setAcceptThirdPartyCookies(webView, true);
            }

            webView.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return false;
                }

                @Override
                public void onPageFinished(WebView view, String loadedUrl) {
                    super.onPageFinished(view, loadedUrl);
                    String pageTitle = view.getTitle();
                    if (pageTitle != null && !pageTitle.trim().isEmpty()) {
                        titleView.setText(pageTitle);
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        cookieManager.flush();
                    }
                }
            });

            webView.setWebChromeClient(new WebChromeClient() {
                @Override
                public void onProgressChanged(WebView view, int newProgress) {
                    progressBar.setProgress(newProgress);
                    progressBar.setVisibility(newProgress < 100 ? ProgressBar.VISIBLE : ProgressBar.GONE);
                }
            });

            final boolean[] resolved = {false};

            backBtn.setOnClickListener(v -> {
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    if (!resolved[0]) {
                        resolved[0] = true;
                        JSObject ret = new JSObject();
                        ret.put("closedByUser", true);
                        call.resolve(ret);
                    }
                    dialog.dismiss();
                }
            });

            refreshBtn.setOnClickListener(v -> webView.reload());

            closeBtn.setOnClickListener(v -> {
                if (!resolved[0]) {
                    resolved[0] = true;
                    JSObject ret = new JSObject();
                    ret.put("closedByUser", true);
                    call.resolve(ret);
                }
                dialog.dismiss();
            });

            extractBtn.setOnClickListener(v -> webView.evaluateJavascript(EXTRACT_JS, value -> {
                String decodedPayload = "";
                try {
                    if (value != null && !"null".equals(value)) {
                        Object parsed = new JSONTokener(value).nextValue();
                        decodedPayload = parsed != null ? String.valueOf(parsed) : "";
                    }
                } catch (Exception ignored) {
                    decodedPayload = value != null ? value : "";
                }
                if (!resolved[0]) {
                    resolved[0] = true;
                    JSObject ret = new JSObject();
                    ret.put("extractedPayload", decodedPayload);
                    call.resolve(ret);
                }
                dialog.dismiss();
            }));

            dialog.setOnCancelListener(d -> {
                if (!resolved[0]) {
                    resolved[0] = true;
                    JSObject ret = new JSObject();
                    ret.put("closedByUser", true);
                    call.resolve(ret);
                }
            });

            dialog.setOnDismissListener(d -> webView.destroy());

            root.addView(toolbar);
            root.addView(progressBar);
            root.addView(webView);
            dialog.setContentView(root);
            dialog.show();

            webView.loadUrl(url);
        });
    }

    private Button createToolbarButton(String label, String bgHex) {
        Button btn = new Button(getActivity());
        btn.setText(label);
        btn.setTextColor(Color.WHITE);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        btn.setAllCaps(false);
        btn.setBackgroundColor(Color.parseColor(bgHex));
        int pad = dpToPx(8);
        btn.setPadding(pad, dpToPx(4), pad, dpToPx(4));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dpToPx(34)
        );
        params.setMargins(dpToPx(3), 0, dpToPx(3), 0);
        btn.setLayoutParams(params);
        return btn;
    }

    private int dpToPx(int dp) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            dp,
            getActivity().getResources().getDisplayMetrics()
        ));
    }
}
