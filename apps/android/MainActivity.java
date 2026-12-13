package game.cbb.dynasty;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.*;
import java.nio.file.Files;
import java.util.UUID;
import java.util.ArrayList;
import java.text.DateFormat;
import java.util.Date;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    static { System.loadLibrary("sim_bindings"); }
    private static native String execute(String domain, String input, String root);
    private String origin;
    private static final int IMPORT = 1, EXPORT = 2;
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor(
        task -> new Thread(null, task, "Dynasty", 16 * 1024 * 1024));
    private WebView web;
    private SharedPreferences profiles;
    private File root;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        profiles = getSharedPreferences("dynasties", MODE_PRIVATE);
        // The verifier refuses symlink traversal. Resolve Android's user storage
        // alias for both the running profile and a newly staged import.
        try {
            root = new File(getFilesDir(), profiles.getString("active", "first")).getCanonicalFile();
        } catch (IOException error) {
            notice("Could not locate device storage.");
            finish();
            return;
        }
        if (!root.isDirectory() && !root.mkdir()) {
            notice("Could not open device storage.");
            finish();
            return;
        }
        // Keep renderer navigation and preferences scoped to this save.
        origin = "https://" + root.getName() + ".appassets.androidplatform.net/";
        web = new WebView(this);
        FrameLayout frame = new FrameLayout(this);
        frame.addView(web);
        setContentView(frame);
        web.setBackgroundColor(android.graphics.Color.BLACK);
        getWindow().setStatusBarColor(android.graphics.Color.BLACK);
        getWindow().setNavigationBarColor(android.graphics.Color.BLACK);
        frame.setBackgroundColor(android.graphics.Color.BLACK);
        if (android.os.Build.VERSION.SDK_INT >= 29) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        web.setVerticalScrollBarEnabled(false);
        if (android.os.Build.VERSION.SDK_INT >= 35) {
            frame.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(
                    android.view.WindowInsets.Type.systemBars() |
                    android.view.WindowInsets.Type.displayCutout() |
                    android.view.WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
        }
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        settings.setSupportMultipleWindows(false);
        web.setWebViewClient(new WebViewClient() {
            private final java.util.Map<String, String> immutableHeaders =
                java.util.Collections.singletonMap("Cache-Control", "public, max-age=31536000, immutable");
            private final java.util.Map<String, String> assetHeaders =
                java.util.Collections.singletonMap("Cache-Control", "public, max-age=86400");
            private final java.util.Map<String, String> htmlHeaders =
                java.util.Collections.singletonMap("Cache-Control", "no-cache");

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                String path = uri.getPath();
                if (uri.toString().startsWith(origin) && path != null &&
                        !path.contains("..") && !path.contains("\\") &&
                        (path.equals("/index.html") || path.startsWith("/assets/") ||
                         path.startsWith("/brand/") || path.startsWith("/division-one/") ||
                         path.startsWith("/program-marks/"))) {
                    String type;
                    if (path.endsWith(".png")) type = "image/png";
                    else if (path.endsWith(".js")) type = "application/javascript";
                    else if (path.endsWith(".css")) type = "text/css";
                    else if (path.endsWith(".svg")) type = "image/svg+xml";
                    else if (path.endsWith(".woff2")) type = "font/woff2";
                    else if (path.endsWith(".html")) type = "text/html";
                    else type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(
                        path.substring(path.lastIndexOf('.') + 1));
                    java.util.Map<String, String> headers = path.equals("/index.html")
                        ? htmlHeaders
                        : (path.startsWith("/assets/") || path.startsWith("/program-marks/"))
                            ? immutableHeaders
                            : assetHeaders;
                    try {
                        return new WebResourceResponse(
                            type, null, 200, "OK", headers, getAssets().open(path.substring(1)));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Missing asset", null, null);
            }
        });
        web.addJavascriptInterface(new Bridge(), "CbbAndroid");
        web.loadUrl(origin + "index.html");
    }

    // Let the visible dialog or route handle Back before backgrounding the game.
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("window.dispatchEvent(new Event('dynasty-back',{cancelable:true}))",
            unhandled -> {
                if ("true".equals(unhandled) && !isDestroyed()) moveTaskToBack(true);
            });
    }

    private final class Bridge {
        // WebView defers localStorage writes. Commit these small, infrequent
        // edits before showing the change, even if the process exits next.
        @JavascriptInterface public String loadCoachPreferences() {
            return getSharedPreferences("coach-preferences", MODE_PRIVATE)
                .getString(root.getName(), null);
        }

        @JavascriptInterface public boolean saveCoachPreferences(String json) {
            if (json == null || json.length() > 4096) return false;
            return getSharedPreferences("coach-preferences", MODE_PRIVATE)
                .edit().putString(root.getName(), json).commit();
        }

        @JavascriptInterface public void request(int id, String domain, String json) {
            WORKER.execute(() -> {
                String result = execute(domain, json, root.getPath());
                if (result == null || result.isEmpty()) {
                    result = "{\"ok\":false,\"error\":{\"message\":\"Native bridge returned an empty response.\"}}";
                } else if (result.indexOf('\u2028') >= 0 || result.indexOf('\u2029') >= 0) {
                    result = result.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
                }
                StringBuilder script = new StringBuilder(result.length() + 36);
                script.append("window.cbbAndroidResult(").append(id).append(',').append(result).append(')');
                String call = script.toString();
                runOnUiThread(() -> {
                    if (!isDestroyed()) web.evaluateJavascript(call, null);
                });
            });
        }

        @JavascriptInterface public void exportSave() {
            runOnUiThread(() -> startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream")
                .putExtra(Intent.EXTRA_TITLE, "CBB-Dynasty-" + System.currentTimeMillis() + ".sqlite"), EXPORT));
        }

        @JavascriptInterface public void importSave() {
            runOnUiThread(() -> startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), IMPORT));
        }

        @JavascriptInterface public String installedVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (android.content.pm.PackageManager.NameNotFoundException error) {
                return "";
            }
        }

        @JavascriptInterface public boolean hasCopies() { return profiles.getAll().size() > 0; }

        @JavascriptInterface public void newDynasty() {
            runOnUiThread(() -> new AlertDialog.Builder(MainActivity.this)
                .setTitle("Start a new Division I dynasty?")
                .setMessage("Your current dynasty stays in Saved copies. Choose a school on the next screens.")
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Start new", (dialog, which) -> {
                    String id = UUID.randomUUID().toString();
                    String label = "Started " + DateFormat.getDateTimeInstance().format(new Date());
                    if (profiles.edit().putString("copy:" + id, label).putString("active", id).commit()) {
                        openSelectedProfile();
                    } else notice("Could not create a new profile.");
                }).show());
        }

        @JavascriptInterface public void copies() {
            runOnUiThread(() -> {
                ArrayList<String> names = new ArrayList<>();
                names.add("first");
                for (String id : profiles.getAll().keySet()) {
                    if (id.startsWith("copy:")) names.add(id.substring(5));
                }
                names.remove(root.getName());
                CharSequence[] labels = new CharSequence[names.size()];
                for (int i = 0; i < names.size(); ++i) {
                    labels[i] = profiles.getString("copy:" + names.get(i), "Original phone profile");
                }
                new AlertDialog.Builder(MainActivity.this).setTitle("Other saved copies")
                    .setItems(labels, (dialog, index) -> confirmSwitch(names.get(index)))
                    .setNegativeButton("Cancel", null).show();
            });
        }
    }

    // Recreating the activity can reuse a decor view with stale system insets.
    // Start a fresh window for the selected origin and retire the old WebView.
    private void openSelectedProfile() {
        startActivity(new Intent(this, MainActivity.class));
        finish();
    }

    private void confirmSwitch(String name) {
        new AlertDialog.Builder(this).setTitle("Open this dynasty?")
            .setMessage("Your current copy stays on this phone. You can switch back in Saved copies. Progress from two copies won’t merge.")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Open", (dialog, which) -> {
                if (profiles.edit().putString("active", name).commit()) {
                    openSelectedProfile();
                } else notice("Could not save the selection.");
            }).show();
    }

    private void notice(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_LONG).show());
    }

    @Override protected void onActivityResult(int code, int status, Intent data) {
        super.onActivityResult(code, status, data);
        if (status != RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        if (!"content".equals(uri.getScheme())) return;
        notice(code == IMPORT ? "Checking dynasty…" : "Exporting dynasty…");
        WORKER.execute(() -> {
            try {
                if (code == IMPORT) {
                    // A new private directory also isolates SQLite sidecars, backups and recovery.
                    File slot = new File(getFilesDir(), UUID.randomUUID().toString());
                    if (!slot.mkdir()) throw new IOException();
                    boolean saved = false;
                    try {
                        try (InputStream source = getContentResolver().openInputStream(uri)) {
                            Files.copy(source, new File(slot, "cbb-dynasty.sqlite").toPath());
                        }
                        String request = "{\"kind\":\"load-dynasty-summary\",\"contractVersion\":1," +
                            "\"request\":{\"contractVersion\":1,\"requestId\":\"phone-import\"}}";
                        JSONObject result = new JSONObject(execute("import", request, slot.getCanonicalPath()));
                        if (!result.getBoolean("ok")) throw new IOException();
                        JSONObject summary = result.getJSONObject("result").getJSONObject("summary");
                        String name = summary.getInt("seasonYear") + " · Day " + summary.getInt("day")
                            + " · Imported " + DateFormat.getDateTimeInstance().format(new Date());
                        saved = profiles.edit().putString("copy:" + slot.getName(), name).commit();
                        if (!saved) throw new IOException();
                        runOnUiThread(() -> { if (!isDestroyed()) confirmSwitch(slot.getName()); });
                    } finally {
                        if (!saved) removeStaging(slot);
                    }
                } else if (code == EXPORT) {
                    File copy = new File(root, "transfer.sqlite");
                    try {
                        JSONObject result = new JSONObject(execute("export", "{}", root.getPath()));
                        if ("active-game".equals(result.optString("code"))) {
                            notice("Finish or cancel your active game before exporting.");
                            return;
                        }
                        if (!result.getBoolean("ok")) throw new IOException();
                        try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                            Files.copy(copy.toPath(), out);
                        }
                    } finally { copy.delete(); }
                    notice("Dynasty exported.");
                }
            } catch (Exception error) {
                notice(code == IMPORT ? "Could not open this save. Choose a complete CBB Dynasty SQLite export."
                                      : "Export failed. Check free space and try again.");
            }
        });
    }

    private static void removeStaging(File file) {
        File[] files = file.listFiles();
        if (files != null) for (File child : files) removeStaging(child);
        file.delete();
    }

    @Override protected void onDestroy() {
        if (web != null) {
            web.removeJavascriptInterface("CbbAndroid");
            web.destroy();
        }
        super.onDestroy();
    }
}
