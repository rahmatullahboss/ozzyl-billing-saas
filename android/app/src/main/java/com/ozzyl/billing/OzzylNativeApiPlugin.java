package com.ozzyl.billing;

import android.webkit.CookieManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.net.URI;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Ozzyl-owned Android native JSON transport.
 * Unlike Capacitor's generic network handler, this uses a no-cookie-jar HTTP
 * client and explicitly keeps HttpOnly cookies in the Android system CookieManager.
 * Session tokens never cross the JS bridge and never appear in app log messages.
 */
@CapacitorPlugin(name = "OzzylNativeApi")
public final class OzzylNativeApiPlugin extends Plugin {
    private final ExecutorService executor = Executors.newFixedThreadPool(4);
    private final OkHttpClient http = new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .connectTimeout(12, java.util.concurrent.TimeUnit.SECONDS)
        .readTimeout(20, java.util.concurrent.TimeUnit.SECONDS)
        .build();

    @PluginMethod
    public void request(PluginCall call) {
        final URI uri;
        final String method;
        final String body = call.getString("data");
        final JSObject supplied = call.getObject("headers", new JSObject());
        try {
            uri = OzzylApiPolicy.checkedUri(call.getString("url"));
            method = OzzylApiPolicy.checkedMethod(call.getString("method", "GET"));
            OzzylApiPolicy.checkedBody(method, body);
            if (supplied.length() > 8) throw new IllegalArgumentException("Too many request headers");
            boolean clientMarker = false;
            java.util.Iterator<String> keys = supplied.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                String value = supplied.getString(key);
                OzzylApiPolicy.checkedHeader(key, value);
                if ("x-ozzyl-client".equalsIgnoreCase(key)) clientMarker = true;
            }
            if (OzzylApiPolicy.mutating(method) && !clientMarker) {
                throw new IllegalArgumentException("CSRF marker required");
            }
        } catch (Exception ex) {
            call.reject("Invalid native API request");
            return;
        }

        executor.execute(() -> {
            try {
                // The CookieManager is scoped by the exact HTTPS host. JS never receives its value.
                CookieManager cookies = CookieManager.getInstance();
                Request.Builder builder = new Request.Builder().url(uri.toString());
                java.util.Iterator<String> keys = supplied.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    // A body-less DELETE/POST must not be parsed as malformed empty JSON.
                    if (body == null && "content-type".equalsIgnoreCase(key)) continue;
                    builder.header(key, supplied.getString(key));
                }
                String cookie = cookies.getCookie(OzzylApiPolicy.ORIGIN);
                if (cookie != null && !cookie.isEmpty()) builder.header("Cookie", cookie);
                RequestBody requestBody = body == null ? null :
                    RequestBody.create(body, MediaType.parse("application/json; charset=utf-8"));
                if (OzzylApiPolicy.mutating(method) && requestBody == null) {
                    requestBody = RequestBody.create(new byte[0], null);
                }
                builder.method(method, requestBody);
                try (Response response = http.newCall(builder.build()).execute()) {
                    // Do not follow a redirect, including one to a different origin.
                    int status = response.code();
                    String kind = response.header("Content-Type", "");
                    if (status >= 300 && status < 400) {
                        call.reject("Unexpected native API redirect");
                        return;
                    }
                    if (status < 200 || status > 599) {
                        call.reject("Invalid native API status");
                        return;
                    }
                    if (status != 204 && status != 205 &&
                        !(kind.toLowerCase(Locale.ROOT).contains("json") ||
                          kind.toLowerCase(Locale.ROOT).startsWith("text/"))) {
                        call.reject("Native binary API response is not supported");
                        return;
                    }
                    String data = readBounded(response.body());
                    // Only retain the HttpOnly session cookie, never hand Set-Cookie to JS.
                    for (String setCookie : response.headers("Set-Cookie")) {
                        if (setCookie.regionMatches(true, 0, "ozzyl_session=", 0, 14)) {
                            cookies.setCookie(OzzylApiPolicy.ORIGIN, setCookie);
                        }
                    }
                    cookies.flush();
                    JSObject result = new JSObject();
                    result.put("status", status);
                    result.put("data", data);
                    JSObject visibleHeaders = new JSObject();
                    visibleHeaders.put("content-type", kind.isEmpty() ? "application/json" : kind);
                    result.put("headers", visibleHeaders);
                    call.resolve(result);
                }
            } catch (Exception ex) {
                // No exception details, cookies, URLs or request bodies in production logs.
                call.reject("Android API unavailable. Check internet connection and retry manually.");
            }
        });
    }

    private String readBounded(ResponseBody body) throws IOException {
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

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
