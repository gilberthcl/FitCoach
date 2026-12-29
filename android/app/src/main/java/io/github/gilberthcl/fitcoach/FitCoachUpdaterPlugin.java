package io.github.gilberthcl.fitcoach;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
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
 *    the streaming SHA-256 of the downloaded APK, the signing-certificate check of
 *    the downloaded APK, and the system install prompt.
 *  - The DECISION (is the manifest valid, is it a real upgrade, same signer,
 *    compatible SDK) stays in the audited JS module src/updates/updater.mjs. The
 *    bridge never decides to install on its own.
 *  - Before the install prompt is shown, the downloaded APK's package id, versionCode
 *    and signing certificate are verified against the manifest values (H06). Android
 *    itself also verifies the signature at install time; an in-place update only
 *    proceeds when signatures match. No silent fallback to a debug build.
 *
 * Network (H07/L01): the release repo is PRIVATE. An optional GitHub token is attached
 * to api.github.com / github.com requests only (never to the signed asset CDN). Redirects
 * are followed MANUALLY so every hop's host is re-checked against the allowlist and the
 * Authorization header is dropped the moment the host changes.
 *
 * No profile/health/key/identifier is ever sent and the token is never logged.
 *
 * Status: compiles into the APK. Full download→verify→install behavior is verified
 * on a real device (DEVICE_TEST_PENDING) — PackageInstaller/Keystore/unknown-source
 * permission cannot be exercised in CI here.
 */
@CapacitorPlugin(name = "FitCoachUpdater")
public class FitCoachUpdaterPlugin extends Plugin {

    private static final List<String> ALLOWED_HOSTS = Arrays.asList(
            "api.github.com", "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com");
    // L01: the bearer token is attached ONLY to GitHub's own hosts. Asset downloads redirect
    // to a signed CDN URL that already carries its own auth — our token must never go there.
    private static final List<String> TOKEN_HOSTS = Arrays.asList("api.github.com", "github.com");
    private static final long MAX_APK_BYTES = 150L * 1024 * 1024;   // hard cap
    private static final int MAX_TEXT_BYTES = 1024 * 1024;          // release/manifest JSON cap
    private static final int MAX_REDIRECTS = 5;
    private static final String UA = "FitCoach-Updater";            // generic; no user identity

    private boolean hostAllowed(String urlStr) {
        try {
            URL u = new URL(urlStr);
            return "https".equals(u.getProtocol()) && ALLOWED_HOSTS.contains(u.getHost());
        } catch (Exception e) { return false; }
    }

    private static boolean tokenAllowed(URL u) {
        return "https".equals(u.getProtocol()) && TOKEN_HOSTS.contains(u.getHost());
    }

