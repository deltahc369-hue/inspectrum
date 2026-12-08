package id.inspectrum.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;

public class MainActivity extends Activity {

    private static final int BG = 0xFF17181B;
    private static final int BAR = 0xFF202226;
    private static final int PANEL = 0xFF141518;
    private static final int TEXT = 0xFFE6E8EC;
    private static final int MUTED = 0xFF9AA0AA;
    private static final int ACCENT = 0xFF4C8DFF;
    private static final int FIELD = 0xFF2A2D33;
    private static final String START_URL = "https://inspect.local/";
    private static final String DESKTOP_UA =
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 " +
            "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

    private WebView web;
    private EditText urlBar;
    private EditText consoleInput;
    private TextView status;
    private TextView inspectButton;
    private TextView fullscreenButton;
    private TextView panelContent;
    private ScrollView panelScroll;
    private LinearLayout toolbar;
    private LinearLayout panel;
    private LinearLayout consoleRow;
    private LinearLayout searchRow;
    private EditText findInput;
    private ProgressBar progress;
    private TextView tabDom;
    private TextView tabConsole;
    private TextView tabNetwork;
    private TextView tabStorage;

    private volatile boolean panelOpen;
    private volatile String activeTab = "dom";
    private boolean panelFullscreen;
    private boolean pickerOn;
    private boolean desktopMode;
    private String defaultUserAgent = "";

