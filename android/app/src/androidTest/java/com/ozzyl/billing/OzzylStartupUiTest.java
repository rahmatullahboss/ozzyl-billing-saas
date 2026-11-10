package com.ozzyl.billing;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/**
 * Real Android 15 WebView smoke without merchant credentials.
 * Uses only read-only public-config and intentionally unauthenticated /api/me.
 * Does not log any API bodies, token values, or customer information.
 */
@RunWith(AndroidJUnit4.class)
public class OzzylStartupUiTest {
    private boolean jsTrue(ActivityScenario<MainActivity> scenario, String expression) throws Exception {
        CountDownLatch latch = new CountDownLatch(1);
        AtomicBoolean outcome = new AtomicBoolean(false);
        scenario.onActivity(activity -> {
            if (activity.getBridge() == null || activity.getBridge().getWebView() == null) {
                latch.countDown();
                return;
            }
            activity.getBridge().getWebView().evaluateJavascript(expression, value -> {
                outcome.set("true".equals(value));
                latch.countDown();
            });
        });
        assertTrue("WebView JS evaluation unavailable", latch.await(4, TimeUnit.SECONDS));
        return outcome.get();
    }

    private boolean eventually(ActivityScenario<MainActivity> scenario, String expression) throws Exception {
        for (int attempt = 0; attempt < 25; attempt++) {
            if (jsTrue(scenario, expression)) return true;
            Thread.sleep(500);
        }
        return false;
    }

    @Test public void renderedLoginScreenAndPublicApiAreUsable() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            assertTrue("Native login page did not render",
                eventually(scenario, "!!document.querySelector('.auth-page') && !!document.querySelector('input[type=password]')"));

            jsTrue(scenario, "(function(){window.__ozzylQaApi = null;" +
                "Promise.all([fetch('/api/public-config'),fetch('/api/me')])" +
                ".then(r => {window.__ozzylQaApi = r[0].status===200 && r[1].status===401;})" +
                ".catch(()=>{window.__ozzylQaApi=false;});return true;})()");
            assertTrue("Android native JSON transport did not return 200/401",
                eventually(scenario, "window.__ozzylQaApi === true"));
        }
    }
}
