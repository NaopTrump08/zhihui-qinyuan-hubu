package edu.hubu.qinyuan;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private float safeTopDp = 0f;
    private float safeBottomDp = 0f;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(QinyuanPortalPlugin.class);
        registerPlugin(IslandReminderPlugin.class);
        registerPlugin(ScheduleWidgetPlugin.class);
        super.onCreate(savedInstanceState);
        configureEdgeToEdge();
        configureBackNavigation();
    }

    private void configureBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    WebView webView = getBridge().getWebView();
                    webView.evaluateJavascript(
                        "(function(){try{return window.__qinyuanHandleBack?window.__qinyuanHandleBack():'exit';}catch(e){return 'exit';}})()",
                        value -> {
                            if ("\"exit\"".equals(value) || "exit".equals(value)) {
                                moveTaskToBack(true);
                            }
                        }
                    );
                } else {
                    moveTaskToBack(true);
                }
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        pushSafeInsetsToWebView();
        IslandReminderPlugin.resumePendingApkInstall(this);
    }

    private void configureEdgeToEdge() {
        Window window = getWindow();
        if (window == null) {
            return;
        }
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }

        View decorView = window.getDecorView();
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(true);
            controller.setAppearanceLightNavigationBars(true);
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new SafeInsetsBridge(), "HubuSafeInsets");
            ViewCompat.setOnApplyWindowInsetsListener(decorView, (v, insets) -> {
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                float density = getResources().getDisplayMetrics().density;
                if (density <= 0f) {
                    density = 1f;
                }
                safeTopDp = bars.top / density;
                safeBottomDp = bars.bottom / density;
                pushSafeInsetsToWebView();
                return insets;
            });
            ViewCompat.requestApplyInsets(decorView);
            webView.postDelayed(this::pushSafeInsetsToWebView, 450);
            webView.postDelayed(this::pushSafeInsetsToWebView, 1200);
        }
    }

    private void pushSafeInsetsToWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        WebView webView = getBridge().getWebView();
        final String js = String.format(
            java.util.Locale.US,
            "(function(){var r=document.documentElement;if(!r)return;r.style.setProperty('--safe-top','%.1fpx');r.style.setProperty('--safe-bottom','%.1fpx');})();",
            safeTopDp,
            safeBottomDp
        );
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private class SafeInsetsBridge {
        @JavascriptInterface
        public String getInsetsJson() {
            return String.format(
                java.util.Locale.US,
                "{\"top\":%.1f,\"bottom\":%.1f}",
                safeTopDp,
                safeBottomDp
            );
        }
    }
}