    private final List<String> consoleLines = new ArrayList<String>();
    private final List<String> networkLines = new ArrayList<String>();
    private final List<FindItem> findItems = new ArrayList<FindItem>();
    private String findQuery = "";
    private boolean findActive;
    private int findIndex;
    private long lastNetworkUi;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);

        buildUi();
        configureWebView();

        if (savedInstanceState != null && web.restoreState(savedInstanceState) != null) {
            urlBar.setText(web.getUrl() == null ? "" : web.getUrl());
        } else {
            loadStartPage();
        }
    }

    /* ---------------------------------------------------------------- */
    /* UI                                                               */
    /* ---------------------------------------------------------------- */

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BG);

        toolbar = new LinearLayout(this);
        toolbar.setOrientation(LinearLayout.HORIZONTAL);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(2), dp(2), dp(2), dp(2));
        toolbar.setBackgroundColor(BAR);

        toolbar.addView(toolButton("\u2039", "Kembali", new View.OnClickListener() {
            @Override public void onClick(View view) { goBack(); }
        }));
        toolbar.addView(toolButton("\u203a", "Maju", new View.OnClickListener() {
            @Override public void onClick(View view) { goForward(); }
        }));
        toolbar.addView(toolButton("\u27f3", "Muat ulang", new View.OnClickListener() {
            @Override public void onClick(View view) { reloadPage(); }
        }));

        urlBar = new EditText(this);
        urlBar.setSingleLine(true);
        urlBar.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        urlBar.setTextColor(TEXT);
        urlBar.setHintTextColor(MUTED);
        urlBar.setHint("Ketik URL atau kata kunci");
        urlBar.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        urlBar.setImeOptions(EditorInfo.IME_ACTION_GO);
        urlBar.setBackground(rounded(FIELD, 8));
        urlBar.setPadding(dp(10), 0, dp(10), 0);
        urlBar.setSelectAllOnFocus(true);
        urlBar.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override public boolean onEditorAction(TextView view, int actionId, KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_GO ||
                        (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER)) {
                    openUrlFromBar();
                    return true;
                }
                return false;
            }
        });
        LinearLayout.LayoutParams urlParams = new LinearLayout.LayoutParams(0, dp(38), 1f);
        urlParams.setMargins(dp(2), 0, dp(2), 0);
        toolbar.addView(urlBar, urlParams);

        toolbar.addView(toolButton("GO", "Buka alamat", new View.OnClickListener() {
            @Override public void onClick(View view) { openUrlFromBar(); }
        }));

        inspectButton = toolButton("INSPECT", "Buka panel inspeksi", new View.OnClickListener() {
            @Override public void onClick(View view) { toggleInspect(); }
        });
        inspectButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9);
        inspectButton.setMinWidth(dp(62));
        inspectButton.setTextColor(ACCENT);
        inspectButton.setBackground(rounded(0x224C8DFF, 6));
        toolbar.addView(inspectButton);

        TextView menuButton = toolButton("\u22ee", "Menu", null);
        menuButton.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View view) { showMenu(view); }
        });
        toolbar.addView(menuButton);

        root.addView(toolbar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgress(0);
        progress.setVisibility(View.GONE);
        progress.setProgressTintList(ColorStateList.valueOf(ACCENT));
        root.addView(progress, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(2)));

        status = text("Siap", 10, MUTED);
        status.setSingleLine(true);
        status.setEllipsize(TextUtils.TruncateAt.END);
        status.setPadding(dp(8), dp(3), dp(8), dp(3));
        status.setBackgroundColor(PANEL);
        root.addView(status, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        root.addView(web, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setBackgroundColor(PANEL);
        panel.setVisibility(View.GONE);

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(4), dp(3), dp(4), dp(3));
        header.setBackgroundColor(BAR);

        tabDom = tabButton("DOM", "dom");
        tabConsole = tabButton("CONSOLE", "console");
        tabNetwork = tabButton("NETWORK", "network");
        tabStorage = tabButton("STORAGE", "storage");
        header.addView(tabDom);
        header.addView(tabConsole);
        header.addView(tabNetwork);
        header.addView(tabStorage);

        View spacer = new View(this);
        header.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));

        header.addView(headerButton("\u2316", "Pilih elemen di halaman", new View.OnClickListener() {
            @Override public void onClick(View view) { pickFromPanel(); }
        }));
        fullscreenButton = headerButton("\u26f6", "Layar penuh", new View.OnClickListener() {
            @Override public void onClick(View view) { setFullscreen(!panelFullscreen); }
        });
        header.addView(fullscreenButton);
        header.addView(headerButton("\u21bb", "Muat ulang tab", new View.OnClickListener() {
            @Override public void onClick(View view) { refreshTab(); }
        }));
        header.addView(headerButton("\u2715", "Tutup panel", new View.OnClickListener() {
            @Override public void onClick(View view) { closePanel(); }
        }));
        panel.addView(header, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        searchRow = new LinearLayout(this);
        searchRow.setOrientation(LinearLayout.HORIZONTAL);
        searchRow.setGravity(Gravity.CENTER_VERTICAL);
        searchRow.setPadding(dp(4), dp(3), dp(4), dp(3));
        searchRow.setBackgroundColor(PANEL);
        searchRow.setVisibility(View.GONE);

        findInput = new EditText(this);
        findInput.setSingleLine(true);
        findInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        findInput.setTextColor(TEXT);
        findInput.setHintTextColor(MUTED);
        findInput.setHint("Cari tag, #id, .class, atau teks\u2026");
        findInput.setInputType(InputType.TYPE_CLASS_TEXT);
        findInput.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        findInput.setBackground(rounded(FIELD, 8));
        findInput.setPadding(dp(10), 0, dp(10), 0);
        findInput.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override public boolean onEditorAction(TextView view, int actionId, KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_SEARCH ||
                        (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER)) {
                    runFindFromInput();
                    return true;
                }
                return false;
            }
        });
        LinearLayout.LayoutParams findParams = new LinearLayout.LayoutParams(0, dp(36), 1f);
        findParams.setMargins(0, 0, dp(4), 0);
        searchRow.addView(findInput, findParams);

        TextView findButton = toolButton("Cari", "Cari elemen", new View.OnClickListener() {
            @Override public void onClick(View view) { runFindFromInput(); }
        });
        findButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        findButton.setTextColor(Color.WHITE);
        findButton.setBackground(rounded(ACCENT, 6));
        searchRow.addView(findButton);

        TextView nextButton = toolButton("Lanjut", "Hasil berikutnya", new View.OnClickListener() {
            @Override public void onClick(View view) { nextFind(); }
        });
        nextButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        nextButton.setTextColor(TEXT);
        nextButton.setBackground(rounded(FIELD, 6));
        searchRow.addView(nextButton);

        TextView clearButton = toolButton("Bersih", "Bersihkan pencarian", new View.OnClickListener() {
            @Override public void onClick(View view) { clearFind(); }
        });
        clearButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        clearButton.setTextColor(MUTED);
        searchRow.addView(clearButton);

        panel.addView(searchRow, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        panelContent = text("", 11, TEXT);
        panelContent.setTypeface(Typeface.MONOSPACE);
        panelContent.setTextIsSelectable(true);
        panelContent.setPadding(dp(8), dp(8), dp(8), dp(8));
        panelContent.setLineSpacing(dp(1), 1f);

        HorizontalScrollView horizontal = new HorizontalScrollView(this);
        horizontal.setFillViewport(true);
        horizontal.addView(panelContent, new HorizontalScrollView.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        panelScroll = new ScrollView(this);
        panelScroll.addView(horizontal, new ScrollView.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        panel.addView(panelScroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        consoleRow = new LinearLayout(this);
        consoleRow.setOrientation(LinearLayout.HORIZONTAL);
        consoleRow.setGravity(Gravity.CENTER_VERTICAL);
        consoleRow.setPadding(dp(4), dp(4), dp(4), dp(4));
        consoleRow.setBackgroundColor(BAR);
        consoleRow.setVisibility(View.GONE);

        consoleInput = new EditText(this);
        consoleInput.setSingleLine(true);
        consoleInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        consoleInput.setTextColor(TEXT);
        consoleInput.setHintTextColor(MUTED);
        consoleInput.setHint("console.log('halo')");
        consoleInput.setInputType(InputType.TYPE_CLASS_TEXT);
        consoleInput.setImeOptions(EditorInfo.IME_ACTION_SEND);
        consoleInput.setBackground(rounded(FIELD, 8));
        consoleInput.setPadding(dp(10), 0, dp(10), 0);
        consoleInput.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override public boolean onEditorAction(TextView view, int actionId, KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_SEND ||
                        (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER)) {
                    runConsoleInput();
                    return true;
                }
                return false;
            }
        });
        LinearLayout.LayoutParams inputParams = new LinearLayout.LayoutParams(0, dp(38), 1f);
        inputParams.setMargins(0, 0, dp(4), 0);
        consoleRow.addView(consoleInput, inputParams);

        TextView runButton = toolButton("Jalankan", "Jalankan ekspresi", new View.OnClickListener() {
            @Override public void onClick(View view) { runConsoleInput(); }
        });
        runButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        runButton.setTextColor(Color.WHITE);
        runButton.setBackground(rounded(ACCENT, 6));
        consoleRow.addView(runButton, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(38)));
        panel.addView(consoleRow, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        root.addView(panel, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0));

        setContentView(root);
        selectTab("dom");
    }

    private TextView text(String value, int sizeSp, int color) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp);
        view.setTextColor(color);
        return view;
    }

    private TextView toolButton(String label, String description, View.OnClickListener listener) {
        TextView view = new TextView(this);
        view.setText(label);
        view.setTextColor(TEXT);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        view.setGravity(Gravity.CENTER);
        view.setMinWidth(dp(38));
        view.setPadding(dp(6), dp(4), dp(6), dp(4));
        view.setContentDescription(description);
        view.setBackground(rounded(0x00000000, 6));
        view.setClickable(true);
        view.setFocusable(true);
        if (listener != null) view.setOnClickListener(listener);
        return view;
    }

    private TextView tabButton(String label, final String id) {
        TextView view = text(label, 9, MUTED);
        view.setGravity(Gravity.CENTER);
        view.setPadding(dp(5), dp(6), dp(5), dp(6));
        view.setBackground(rounded(0x00000000, 6));
        view.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { selectTab(id); }
        });
        return view;
    }

    private TextView headerButton(String label, String description, View.OnClickListener listener) {
        TextView view = text(label, 15, TEXT);
        view.setGravity(Gravity.CENTER);
        view.setMinWidth(dp(32));
        view.setPadding(dp(4), dp(4), dp(4), dp(4));
        view.setContentDescription(description);
        view.setBackground(rounded(0x00000000, 6));
        view.setClickable(true);
        view.setFocusable(true);
        view.setOnClickListener(listener);
        return view;
    }

    private GradientDrawable rounded(int color, int radiusDp) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(radiusDp));
        return drawable;
    }

    private int dp(float value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    /* ---------------------------------------------------------------- */
    /* WebView                                                          */
    /* ---------------------------------------------------------------- */

    private void configureWebView() {
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        defaultUserAgent = settings.getUserAgentString();

        WebView.setWebContentsDebuggingEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new JsBridge(), "InspectBrowser");
        web.setDownloadListener(new DownloadListener() {
            @Override public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                                  String mimeType, long contentLength) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception error) {
                    toast("Tidak bisa membuka unduhan");
                }
            }
        });

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri == null ? null : uri.getScheme();
                if ("http".equals(scheme) || "https".equals(scheme) || "file".equals(scheme)) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                progress.setVisibility(View.VISIBLE);
                progress.setProgress(0);
                pickerOn = false;
                resetFindState();
                if (url != null && !isStartUrl(url)) {
                    urlBar.setText(url);
                } else {
                    urlBar.setText("");
                }
                status.setText("Memuat " + shorten(url, 90));
                synchronized (networkLines) {
                    if (networkLines.size() > 0) networkLines.add("");
                    networkLines.add("\u2500\u2500 " + shorten(url, 120) + " \u2500\u2500");
                }
            }

            @Override public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
                String title = view.getTitle();
                status.setText(title == null || title.length() == 0 ? "Selesai" : title);
                if (url != null && !isStartUrl(url) && urlBar.getText().length() == 0) {
                    urlBar.setText(url);
                }
                view.evaluateJavascript("(function(){var n=document.querySelectorAll('a[target=\"_blank\"],form[target=\"_blank\"]');" +
                        "for(var i=0;i<n.length;i++)n[i].target='_self';})()", null);
                if (panelOpen) {
                    if ("dom".equals(activeTab) || "storage".equals(activeTab)) {
                        refreshTab();
                    } else if ("network".equals(activeTab)) {
                        renderNetwork();
                    }
                }
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    progress.setVisibility(View.GONE);
                    status.setText("Gagal memuat halaman");
                    toast("Gagal memuat: " + String.valueOf(error.getDescription()));
                }
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                try {
                    Uri uri = request.getUrl();
                    String scheme = uri == null ? null : uri.getScheme();
                    if ("http".equals(scheme) || "https".equals(scheme)) {
                        String method = request.getMethod();
                        if (method == null) method = "GET";
                        String line = method + "  " + uri.toString();
                        synchronized (networkLines) {
                            if (networkLines.size() < 400) networkLines.add(line);
                        }
                        if (panelOpen && "network".equals(activeTab)) {
                            long now = System.currentTimeMillis();
                            if (now - lastNetworkUi > 700) {
                                lastNetworkUi = now;
                                runOnUiThread(new Runnable() {
                                    @Override public void run() {
                                        if (panelOpen && "network".equals(activeTab)) renderNetwork();
                                    }
                                });
                            }
                        }
                    }
                } catch (Exception ignored) {
                }
                return null;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress >= 100) {
                    progress.setVisibility(View.GONE);
                } else {
                    progress.setVisibility(View.VISIBLE);
                    progress.setProgress(newProgress);
                }
            }

            @Override public boolean onConsoleMessage(ConsoleMessage message) {
                if (message == null) return false;
                String level;
                switch (message.messageLevel()) {
                    case ERROR: level = "ERROR"; break;
                    case WARNING: level = "WARN"; break;
                    case DEBUG: level = "DEBUG"; break;
                    case TIP: level = "TIP"; break;
                    default: level = "LOG"; break;
                }
                String source = message.sourceId() == null ? "" : shorten(message.sourceId(), 60);
                String line = "[" + level + "] " + message.message();
                if (source.length() > 0) {
                    line += "  (" + source + ":" + message.lineNumber() + ")";
                }
                addConsole(line);
                return true;
            }
        });
    }

    /* ---------------------------------------------------------------- */
    /* Navigation                                                       */
    /* ---------------------------------------------------------------- */

    private void loadStartPage() {
        String html = readAsset("start.html");
        web.loadDataWithBaseURL(START_URL, html, "text/html", "UTF-8", null);
        urlBar.setText("");
        status.setText("Halaman awal \u00b7 ketik URL atau kata kunci");
    }

    private void openUrlFromBar() {
        String url = normalizeUrl(urlBar.getText().toString());
        if (url == null) return;
        hideKeyboard();
        urlBar.clearFocus();
        web.requestFocus();
        web.loadUrl(url);
    }

    private String normalizeUrl(String raw) {
        if (raw == null) return null;
        String value = raw.trim();
        if (value.length() == 0) return null;
        String lower = value.toLowerCase(Locale.US);
        if (lower.startsWith("http://") || lower.startsWith("https://") ||
                lower.startsWith("file://") || lower.startsWith("about:") ||
                lower.startsWith("data:")) {
            return value;
        }
        if (lower.startsWith("localhost") || value.matches("^[^\\s/]+:\\d+(/.*)?$")) {
            return "http://" + value;
        }
        if (value.indexOf(' ') < 0 && value.indexOf('.') >= 0) {
            return "https://" + value;
        }
        return "https://www.google.com/search?q=" + Uri.encode(value);
    }

    private boolean isStartUrl(String url) {
        return url != null && (url.startsWith(START_URL) || url.startsWith("data:text/html") ||
                url.equals("about:blank"));
    }

    private void goBack() {
        if (web.canGoBack()) web.goBack();
        else toast("Tidak ada halaman sebelumnya");
    }

    private void goForward() {
        if (web.canGoForward()) web.goForward();
        else toast("Tidak ada halaman berikutnya");
    }

    private void reloadPage() {
        if (web.getUrl() == null || isStartUrl(web.getUrl())) loadStartPage();
        else web.reload();
    }

    private void hideKeyboard() {
        InputMethodManager manager = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (manager != null) {
            View focus = getCurrentFocus();
            if (focus != null) manager.hideSoftInputFromWindow(focus.getWindowToken(), 0);
            else manager.hideSoftInputFromWindow(urlBar.getWindowToken(), 0);
        }
    }

    /* ---------------------------------------------------------------- */
    /* Inspector panel                                                  */
    /* ---------------------------------------------------------------- */

    private void toggleInspect() {
        if (!panelOpen) {
            openPanel();
            startPicker();
        } else if (pickerOn) {
            stopPicker();
        } else {
            startPicker();
        }
    }

    private void openPanel() {
        panelOpen = true;
        panel.setVisibility(View.VISIBLE);
        applyPanelLayout();
        inspectButton.setBackground(rounded(ACCENT, 6));
        inspectButton.setTextColor(Color.WHITE);
        selectTab(activeTab);
    }

    private void closePanel() {
        if (pickerOn) stopPicker();
        if (panelFullscreen) {
            panelFullscreen = false;
            applyPanelLayout();
        }
        panelOpen = false;
        panel.setVisibility(View.GONE);
        inspectButton.setBackground(rounded(0x224C8DFF, 6));
        inspectButton.setTextColor(ACCENT);
    }

    private void setFullscreen(boolean fullscreen) {
        if (panelFullscreen == fullscreen) return;
        panelFullscreen = fullscreen;
        applyPanelLayout();
        toast(fullscreen ? "Layar penuh \u00b7 tekan \u26f6 atau Back untuk keluar"
                : "Panel inspeksi normal");
    }

    private void applyPanelLayout() {
        if (panel == null) return;
        LinearLayout.LayoutParams params = (LinearLayout.LayoutParams) panel.getLayoutParams();
        if (panelFullscreen) {
            toolbar.setVisibility(View.GONE);
            progress.setVisibility(View.GONE);
            status.setVisibility(View.GONE);
            web.setVisibility(View.GONE);
            params.height = 0;
            params.weight = 1f;
            fullscreenButton.setContentDescription("Keluar layar penuh");
        } else {
            toolbar.setVisibility(View.VISIBLE);
            status.setVisibility(View.VISIBLE);
            web.setVisibility(View.VISIBLE);
            params.height = (int) (getResources().getDisplayMetrics().heightPixels * 0.46f);
            params.weight = 0f;
            fullscreenButton.setContentDescription("Layar penuh");
        }
        panel.setLayoutParams(params);
        applySystemUi(panelFullscreen);
    }

    @SuppressWarnings("deprecation")
    private void applySystemUi(boolean fullscreen) {
        View decor = getWindow().getDecorView();
        if (fullscreen) {
            decor.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        } else {
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }

    private void pickFromPanel() {
        if (panelFullscreen) setFullscreen(false);
        web.postDelayed(new Runnable() {
            @Override public void run() {
                if (panelOpen) startPicker();
            }
        }, 180);
    }

    private void selectTab(String tab) {
        activeTab = tab;
        TextView[] tabs = {tabDom, tabConsole, tabNetwork, tabStorage};
        String[] ids = {"dom", "console", "network", "storage"};
        for (int i = 0; i < tabs.length; i++) {
            if (tabs[i] == null) continue;
            boolean active = ids[i].equals(tab);
            tabs[i].setTextColor(active ? Color.WHITE : MUTED);
            tabs[i].setBackground(rounded(active ? ACCENT : 0x00000000, 6));
        }
        consoleRow.setVisibility("console".equals(tab) ? View.VISIBLE : View.GONE);
        searchRow.setVisibility("dom".equals(tab) ? View.VISIBLE : View.GONE);
        refreshTab();
    }

    private void refreshTab() {
        if (!panelOpen) return;
        if ("dom".equals(activeTab)) {
            if (findActive) resetFindState();
            runDom();
        } else if ("console".equals(activeTab)) {
            renderConsole();
        } else if ("network".equals(activeTab)) {
            renderNetwork();
        } else if ("storage".equals(activeTab)) {
            runStorage();
        }
    }

    private void runDom() {
        setPanelText("Memuat DOM\u2026");
        web.evaluateJavascript(readAsset("dom.js"), new ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                if (findActive) return;
                setPanelText(decodeJsResult(value));
            }
        });
    }

    /* ---------------------------------------------------------------- */
    /* Pencarian elemen / tag                                           */
    /* ---------------------------------------------------------------- */

    private void runFindFromInput() {
        String query = findInput.getText().toString().trim();
        if (query.length() == 0) {
            toast("Ketik tag, selector, atau teks yang dicari");
            findInput.requestFocus();
            return;
        }
        hideKeyboard();
        findInput.clearFocus();
        if (!panelOpen) openPanel();
        if (!"dom".equals(activeTab)) selectTab("dom");

        findQuery = query;
        findActive = true;
        findIndex = 0;
        findItems.clear();
        setPanelText("Mencari \"" + query + "\"\u2026");

        String script = readAsset("find.js").replace("__QUERY__", JSONObject.quote(query));
        web.evaluateJavascript(script, new ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                handleFindResult(value);
            }
        });
    }

    private void handleFindResult(String value) {
        String json = decodeJsResult(value);
        findItems.clear();
        try {
            JSONObject data = new JSONObject(json);
            JSONArray items = data.optJSONArray("items");
            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    FindItem found = new FindItem();
                    found.tag = item.optString("tag", "?");
                    found.selector = item.optString("selector", "-");
                    found.text = item.optString("text", "");
                    findItems.add(found);
                }
            }
        } catch (JSONException error) {
            findActive = false;
            setPanelText("Pencarian gagal.\n\nPastikan halaman sudah selesai dimuat, lalu coba lagi.");
            toast("Pencarian gagal: " + error.getMessage());
            return;
        }

        findIndex = 0;
        renderFindResults();
        if (findItems.isEmpty()) {
            toast("Tidak ada elemen yang cocok");
        } else {
            toast(findItems.size() + " elemen ditemukan");
            showFindDialog();
        }
    }

    private void renderFindResults() {
        StringBuilder builder = new StringBuilder();
        builder.append("PENCARIAN \"").append(shorten(findQuery, 60)).append("\"\n");
        builder.append(findItems.size()).append(" hasil");
        if (findItems.size() >= 100) builder.append(" (maksimal 100)");
        builder.append("\n\n");

        if (findItems.isEmpty()) {
            builder.append("Tidak ada elemen yang cocok.\n\n");
            builder.append("Coba:\n");
            builder.append("  \u2022 nama tag, mis. div, button, a, img\n");
            builder.append("  \u2022 selector, mis. #login, .card, nav a\n");
            builder.append("  \u2022 teks di halaman, mis. Masuk");
            setPanelText(builder.toString());
            return;
        }

        for (int i = 0; i < findItems.size(); i++) {
            FindItem item = findItems.get(i);
            builder.append(i + 1).append(". <").append(item.tag).append(">  ");
            builder.append(shorten(item.selector, 110)).append('\n');
            if (item.text.length() > 0) {
                builder.append("   ").append(shorten(item.text.replace('\n', ' '), 100)).append('\n');
            }
        }
        builder.append("\nKetuk \"Lanjut\" untuk highlight hasil berikutnya.\n");
        builder.append("Buka lagi pencarian untuk memilih hasil tertentu.");
        setPanelText(builder.toString());
        panelScroll.post(new Runnable() {
            @Override public void run() {
                panelScroll.fullScroll(View.FOCUS_UP);
            }
        });
    }

    private void showFindDialog() {
        if (findItems.isEmpty()) return;
        final String[] labels = new String[findItems.size()];
        for (int i = 0; i < findItems.size(); i++) {
            FindItem item = findItems.get(i);
            String label = (i + 1) + ". <" + item.tag + ">  " + shorten(item.selector, 70);
            if (item.text.length() > 0) {
                label += "  \u00b7 " + shorten(item.text.replace('\n', ' '), 60);
            }
            labels[i] = label;
        }
        new AlertDialog.Builder(this)
                .setTitle("Pilih hasil (" + findItems.size() + ")")
                .setItems(labels, new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface dialog, int which) {
                        findIndex = which;
                        focusFind(which);
                        showFindDetail(which);
                    }
                })
                .setNegativeButton("Tutup", null)
                .show();
    }

    private void nextFind() {
        if (!findActive || findItems.isEmpty()) {
            runFindFromInput();
            return;
        }
        findIndex = (findIndex + 1) % findItems.size();
        focusFind(findIndex);
        toast("Hasil " + (findIndex + 1) + " dari " + findItems.size());
    }

    private void focusFind(int index) {
        final String script = "(function(){try{return window.__ibFindFocus?window.__ibFindFocus(" +
                index + "):null;}catch(e){return null;}})()";
        web.evaluateJavascript(script, null);
    }

    private void showFindDetail(final int index) {
        String script = "(function(){try{return window.__ibFindDetail?window.__ibFindDetail(" +
                index + "):null;}catch(e){return null;}})()";
        web.evaluateJavascript(script, new ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                String json = decodeJsResult(value);
                if (json == null || json.length() == 0 || "null".equals(json)) {
                    toast("Elemen sudah berubah. Cari ulang untuk memperbarui.");
                    return;
                }
                showPick(json);
            }
        });
    }

    private void resetFindState() {
        findItems.clear();
        findQuery = "";
        findActive = false;
        findIndex = 0;
        if (findInput != null) findInput.setText("");
    }

    private void clearFind() {
        resetFindState();
        web.evaluateJavascript("try{if(window.__ibFindClear)window.__ibFindClear();}catch(e){}", null);
        if (panelOpen && "dom".equals(activeTab)) runDom();
        toast("Pencarian dibersihkan");
    }

    private static class FindItem {
        String tag = "";
        String selector = "";
        String text = "";
    }

    private void runStorage() {
        setPanelText("Memuat storage\u2026");
        web.evaluateJavascript(readAsset("storage.js"), new ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                setPanelText(decodeJsResult(value));
            }
        });
    }

    private void renderConsole() {
        StringBuilder builder = new StringBuilder();
        synchronized (consoleLines) {
            if (consoleLines.isEmpty()) {
                builder.append("Console siap.\n\nKetik ekspresi JavaScript di kolom bawah, ");
                builder.append("misalnya:\n  document.title\n  document.querySelectorAll('a').length\n  localStorage.length");
            } else {
                for (String line : consoleLines) {
                    builder.append(line).append('\n');
                }
            }
        }
        setPanelText(builder.toString());
        panelScroll.post(new Runnable() {
            @Override public void run() {
                panelScroll.fullScroll(View.FOCUS_DOWN);
            }
        });
    }

    private void renderNetwork() {
        StringBuilder builder = new StringBuilder();
        synchronized (networkLines) {
            if (networkLines.isEmpty()) {
                builder.append("Belum ada request.\n\nMuat halaman untuk mulai merekam.");
            } else {
                builder.append("REQUESTS (").append(networkLines.size()).append(")\n\n");
                for (String line : networkLines) {
                    builder.append(line).append('\n');
                }
            }
        }
        builder.append("\n\nCatatan: daftar ini direkam dari WebView. ");
        builder.append("Status dan body respons tidak tersedia tanpa DevTools desktop.");
        setPanelText(builder.toString());
    }

    private void setPanelText(String value) {
        panelContent.setText(value == null ? "" : value);
    }

    private void addConsole(String line) {
        synchronized (consoleLines) {
            consoleLines.add(line);
            while (consoleLines.size() > 800) consoleLines.remove(0);
        }
        if (panelOpen && "console".equals(activeTab)) renderConsole();
    }

    private void runConsoleInput() {
        String expression = consoleInput.getText().toString().trim();
        if (expression.length() == 0) return;
        consoleInput.setText("");
        addConsole("> " + expression);
        String script = "(function(){try{var __r=(" + expression + ");" +
                "if(__r===undefined)return '__IB_UNDEFINED__';" +
                "if(typeof __r==='string')return __r;" +
                "try{return JSON.stringify(__r);}catch(e){return String(__r);}" +
                "}catch(e){return 'Error: '+(e&&e.message?e.message:e);}})()";
        web.evaluateJavascript(script, new ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                String result = decodeJsResult(value);
                if ("__IB_UNDEFINED__".equals(result)) result = "undefined";
                addConsole(result);
            }
        });
    }

    private String decodeJsResult(String value) {
        if (value == null || "null".equals(value)) return "undefined";
        try {
            Object parsed = new JSONTokener(value).nextValue();
            if (parsed instanceof String) return (String) parsed;
            if (parsed == JSONObject.NULL) return "null";
            return String.valueOf(parsed);
        } catch (Exception ignored) {
            return value;
        }
    }

    private void startPicker() {
        pickerOn = true;
        web.evaluateJavascript(readAsset("picker.js"), new ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                if (value == null || "null".equals(value)) toast("Halaman belum siap");
            }
        });
        toast("Ketuk elemen di halaman");
    }

    private void stopPicker() {
        pickerOn = false;
        web.evaluateJavascript(readAsset("picker_off.js"), null);
        toast("Mode pilih elemen dimatikan");
    }

    private void showPick(String json) {
        try {
            JSONObject data = new JSONObject(json);
            StringBuilder builder = new StringBuilder();
            builder.append("Elemen  <").append(data.optString("tag", "?")).append(">\n\n");
            builder.append("Selector:\n").append(data.optString("selector", "-")).append("\n\n");

            JSONObject attrs = data.optJSONObject("attributes");
            if (attrs != null && attrs.length() > 0) {
                builder.append("Atribut:\n");
                Iterator<String> keys = attrs.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    builder.append("  ").append(key).append(" = ");
                    builder.append(shorten(attrs.optString(key, ""), 180)).append('\n');
                }
                builder.append('\n');
            }

            JSONObject rect = data.optJSONObject("rect");
            if (rect != null) {
                builder.append("Ukuran: ").append(String.format(Locale.US, "%.0f \u00d7 %.0f px",
                        rect.optDouble("w", 0), rect.optDouble("h", 0))).append('\n');
                builder.append("Posisi: ").append(String.format(Locale.US, "%.0f, %.0f",
                        rect.optDouble("x", 0), rect.optDouble("y", 0))).append("\n\n");
            }

            JSONObject styles = data.optJSONObject("styles");
            if (styles != null) {
                String[] styleKeys = {"display", "position", "width", "height", "color",
                        "backgroundColor", "fontFamily", "fontSize", "fontWeight", "margin",
                        "padding", "border", "opacity"};
                builder.append("Gaya:\n");
                for (String key : styleKeys) {
                    String value = styles.optString(key, "");
                    if (value.length() > 0) {
                        builder.append("  ").append(key).append(": ").append(value).append('\n');
                    }
                }
                builder.append('\n');
            }

            String text = data.optString("text", "");
            if (text.length() > 0) {
                builder.append("Teks:\n").append(shorten(text, 500)).append("\n\n");
            }
            builder.append("HTML:\n").append(shorten(data.optString("outerHTML", ""), 2200));

            String message = builder.toString();
            if (message.length() > 9000) message = message.substring(0, 9000) + "\n\u2026";

            final String selector = data.optString("selector", "");
            AlertDialog.Builder dialog = new AlertDialog.Builder(this);
            dialog.setTitle("Inspeksi Elemen");
            dialog.setMessage(message);
            if (selector.length() > 0) {
                dialog.setPositiveButton("Salin selector", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int which) { copySelector(selector); }
                });
            }
            dialog.setNegativeButton("Tutup", null);
            dialog.show();
        } catch (JSONException error) {
            toast("Gagal membaca elemen: " + error.getMessage());
        }
    }

    private void copySelector(String selector) {
        ClipboardManager manager = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        if (manager != null) {
            manager.setPrimaryClip(ClipData.newPlainText("selector", selector));
            toast("Selector disalin");
        }
    }

    /* ---------------------------------------------------------------- */
    /* Menu                                                             */
    /* ---------------------------------------------------------------- */

    private void showMenu(View anchor) {
        PopupMenu menu = new PopupMenu(this, anchor);
        menu.getMenu().add(0, 1, 0, desktopMode ? "Mode mobile" : "Mode desktop");
        menu.getMenu().add(0, 2, 1, "Hapus data situs");
        menu.getMenu().add(0, 3, 2, "DevTools lengkap via PC");
        menu.getMenu().add(0, 4, 3, "Tentang");
        menu.setOnMenuItemClickListener(new PopupMenu.OnMenuItemClickListener() {
            @Override public boolean onMenuItemClick(MenuItem item) {
                switch (item.getItemId()) {
                    case 1: toggleDesktop(); return true;
                    case 2: confirmClearData(); return true;
                    case 3: showDevToolsHelp(); return true;
                    case 4: showAbout(); return true;
                    default: return false;
                }
            }
        });
        menu.show();
    }

    private void toggleDesktop() {
        desktopMode = !desktopMode;
        web.getSettings().setUserAgentString(desktopMode ? DESKTOP_UA : defaultUserAgent);
        if (isStartUrl(web.getUrl())) loadStartPage();
        else web.reload();
        toast(desktopMode ? "Mode desktop aktif" : "Mode mobile aktif");
    }

    private void confirmClearData() {
        new AlertDialog.Builder(this)
                .setTitle("Hapus data situs?")
                .setMessage("Cache, cookie, localStorage, sessionStorage, dan riwayat WebView akan dihapus.")
                .setPositiveButton("Hapus", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface dialog, int which) { clearData(); }
                })
                .setNegativeButton("Batal", null)
                .show();
    }

    private void clearData() {
        CookieManager.getInstance().removeAllCookies(null);
        CookieManager.getInstance().flush();
        web.clearCache(true);
        web.clearFormData();
        web.clearHistory();
        web.evaluateJavascript("try{localStorage.clear();sessionStorage.clear();}catch(e){}", null);
        synchronized (networkLines) { networkLines.clear(); }
        synchronized (consoleLines) { consoleLines.clear(); }
        toast("Data situs dihapus");
        if (isStartUrl(web.getUrl())) loadStartPage();
        else web.reload();
    }

    private void showDevToolsHelp() {
        String message = "Untuk DevTools lengkap seperti Chrome PC:\n\n" +
                "1. Aktifkan Opsi Pengembang dan USB debugging di HP.\n" +
                "2. Hubungkan HP ke komputer dengan kabel USB.\n" +
                "3. Buka chrome://inspect di Chrome desktop.\n" +
                "4. Pilih WebView 'Inspectrum', lalu klik Inspect.\n\n" +
                "Debugging WebView sudah diaktifkan oleh aplikasi ini.";
        new AlertDialog.Builder(this)
                .setTitle("DevTools via PC")
                .setMessage(message)
                .setPositiveButton("Mengerti", null)
                .show();
    }

    private void showAbout() {
        String message = "Inspectrum 1.0.0\n\n" +
                "Peramban ringan dengan inspeksi DOM, console, network, dan storage langsung di HP.\n\n" +
                "Fitur:\n" +
                "\u2022 Cari elemen berdasarkan tag, selector, atau teks halaman.\n" +
                "\u2022 Pilih elemen dan lihat selector, atribut, ukuran, gaya, serta HTML.\n" +
                "\u2022 Panel inspeksi layar penuh.\n" +
                "\u2022 Console log halaman dan evaluasi JavaScript.\n" +
                "\u2022 Daftar request yang dimuat WebView.\n" +
                "\u2022 localStorage, sessionStorage, dan cookie.\n" +
                "\u2022 Mode desktop dan hapus data situs.\n\n" +
                "Tanpa server, tanpa pengiriman data ke internet.";
        new AlertDialog.Builder(this)
                .setTitle("Tentang")
                .setMessage(message)
                .setPositiveButton("Tutup", null)
                .show();
    }

    /* ---------------------------------------------------------------- */
    /* Utilities                                                        */
    /* ---------------------------------------------------------------- */

    private String readAsset(String name) {
        InputStream input = null;
        try {
            input = getAssets().open(name);
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) > 0) output.write(buffer, 0, count);
            return output.toString("UTF-8");
        } catch (Exception error) {
            return "'Aset " + name + " tidak ditemukan'";
        } finally {
            if (input != null) {
                try { input.close(); } catch (Exception ignored) {}
            }
        }
    }

    private String shorten(String value, int max) {
        if (value == null) return "";
        if (value.length() <= max) return value;
        return value.substring(0, Math.max(0, max - 1)) + "\u2026";
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    private class JsBridge {
        @JavascriptInterface
        public void onPick(final String json) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    pickerOn = false;
                    if (!panelOpen) openPanel();
                    selectTab("dom");
                    showPick(json);
                }
            });
        }
    }

    /* ---------------------------------------------------------------- */
    /* Lifecycle                                                        */
    /* ---------------------------------------------------------------- */

    @Override
    public void onBackPressed() {
        if (panelFullscreen) {
            setFullscreen(false);
            return;
        }
        if (panelOpen) {
            closePanel();
            return;
        }
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (panelOpen) applyPanelLayout();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        if (panelOpen && panelFullscreen) applySystemUi(true);
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.removeJavascriptInterface("InspectBrowser");
            ViewGroup parent = (ViewGroup) web.getParent();
            if (parent != null) parent.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
