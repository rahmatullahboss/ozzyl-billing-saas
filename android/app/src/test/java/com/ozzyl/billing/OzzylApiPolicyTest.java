package com.ozzyl.billing;

import org.junit.Test;
import static org.junit.Assert.*;

public class OzzylApiPolicyTest {
    @Test public void allowsOnlyPinnedHttpsApiOrigin() {
        assertEquals("billing.ozzyl.com", OzzylApiPolicy.checkedUri("https://billing.ozzyl.com/api/me").getHost());
        assertEquals("/api/shops/id/bills", OzzylApiPolicy.checkedUri("https://billing.ozzyl.com/api/shops/id/bills").getPath());
        for (String url : new String[] {
            "http://billing.ozzyl.com/api/me","https://evil.example/api/me",
            "https://billing.ozzyl.com.evil.example/api/me",
            "https://user@billing.ozzyl.com/api/me",
            "https://billing.ozzyl.com:444/api/me",
            "https://billing.ozzyl.com/api/../admin",
            "https://billing.ozzyl.com/api/%2f%2fevil",
            "https://billing.ozzyl.com/not-api/me",
            "https://billing.ozzyl.com/api/me#secret"
        }) {
            try { OzzylApiPolicy.checkedUri(url); fail("Allowed "+url); }
            catch (IllegalArgumentException expected) {}
        }
    }
    @Test public void permitsCsrfAndIdempotencyButNoCookieHeader() {
        OzzylApiPolicy.checkedHeader("X-Ozzyl-Client", "1");
        OzzylApiPolicy.checkedHeader("idempotency-key", "billing-20261110:7e9");
        OzzylApiPolicy.checkedHeader("Content-Type", "application/json; charset=utf-8");
        for (String name : new String[]{"Cookie","Authorization","Origin","Host","Referer","Location"}) {
            try { OzzylApiPolicy.checkedHeader(name, "secret"); fail("Allowed "+name); }
            catch (IllegalArgumentException expected) {}
        }
    }
    @Test public void rejectsBadMethodsAndFinancialPayloads() {
        assertEquals("PATCH", OzzylApiPolicy.checkedMethod("PATCH"));
        try { OzzylApiPolicy.checkedMethod("TRACE"); fail(); } catch (IllegalArgumentException expected) {}
        try { OzzylApiPolicy.checkedBody("GET","something"); fail(); } catch (IllegalArgumentException expected) {}
        try { OzzylApiPolicy.checkedBody("POST","x".repeat(262145)); fail(); } catch (IllegalArgumentException expected) {}
    }
}
