package com.samurai.katana;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.Toast;

import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanner;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

import org.json.JSONArray;

import java.io.PrintWriter;
import java.io.StringWriter;

// Plain Activity (no AppCompat) so there is no theme-inheritance problem.
public class MainActivity extends Activity {

    private static final String START_PAGE = "file:///android_asset/start.html";
    private static final String PREF_KEY_IP = "last_pc_ip";
    private static final String PREF_KEY_URL = "last_url";
    private static final String PREF_KEY_CRASH = "last_crash";

    private WebView webView;
    private SharedPreferences prefs;
    private boolean onStartScreen = true;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("SamuraiKatanaPrefs", Context.MODE_PRIVATE);
        installCrashRecorder();

        // If the previous launch crashed, show the error first so it can be reported.
        String crash = prefs.getString(PREF_KEY_CRASH, null);
        if (crash != null) {
            prefs.edit().remove(PREF_KEY_CRASH).commit();
            showError("Previous crash (send this to get it fixed)", crash, true);
        } else {
            startApp();
        }
    }

    private void startApp() {
        try {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            hideSystemUI();

            LinearLayout rootLayout = new LinearLayout(this);
            rootLayout.setOrientation(LinearLayout.VERTICAL);
            rootLayout.setBackgroundColor(Color.parseColor("#090B10"));

            webView = new WebView(this);
            webView.setBackgroundColor(Color.parseColor("#090B10"));
            rootLayout.addView(webView, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT));
            setContentView(rootLayout);

            setupWebView();
            showStartScreen();
        } catch (Throwable t) {
            showError("Startup error", stackTrace(t), false);
        }
    }

    private void setupWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);

        webView.addJavascriptInterface(new HapticBridge(), "AndroidHaptics");
        webView.addJavascriptInterface(new AppBridge(), "AndroidApp");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                // Allow the PC's self-signed certificate on the local Wi-Fi
                handler.proceed();
            }

            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (failingUrl != null && failingUrl.contains("/controller.html")) {
                    Toast.makeText(MainActivity.this,
                            "Can't reach the PC. Is the game running and on the same Wi-Fi?",
                            Toast.LENGTH_LONG).show();
                    showStartScreen();
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                view.loadUrl(url);
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                request.grant(request.getResources());
            }
        });
    }

    private void showStartScreen() {
        onStartScreen = true;
        webView.loadUrl(START_PAGE);
    }

    private void openController(String url) {
        onStartScreen = false;
        prefs.edit().putString(PREF_KEY_URL, url).apply();
        webView.loadUrl(url);
    }

    // ---- bridges exposed to the web pages --------------------------------

    // window.AndroidApp.* is used by the start screen and the controller's home button
    private class AppBridge {
        @JavascriptInterface
        public void scanQr() { runOnUiThread(MainActivity.this::startQrScan); }

        @JavascriptInterface
        public void reconnect() {
            final String url = prefs.getString(PREF_KEY_URL, null);
            if (url != null) runOnUiThread(() -> openController(url));
        }

        @JavascriptInterface
        public void connect(final String ip, final int slot) {
            final String clean = ip == null ? "" : ip.trim();
            if (clean.isEmpty()) return;
            prefs.edit().putString(PREF_KEY_IP, clean).apply();
            final String url = "https://" + clean + ":8443/controller.html?slot=" + slot;
            runOnUiThread(() -> openController(url));
        }

        @JavascriptInterface
        public String lastUrl() { return prefs.getString(PREF_KEY_URL, ""); }

        @JavascriptInterface
        public String lastIp() { return prefs.getString(PREF_KEY_IP, ""); }

        @JavascriptInterface
        public void home() { runOnUiThread(MainActivity.this::showStartScreen); }
    }

    // window.AndroidHaptics.vibrate("[80,30,140]")  pattern = [on, off, on, off, ...] in ms.
    // Full-strength native vibration, works without a prior tap.
    private class HapticBridge {
        @JavascriptInterface
        public void vibrate(String json) {
            try {
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v == null || !v.hasVibrator()) return;
                JSONArray a = new JSONArray(json);
                long[] t = new long[a.length() + 1];   // leading 0 = start immediately
                int[] amp = new int[a.length() + 1];
                for (int i = 0; i < a.length(); i++) {
                    t[i + 1] = Math.max(0, a.optLong(i));
                    amp[i + 1] = (i % 2 == 0) ? 255 : 0;
                }
                if (Build.VERSION.SDK_INT >= 26) {
                    VibrationEffect e = v.hasAmplitudeControl()
                            ? VibrationEffect.createWaveform(t, amp, -1)
                            : VibrationEffect.createWaveform(t, -1);
                    v.vibrate(e);
                } else {
                    v.vibrate(t, -1);
                }
            } catch (Throwable ignored) { }
        }
    }

    // ---- QR scanning (Google code scanner, no camera permission needed) ----

    private void startQrScan() {
        try {
            GmsBarcodeScannerOptions options = new GmsBarcodeScannerOptions.Builder()
                    .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
                    .build();
            GmsBarcodeScanner scanner = GmsBarcodeScanning.getClient(this, options);
            scanner.startScan()
                    .addOnSuccessListener(barcode -> {
                        String url = barcode.getRawValue();
                        if (url != null && url.contains("/controller.html")) {
                            Toast.makeText(this, "Connecting...", Toast.LENGTH_SHORT).show();
                            openController(url);
                        } else {
                            tellStartScreen("That is not a Katana Duel QR code. Scan the one on the PC screen.");
                        }
                    })
                    .addOnFailureListener(e ->
                            tellStartScreen("Scanner unavailable. Use \"Enter PC address instead\"."));
        } catch (Throwable t) {
            tellStartScreen("Scanner unavailable. Use \"Enter PC address instead\".");
        }
    }

    private void tellStartScreen(String message) {
        if (webView == null) return;
        String js = "window.onNativeMessage && window.onNativeMessage(" + JSONObjectQuote(message) + ")";
        webView.evaluateJavascript(js, null);
    }

    private static String JSONObjectQuote(String s) {
        return org.json.JSONObject.quote(s);
    }

    // ---- crash reporting -------------------------------------------------

    private void installCrashRecorder() {
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
            try {
                prefs.edit().putString(PREF_KEY_CRASH, stackTrace(throwable)).commit();
            } catch (Throwable ignored) { }
            if (previous != null) previous.uncaughtException(thread, throwable);
        });
    }

    private static String stackTrace(Throwable t) {
        StringWriter sw = new StringWriter();
        t.printStackTrace(new PrintWriter(sw));
        String s = sw.toString();
        return s.length() > 3000 ? s.substring(0, 3000) : s;
    }

    private void showError(String title, String message, final boolean thenContinue) {
        AlertDialog.Builder b = new AlertDialog.Builder(this);
        b.setTitle(title);
        b.setMessage(message);
        b.setCancelable(false);
        b.setPositiveButton(thenContinue ? "Continue" : "OK", (d, w) -> {
            if (thenContinue) startApp();
        });
        b.show();
    }

    // ---------------------------------------------------------------------

    @Override
    public void onBackPressed() {
        // Back from the controller returns to the connect screen; back there exits.
        if (webView != null && !onStartScreen) {
            showStartScreen();
        } else {
            super.onBackPressed();
        }
    }

    private void hideSystemUI() {
        View decorView = getWindow().getDecorView();
        decorView.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUI();
    }
}