    /**
     * L01: open a connection to url, following redirects MANUALLY so each hop is
     * re-validated against the host allowlist, and the token is attached only while the
     * host is a GitHub API host. Returns a connected HttpURLConnection positioned at the
     * final (allowlisted) resource, or throws if any hop leaves the allowlist.
     */
    private HttpURLConnection openAllowlisted(String urlStr, String token, String accept, int readTimeout) throws Exception {
        String current = urlStr;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            URL u = new URL(current);
            if (!"https".equals(u.getProtocol()) || !ALLOWED_HOSTS.contains(u.getHost())) {
                throw new Exception("redirect-host-not-allowed");
            }
            HttpURLConnection c = (HttpURLConnection) u.openConnection();
            c.setInstanceFollowRedirects(false);               // we follow by hand
            c.setRequestProperty("User-Agent", UA);
            if (accept != null) c.setRequestProperty("Accept", accept);
            // token ONLY on GitHub API hosts, and re-evaluated for each hop's host
            if (token != null && !token.isEmpty() && tokenAllowed(u)) {
                c.setRequestProperty("Authorization", "Bearer " + token);
                c.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
            }
            c.setConnectTimeout(15000);
            c.setReadTimeout(readTimeout);
            int status = c.getResponseCode();
            if (status >= 300 && status < 400) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null) throw new Exception("redirect-without-location");
                // resolve relative redirects against the current URL
                current = new URL(u, loc).toString();
                continue;
            }
            return c;   // final hop (may be 2xx or >=400; caller inspects status)
        }
        throw new Exception("too-many-redirects");
    }

    /** SHA-256 (lowercase hex) of an app's first signing certificate, or null. */
    private static String signerSha256(PackageInfo pi) {
        try {
            Signature[] sigs = null;
            if (pi != null && android.os.Build.VERSION.SDK_INT >= 28 && pi.signingInfo != null) {
                SigningInfo si = pi.signingInfo;
                sigs = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
            } else if (pi != null) {
                sigs = pi.signatures;
            }
            if (sigs == null || sigs.length == 0) return null;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return toHex(md.digest(sigs[0].toByteArray()));
        } catch (Exception e) { return null; }
    }

    /** Native package info so JS compares the REAL installed versionCode/id/signer. */
    @PluginMethod
    public void getInstalledInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            int flags = android.os.Build.VERSION.SDK_INT >= 28
                    ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), flags);
            long code = android.os.Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
            JSObject ret = new JSObject();
            ret.put("packageId", ctx.getPackageName());
            ret.put("versionName", pi.versionName);
            ret.put("versionCode", code);
            ret.put("sdkInt", android.os.Build.VERSION.SDK_INT);
            String signer = signerSha256(pi);
            if (signer != null) ret.put("signerSha256", signer);
            call.resolve(ret);
        } catch (Exception e) { call.reject("installed-info-failure: " + e.getMessage(), e); }
    }

    /** GET a host-allowlisted URL (optionally GitHub-authenticated) and return its text. */
    @PluginMethod
    public void fetchText(PluginCall call) {
        String url = call.getString("url");
        String token = call.getString("token", "");
        if (url == null || !hostAllowed(url)) { call.reject("url-not-allowed"); return; }
        HttpURLConnection c = null;
        try {
            c = openAllowlisted(url, token, "application/vnd.github+json", 20000);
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
        String token = call.getString("token", "");
        if (url == null || !hostAllowed(url)) { call.reject("url-not-allowed"); return; }
        HttpURLConnection c = null;
        File out = null;
        try {
            File dir = new File(getContext().getCacheDir(), "fc_updates");
            if (!dir.exists()) dir.mkdirs();
            out = new File(dir, "update.apk");
            if (out.exists()) out.delete();

            c = openAllowlisted(url, token, null, 60000);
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

    /**
     * H06: verify the downloaded APK's identity against the manifest, THEN hand it to the
     * system installer (user confirms in the OS dialog). The install prompt is never shown
     * for a build whose package id, versionCode or signing certificate does not match.
     */
    @PluginMethod
    public void requestInstall(PluginCall call) {
        String path = call.getString("path");
        String expectPackageId = call.getString("expectPackageId");
        String expectSignerSha = normHex(call.getString("expectSignerSha256", ""));
        Long expectVersionCode = call.getLong("expectVersionCode");
        if (path == null) { call.reject("no-path"); return; }
        try {
            File apk = new File(path);
            if (!apk.exists()) { call.reject("apk-missing"); return; }

            // Parse the archive and check package/version/signer BEFORE prompting.
            int flags = android.os.Build.VERSION.SDK_INT >= 28
                    ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo pi = getContext().getPackageManager().getPackageArchiveInfo(path, flags);
            if (pi == null) { apk.delete(); call.reject("apk-unreadable"); return; }
            if (expectPackageId != null && !expectPackageId.isEmpty() && !expectPackageId.equals(pi.packageName)) {
                apk.delete(); call.reject("apk-package-mismatch"); return;
            }
            if (expectVersionCode != null) {
                long actualCode = android.os.Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
                if (actualCode != expectVersionCode) { apk.delete(); call.reject("apk-version-mismatch"); return; }
            }
            if (expectSignerSha != null && !expectSignerSha.isEmpty()) {
                String actualSigner = signerSha256(pi);
                if (actualSigner == null || !actualSigner.equalsIgnoreCase(expectSignerSha)) {
                    apk.delete(); call.reject("apk-signer-mismatch"); return;
                }
            }

            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) { call.reject("install-failure: " + e.getMessage(), e); }
    }

    private static String normHex(String s) { return s == null ? "" : s.replace(":", "").toLowerCase(); }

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
