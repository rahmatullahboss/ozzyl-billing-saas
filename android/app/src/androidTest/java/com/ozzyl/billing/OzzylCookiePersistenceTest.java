package com.ozzyl.billing;

import android.webkit.CookieManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/**
 * Emulator-only synthetic fixture. Do not use merchant credentials or live
 * user accounts. Run storeFixture, force-stop, then persistedAfterRestart.
 */
@RunWith(AndroidJUnit4.class)
public class OzzylCookiePersistenceTest {
    private static final String HOST = "https://billing.ozzyl.com/";
    private static final String FIXTURE = "ozzyl_session=ozzyl_android_emulator_qa_only_20261110";

    @Test public void storeFixture() {
        CookieManager manager = CookieManager.getInstance();
        manager.setAcceptCookie(true);
        String existing = manager.getCookie(HOST);
        if (existing != null && existing.contains("ozzyl_session=")) {
            assertTrue("Refusing to overwrite a non-QA Android session", existing.contains(FIXTURE));
        }
        manager.setCookie(HOST, FIXTURE + "; Path=/; Max-Age=1800; HttpOnly; Secure; SameSite=Lax");
        manager.flush();
        String cookies = manager.getCookie(HOST);
        assertNotNull("Test cookie must be present", cookies);
        assertTrue("Synthetic cookie missing", cookies.contains(FIXTURE));
    }

    @Test public void persistedAfterRestart() {
        String cookies = CookieManager.getInstance().getCookie(HOST);
        assertNotNull("Test cookie did not survive app process restart", cookies);
        assertTrue("Synthetic session cookie not persisted", cookies.contains(FIXTURE));
        // Clean only the test fixture, never clear an actual merchant account.
        CookieManager.getInstance().setCookie(HOST, "ozzyl_session=; Path=/; Max-Age=0; HttpOnly; Secure");
        CookieManager.getInstance().flush();
    }
}
