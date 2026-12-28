package io.github.gilberthcl.fitcoach;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.List;

/**
 * FitCoachUpdater: the narrow native bridge for in-app APK updates (contract §8).
 *
 * Division of trust:
 *  - This native layer does ONLY what JS cannot: the TLS fetch (host-allowlisted),
 *    the streaming SHA-256 of the downloaded APK, and the system install prompt.
 *  - The DECISION (is the manifest valid, is it a real upgrade, same signer,
 *    compatible SDK) stays in the audited JS module src/updates/updater.mjs. The
 *    bridge never decides to install on its own.
 *  - Android itself still verifies the APK signature at install time; an in-place
 *    update only proceeds when signatures match. No silent fallback to a debug build.
 *
 * The repo is a trusted constant; only GitHub release hosts are reachable. No
 * profile/health/key/identifier is ever sent — the only request is a public
 * release GET. User consent is required for the install (system dialog).
 *
 * Status: compiles into the APK. Full download→verify→install behavior is verified
 * on a real device (DEVICE_TEST_PENDING) — PackageInstaller/Keystore/unknown-source
 * permission cannot be exercised in CI here.
 */
@CapacitorPlugin(name = "FitCoachUpdater")
public class FitCoachUpdaterPlugin extends Plugin {

    private static final List<String> ALLOWED_HOSTS = Arrays.asList(
            "api.github.com", "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com");
    private static final long MAX_APK_BYTES = 150L * 1024 * 1024;   // hard cap
    private static final int MAX_TEXT_BYTES = 1024 * 1024;          // release/manifest JSON cap
    private static final String UA = "FitCoach-Updater";            // generic; no user identity

    private boolean hostAllowed(String urlStr) {
        try {
            URL u = new URL(urlStr);
            return "https".equals(u.getProtocol()) && ALLOWED_HOSTS.contains(u.getHost());
        } catch (Exception e) { return false; }
    }

    /** Native package info so JS compares the REAL installed versionCode/id. */
    @PluginMethod
    public void getInstalledInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            android.content.pm.PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            long code = android.os.Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
            JSObject ret = new JSObject();
            ret.put("packageId", ctx.getPackageName());
            ret.put("versionName", pi.versionName);
            ret.put("versionCode", code);
            ret.put("sdkInt", android.os.Build.VERSION.SDK_INT);
            call.resolve(ret);
        } catch (Exception e) { call.reject("installed-info-failure: " + e.getMessage(), e); }
    }

    /** GET a host-allowlisted public URL and return its text (release JSON / manifest). */
    @PluginMethod
    public void fetchText(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !hostAllowed(url)) { call.reject("url-not-allowed"); return; }
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setRequestProperty("Accept", "application/vnd.github+json");
            c.setRequestProperty("User-Agent", UA);
            c.setConnectTimeout(15000);
            c.setReadTimeout(20000);
            int status = c.getResponseCode();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            String body = in != null ? readCapped(in, MAX_TEXT_BYTES) : "";
            JSObject ret = new JSObject();
            ret.put("status", status);
            ret.put("body", body);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("fetch-failure: " + e.getMessage(), e);   // surfaced as an error, never "up to date"
        } finally { if (c != null) c.disconnect(); }
    }

    /** Stream-download an allowlisted APK to app-private cache and verify its SHA-256. */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String expectedSha = call.getString("sha256", "");
        if (url == null || !hostAllowed(url)) { call.reject("url-not-allowed"); return; }
        HttpURLConnection c = null;
        File out = null;
        try {
            File dir = new File(getContext().getCacheDir(), "fc_updates");
            if (!dir.exists()) dir.mkdirs();
            out = new File(dir, "update.apk");
            if (out.exists()) out.delete();

            c = (HttpURLConnection) new URL(url).openConnection();
            c.setRequestProperty("User-Agent", UA);
            c.setConnectTimeout(15000);
            c.setReadTimeout(60000);
            c.setInstanceFollowRedirects(true);
            int status = c.getResponseCode();
            if (status >= 400) { call.reject("download-http-" + status); return; }

            MessageDigest md = MessageDigest.getInstance("SHA-256");
            long total = 0;
            try (InputStream in = c.getInputStream(); FileOutputStream fos = new FileOutputStream(out)) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) != -1) {
                    total += n;
                    if (total > MAX_APK_BYTES) { call.reject("download-too-large"); return; }
                    md.update(buf, 0, n);
                    fos.write(buf, 0, n);
                }
            }
            String actualSha = toHex(md.digest());
            if (expectedSha == null || expectedSha.isEmpty() || !actualSha.equalsIgnoreCase(expectedSha)) {
                out.delete();   // never keep an unverified APK
                call.reject("sha256-mismatch");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("path", out.getAbsolutePath());
            ret.put("bytes", total);
            ret.put("sha256", actualSha);
            call.resolve(ret);
        } catch (Exception e) {
            if (out != null && out.exists()) out.delete();
            call.reject("download-failure: " + e.getMessage(), e);
        } finally { if (c != null) c.disconnect(); }
    }

    /** Can the app request package installs (Android 8+ unknown-sources permission)? */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        boolean ok = true;
        if (android.os.Build.VERSION.SDK_INT >= 26) ok = getContext().getPackageManager().canRequestPackageInstalls();
        ret.put("canInstall", ok);
        call.resolve(ret);
    }

    /** Open the system "allow from this source" settings for THIS app. */
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            if (android.os.Build.VERSION.SDK_INT >= 26) {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            }
            call.resolve();
        } catch (Exception e) { call.reject("open-settings-failure: " + e.getMessage(), e); }
    }

    /** Hand the verified APK to the system installer (user confirms in the OS dialog). */
    @PluginMethod
    public void requestInstall(PluginCall call) {
        String path = call.getString("path");
        if (path == null) { call.reject("no-path"); return; }
        try {
            File apk = new File(path);
            if (!apk.exists()) { call.reject("apk-missing"); return; }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) { call.reject("install-failure: " + e.getMessage(), e); }
    }

    private static String readCapped(InputStream in, int cap) throws Exception {
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n, total = 0;
        while ((n = in.read(buf)) != -1) {
            total += n;
            if (total > cap) break;
            bos.write(buf, 0, n);
        }
        return bos.toString("UTF-8");
    }

    private static String toHex(byte[] b) {
        StringBuilder sb = new StringBuilder(b.length * 2);
        for (byte x : b) sb.append(Character.forDigit((x >> 4) & 0xF, 16)).append(Character.forDigit(x & 0xF, 16));
        return sb.toString();
    }
}
