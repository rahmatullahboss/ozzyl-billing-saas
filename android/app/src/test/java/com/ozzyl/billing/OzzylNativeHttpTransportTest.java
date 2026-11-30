package com.ozzyl.billing;

import org.junit.Test;
import static org.junit.Assert.assertEquals;

public final class OzzylNativeHttpTransportTest {
    @Test
    public void forwardsOnlySessionAndGoogleNonceCookies() {
        assertEquals(
            "ozzyl_session=session-value; ozzyl_google_nonce=nonce-value",
            OzzylNativeHttpTransport.allowedCookieHeader(
                "analytics=ignored; ozzyl_session=session-value; other=ignored; ozzyl_google_nonce=nonce-value"
            )
        );
    }

    @Test
    public void rejectsNullMalformedAndUnknownCookieHeaders() {
        assertEquals("", OzzylNativeHttpTransport.allowedCookieHeader(null));
        assertEquals("", OzzylNativeHttpTransport.allowedCookieHeader(""));
        assertEquals("", OzzylNativeHttpTransport.allowedCookieHeader("broken; =empty; other=value"));
    }
}
