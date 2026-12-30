package site.dosispices.inventory;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;

import java.io.OutputStream;
import java.io.IOException;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

public final class InventoryActivity extends Activity {
    private static final String ORIGIN = "https://inventory.dosispices.site";
    private static final String HOME = ORIGIN + "/dashboard/";
    private static final int SAVE_CSV = 101;
    private WebView web;
    private LinearLayout status;
    private TextView message;
    private Button retry;
    private ProgressBar spinner;
    private byte[] pendingFile;
    private boolean failed;
    private WebMessagePort feedbackPort, exportPort;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        web = new WebView(this);
        root.addView(web);
        status = new LinearLayout(this);
        status.setGravity(Gravity.CENTER);
        status.setOrientation(LinearLayout.VERTICAL);
        status.setPadding(64, 32, 64, 32);
        spinner = new ProgressBar(this);
        message = new TextView(this);
        message.setGravity(Gravity.CENTER);
        message.setTextSize(18);
        message.setPadding(0, 36, 0, 36);
        retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setOnClickListener(v -> load());
        status.addView(spinner);
        status.addView(message);
        status.addView(retry);
        root.addView(status);
        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " DosiInventory/1");
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return null;
                if (HOME.equals(r.getUrl().toString()) && "GET".equals(r.getMethod())) {
                    try {
                        return new WebResourceResponse("text/html", "UTF-8", getAssets().open("dashboard.html"));
                    } catch (IOException missingDashboard) {
                        // Never fall back to a different dashboard from the server.
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", null,
                        new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !r.isForMainFrame() || !HOME.equals(r.getUrl().toString());
            }
            @Override public void onPageStarted(WebView v, String url, Bitmap icon) {
                closePorts();
                if (!HOME.equals(url)) {
                    v.stopLoading();
                    showError();
                }
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) showError();
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse response) {
                if (r.isForMainFrame()) showError();
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (failed || !HOME.equals(url) || !HOME.equals(v.getUrl())) return;
                if (exportPort == null) {
                    feedbackPort = connect("DosiFeedback", false);
                    exportPort = connect("DosiExport", true);
                }
                status.setVisibility(View.GONE);
                web.setVisibility(View.VISIBLE);
            }
        });
        load();
    }

    // Transfer only to the dashboard's main frame. A navigation retires both channels.
    private WebMessagePort connect(String name, boolean export) {
        WebMessagePort[] pair = web.createWebMessageChannel();
        pair[0].setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage msg) {
                if (pair[0] != (export ? exportPort : feedbackPort) || failed || !HOME.equals(web.getUrl())) return;
                String value = msg.getData();
                if (value == null) return;
                if (export) chooseFile(value);
                else if ("step".equals(value))
                    web.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
                else if ("saved".equals(value))
                    web.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY);
            }
        });
        web.postWebMessage(new WebMessage(name, new WebMessagePort[]{pair[1]}), Uri.parse(ORIGIN));
        return pair[0];
    }

    private void closePorts() {
        if (feedbackPort != null) feedbackPort.close();
        if (exportPort != null) exportPort.close();
        feedbackPort = exportPort = null;
    }

    private void load() {
        failed = false;
        status.setVisibility(View.VISIBLE);
        web.setVisibility(View.INVISIBLE);
        spinner.setVisibility(View.VISIBLE);
        message.setText(R.string.opening);
        retry.setVisibility(View.GONE);
        web.loadUrl(HOME);
    }

    private void showError() {
        failed = true;
        web.setVisibility(View.INVISIBLE);
        status.setVisibility(View.VISIBLE);
        spinner.setVisibility(View.GONE);
        message.setText(R.string.unavailable);
        retry.setVisibility(View.VISIBLE);
    }

    // Only a CSV payload is accepted. Android handles file location and permission.
    private void chooseFile(String payload) {
        if (pendingFile != null) return;
        int split = payload.indexOf('\n');
        if (split < 1 || split > 100 || payload.length() > 8 * 1024 * 1024 ||
                !payload.substring(0, split).matches("[a-z0-9-]+\\.csv")) {
            toast(R.string.failed_export);
            return;
        }
        pendingFile = payload.substring(split + 1).getBytes(StandardCharsets.UTF_8);
        try {
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("text/csv")
                    .putExtra(Intent.EXTRA_TITLE, payload.substring(0, split)), SAVE_CSV);
        } catch (android.content.ActivityNotFoundException e) {
            pendingFile = null;
            toast(R.string.failed_export);
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != SAVE_CSV) return;
        byte[] bytes = pendingFile;
        pendingFile = null;
        if (result != RESULT_OK) return;
        Uri uri = data == null ? null : data.getData();
        if (bytes == null || uri == null || !"content".equals(uri.getScheme())) {
            toast(R.string.failed_export);
            return;
        }
        new Thread(() -> {
            try (OutputStream file = getContentResolver().openOutputStream(uri, "wt")) {
                if (file == null) throw new java.io.IOException();
                file.write(bytes);
            } catch (java.io.IOException | RuntimeException e) {
                runOnUiThread(() -> toast(R.string.failed_export));
                return;
            }
            runOnUiThread(() -> toast(R.string.saved));
        }).start();
    }

    private void toast(int text) { Toast.makeText(this, text, Toast.LENGTH_SHORT).show(); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() {
        closePorts();
        ((FrameLayout)web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
