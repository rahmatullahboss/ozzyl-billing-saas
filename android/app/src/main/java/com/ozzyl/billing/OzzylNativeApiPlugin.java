package com.ozzyl.billing;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.URI;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import okhttp3.OkHttpClient;

/**
 * Android-only, production-host-pinned JSON API adapter.
 * Validation occurs before invoking the cookie-backed transport.
 * No arbitrary URLs, redirects, implicit retries, or JS-visible cookie values.
 */
@CapacitorPlugin(name = "OzzylNativeApi")
public final class OzzylNativeApiPlugin extends Plugin {
    private final ExecutorService executor = Executors.newFixedThreadPool(4);
    private final OzzylNativeHttpTransport transport = new OzzylNativeHttpTransport(
        new OkHttpClient.Builder()
            .followRedirects(false).followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .connectTimeout(12, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(20, java.util.concurrent.TimeUnit.SECONDS)
            .build()
    );

    @PluginMethod
    public void request(PluginCall call) {
        final URI uri;
        final String method;
        final String body = call.getString("data");
        final JSObject supplied = call.getObject("headers", new JSObject());
        try {
            uri = OzzylApiPolicy.checkedUri(call.getString("url"));
            method = OzzylApiPolicy.checkedMethod(call.getString("method", "GET"));
            OzzylApiPolicy.checkedBody(uri, method, body);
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
                OzzylNativeHttpTransport.Result result=transport.execute(uri,method,body,supplied);
                JSObject visibleHeaders = new JSObject();
                visibleHeaders.put("content-type",result.contentType);
                JSObject output = new JSObject();
                output.put("status",result.status);
                output.put("data",result.data);
                output.put("headers",visibleHeaders);
                call.resolve(output);
            } catch (Exception ex) {
                // Never expose request bodies, session tokens, or remote host details.
                call.reject("Android API unavailable. Check internet connection and retry manually.");
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
