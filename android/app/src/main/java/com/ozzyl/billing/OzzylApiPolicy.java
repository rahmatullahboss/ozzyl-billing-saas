package com.ozzyl.billing;

import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * Source-controlled allowlist for the private Android billing API.
 * No arbitrary destinations, cleartext, redirects, credentials or custom Cookie headers.
 */
final class OzzylApiPolicy {
    static final String ORIGIN = "https://billing.ozzyl.com";
    static final int MAX_REQUEST_BYTES = 256 * 1024;
    static final int MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

    private OzzylApiPolicy() {}

    static URI checkedUri(String raw) {
        if (raw == null || raw.length() > 4096 || raw.indexOf('\\') >= 0) {
            throw new IllegalArgumentException("Invalid native API URL");
        }
        try {
            URI uri = new URI(raw);
            String path = uri.getRawPath();
            if (!"https".equals(uri.getScheme()) ||
                !"billing.ozzyl.com".equals(uri.getHost()) ||
                (uri.getPort() != -1 && uri.getPort() != 443) ||
                uri.getRawUserInfo() != null || uri.getRawFragment() != null ||
                path == null || !path.startsWith("/api/") ||
                path.contains("//") || !uri.normalize().getRawPath().equals(path)) {
                throw new IllegalArgumentException("Native API destination denied");
            }
            // Encoded slashes or backslashes must not bypass the app's API-prefix boundary.
            String lowerPath = path.toLowerCase(Locale.ROOT);
            if (lowerPath.contains("%2f") || lowerPath.contains("%5c") ||
                lowerPath.contains("%2e")) {
                throw new IllegalArgumentException("Encoded path ambiguity denied");
            }
            return uri;
        } catch (URISyntaxException ex) {
            throw new IllegalArgumentException("Invalid native API URL");
        }
    }

    static String checkedMethod(String raw) {
        if (raw == null) throw new IllegalArgumentException("Missing method");
        switch (raw) {
            case "GET": case "POST": case "PUT": case "PATCH": case "DELETE": return raw;
            default: throw new IllegalArgumentException("Unsupported native API method");
        }
    }

    static boolean mutating(String method) {
        return !"GET".equals(method);
    }

    static void checkedHeader(String name, String value) {
        if (name == null || value == null || value.length() > 256 ||
            value.indexOf('\r') != -1 || value.indexOf('\n') != -1) {
            throw new IllegalArgumentException("Invalid native API header");
        }
        String key = name.toLowerCase(Locale.ROOT);
        switch (key) {
            case "content-type":
                if (!value.toLowerCase(Locale.ROOT).matches("^application/json(?:;\\s*charset=utf-8)?$")) {
                    throw new IllegalArgumentException("Only JSON API writes are supported");
                }
                return;
            case "x-ozzyl-client":
                if (!"1".equals(value)) throw new IllegalArgumentException("Invalid CSRF marker");
                return;
            case "idempotency-key":
                if (!value.matches("^[A-Za-z0-9._:-]{1,128}$")) {
                    throw new IllegalArgumentException("Invalid idempotency key");
                }
                return;
            case "accept":
                if (!value.toLowerCase(Locale.ROOT).matches("^(application/json|\\*/\\*|application/json,\\s*\\*/\\*)$")) {
                    throw new IllegalArgumentException("Invalid Accept header");
                }
                return;
            case "if-match":
            case "if-none-match":
                if (value.isEmpty()) throw new IllegalArgumentException("Empty conditional header");
                return;
            default:
                // In particular, block Cookie, Authorization, Origin, Host and redirects.
                throw new IllegalArgumentException("Native API header not allowlisted");
        }
    }

    static void checkedBody(String method, String body) {
        if ("GET".equals(method) && body != null && !body.isEmpty()) {
            throw new IllegalArgumentException("GET body denied");
        }
        if (body != null && body.getBytes(StandardCharsets.UTF_8).length > MAX_REQUEST_BYTES) {
            throw new IllegalArgumentException("Native request too large");
        }
    }
}
