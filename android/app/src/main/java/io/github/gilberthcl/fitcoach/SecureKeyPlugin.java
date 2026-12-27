package io.github.gilberthcl.fitcoach;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.security.KeyStore;
import java.security.SecureRandom;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * SecureKey: provides the 256-bit data key that encrypts the canonical store,
 * protected at rest by the Android Keystore (ADR-0001 §5).
 *
 * Envelope design: a non-exportable AES-256-GCM key lives in the AndroidKeyStore
 * (hardware-backed where available) and never leaves it. It wraps a random
 * 32-byte "data key"; only the wrapped blob is persisted (app-private
 * SharedPreferences). getKey() unwraps it in memory and hands the data key to the
 * JS Web Crypto layer, which performs the actual record encryption. The data key
 * exists in plaintext only in process memory at runtime; on disk it is useless
 * without the Keystore key.
 *
 * Status: compiles into the release/debug APK. RUNTIME behavior is verified on a
 * real device (DEVICE_TEST_PENDING) — a Keystore cannot be exercised in CI here.
 */
@CapacitorPlugin(name = "SecureKey")
public class SecureKeyPlugin extends Plugin {
    private static final String KS = "AndroidKeyStore";
    private static final String MASTER_ALIAS = "fc2_master";
    private static final String PREFS = "fc2_secure";
    private static final String PREF_WRAPPED = "wrapped_data_key"; // "ivB64:ctB64"
    private static final int GCM_TAG_BITS = 128;

    @PluginMethod
    public void getKey(PluginCall call) {
        try {
            SecretKey master = getOrCreateMasterKey();
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String wrapped = prefs.getString(PREF_WRAPPED, null);
            byte[] dataKey;
            if (wrapped == null) {
                dataKey = new byte[32];
                new SecureRandom().nextBytes(dataKey);
                prefs.edit().putString(PREF_WRAPPED, wrap(master, dataKey)).apply();
            } else {
                dataKey = unwrap(master, wrapped);
            }
            JSObject ret = new JSObject();
            ret.put("key", Base64.encodeToString(dataKey, Base64.NO_WRAP));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("secure-key-failure: " + e.getMessage(), e);
        }
    }

    private SecretKey getOrCreateMasterKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(KS);
        ks.load(null);
        if (ks.containsAlias(MASTER_ALIAS)) {
            return (SecretKey) ks.getKey(MASTER_ALIAS, null);
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KS);
        kg.init(new KeyGenParameterSpec.Builder(
                MASTER_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return kg.generateKey();
    }

    private String wrap(SecretKey master, byte[] data) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, master);
        byte[] iv = c.getIV();
        byte[] ct = c.doFinal(data);
        return Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
    }

    private byte[] unwrap(SecretKey master, String wrapped) throws Exception {
        String[] parts = wrapped.split(":");
        byte[] iv = Base64.decode(parts[0], Base64.NO_WRAP);
        byte[] ct = Base64.decode(parts[1], Base64.NO_WRAP);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, master, new GCMParameterSpec(GCM_TAG_BITS, iv));
        return c.doFinal(ct);
    }
}
