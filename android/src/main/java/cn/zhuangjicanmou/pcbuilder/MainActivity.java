package cn.zhuangjicanmou.pcbuilder;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.Menu;
import android.view.MenuItem;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;

public class MainActivity extends Activity {
    private static final String PREFS = "rempcb";
    private static final String KEY_URL = "server_url";
    private static final String DEFAULT_URL = "http://10.122.176.60:4173/";
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#f4f8ff"));
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith("rempcb://")) {
                    showServerDialog();
                    return true;
                }
                if (url.startsWith("http://") || url.startsWith("https://")) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showErrorPage(view);
            }
        });
        setContentView(webView);
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        String saved = sp.getString(KEY_URL, "");
        if (saved == null || saved.isEmpty()) {
            showServerDialog();
        } else {
            webView.loadUrl(saved);
        }
    }

    private void showErrorPage(WebView view) {
        String html = "<!doctype html><html><head><meta charset=utf-8>"
            + "<meta name=viewport content=\"width=device-width,initial-scale=1\">"
            + "<style>body{margin:0;font-family:system-ui,sans-serif;background:#f4f8ff;color:#16233d;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}"
            + ".card{background:#fff;border-radius:20px;padding:28px 22px;box-shadow:0 12px 32px rgba(37,99,235,.12);max-width:380px;text-align:center}"
            + "h1{font-size:20px;margin:0 0 12px}p{font-size:14px;color:#5a6b88;line-height:1.7;margin:0 0 16px}"
            + "a{display:inline-block;background:linear-gradient(135deg,#2563eb,#60a5fa);color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-size:15px;font-weight:600}</style></head>"
            + "<body><div class=card><h1>Rem装机参谋</h1><p>暂时连不上电脑端服务。请确认电脑上的 Rem装机参谋 已打开，且手机和电脑在同一个 Wi-Fi 下。</p>"
            + "<a href=\"rempcb://settings\">设置电脑地址</a></div></body></html>";
        view.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    private void showServerDialog() {
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("http://电脑IP:4173");
        input.setText(sp.getString(KEY_URL, DEFAULT_URL));
        new AlertDialog.Builder(this)
            .setTitle("连接电脑端")
            .setMessage("输入电脑端 Rem装机参谋 显示的局域网地址（配置与行情页可看到）")
            .setView(input)
            .setPositiveButton("连接", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    String u = input.getText().toString().trim();
                    if (!u.startsWith("http")) u = "http://" + u;
                    if (!u.endsWith("/")) u = u + "/";
                    sp.edit().putString(KEY_URL, u).apply();
                    webView.loadUrl(u);
                }
            })
            .setNegativeButton("取消", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    if (webView.getUrl() == null) finish();
                }
            })
            .setCancelable(false)
            .show();
    }

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        menu.add(Menu.NONE, 1, 1, "设置电脑地址");
        menu.add(Menu.NONE, 2, 2, "刷新");
        return true;
    }

    @Override
    public boolean onOptionsItemSelected(MenuItem item) {
        if (item.getItemId() == 1) {
            showServerDialog();
            return true;
        }
        if (item.getItemId() == 2) {
            if (webView.getUrl() != null) webView.reload();
            return true;
        }
        return super.onOptionsItemSelected(item);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}
