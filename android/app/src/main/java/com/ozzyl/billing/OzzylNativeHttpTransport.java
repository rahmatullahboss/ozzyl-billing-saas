package com.ozzyl.billing;

import android.webkit.CookieManager;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * The actual cookie-backed native transport used by OzzylNativeApiPlugin.
 * Android instrumentation can exercise it against a synthetic TLS server.
 * No session token or Set-Cookie header is present in the return value.
 */
final class OzzylNativeHttpTransport {
    private final OkHttpClient http;

    OzzylNativeHttpTransport(OkHttpClient client) {
        this.http = client;
    }

    static final class Result {
        final int status;
        final String data;
        final String contentType;

        Result(int status, String data, String contentType) {
            this.status = status;
            this.data = data;
            this.contentType = contentType;
        }
    }

    Result execute(URI uri, String method, String body, JSObject supplied) throws IOException {
        // The public PluginCall must validate this URI against OzzylApiPolicy before entry.
        CookieManager cookies = CookieManager.getInstance();
        Request.Builder builder = new Request.Builder().url(uri.toString());
        java.util.Iterator<String> keys = supplied.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (body == null && "content-type".equalsIgnoreCase(key)) continue;
            builder.header(key, supplied.getString(key));
        }
        // CookieManager enforces Path scoping; Google nonce is restricted to /api/auth/google.
        String cookie = allowedCookieHeader(cookies.getCookie(uri.toString()));
        if (cookie != null && !cookie.isEmpty()) builder.header("Cookie", cookie);
        RequestBody requestBody = body == null ? null :
            RequestBody.create(body, MediaType.parse("application/json; charset=utf-8"));
        if (OzzylApiPolicy.mutating(method) && requestBody == null) {
            requestBody = RequestBody.create(new byte[0], null);
        }
        builder.method(method, requestBody);
        try (Response response = http.newCall(builder.build()).execute()) {
            int status = response.code();
            String kind = response.header("Content-Type", "");
            if (status >= 300 && status < 400) {
                throw new IOException("Unexpected native API redirect");
            }
            if (status < 200 || status > 599) {
                throw new IOException("Invalid native API status");
            }
            if (status != 204 && status != 205 &&
                !(kind.toLowerCase(Locale.ROOT).contains("json") ||
                    kind.toLowerCase(Locale.ROOT).startsWith("text/"))) {
                throw new IOException("Native binary API response is not supported");
            }
            String data = readBounded(response.body());
            // Only retain the authenticated session and one-time Google nonce.
            // Neither HttpOnly cookie nor Set-Cookie is returned to the WebView.
            for (String setCookie : response.headers("Set-Cookie")) {
                if (setCookie.regionMatches(true, 0, "ozzyl_session=", 0, 14) ||
                    setCookie.regionMatches(true, 0, "ozzyl_google_nonce=", 0, 19)) {
                    cookies.setCookie(uri.toString(), setCookie);
                }
            }
            cookies.flush();
            return new Result(status, data, kind.isEmpty() ? "application/json" : kind);
        }
    }

    static String allowedCookieHeader(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        StringBuilder allowed = new StringBuilder();
        for (String part : raw.split(";")) {
            String cookie = part.trim();
            int separator = cookie.indexOf('=');
            if (separator <= 0) continue;
            String name = cookie.substring(0, separator).trim();
            if (!"ozzyl_session".equals(name) && !"ozzyl_google_nonce".equals(name)) continue;
            if (allowed.length() > 0) allowed.append("; ");
            allowed.append(cookie);
        }
        return allowed.toString();
    }

    private static String readBounded(ResponseBody body) throws IOException {
        if (body == null) return "";
        if (body.contentLength() > OzzylApiPolicy.MAX_RESPONSE_BYTES) {
            throw new IOException("Response too large");
        }
        try (InputStream in = body.byteStream(); ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[8192];
            int size;
            while ((size = in.read(chunk)) != -1) {
                if (buffer.size() + size > OzzylApiPolicy.MAX_RESPONSE_BYTES) {
                    throw new IOException("Response too large");
                }
                buffer.write(chunk, 0, size);
            }
            return buffer.toString(StandardCharsets.UTF_8.name());
        }
    }
}
