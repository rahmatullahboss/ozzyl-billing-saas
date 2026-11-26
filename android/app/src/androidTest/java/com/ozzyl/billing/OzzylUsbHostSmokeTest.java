package com.ozzyl.billing;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.hardware.usb.UsbManager;
import android.os.Build;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Emulator-safe checks; does NOT attest an attached physical OTG printer. */
@RunWith(AndroidJUnit4.class)
public final class OzzylUsbHostSmokeTest {
    @Test public void usbHostManifestAndTransportAreAvailable() throws Exception {
        Context ctx = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertNotNull(ctx.getSystemService(Context.USB_SERVICE));
        ActivityInfo receiver = ctx.getPackageManager().getReceiverInfo(
            new ComponentName(ctx, OzzylUsbPermissionReceiver.class), 0);
        assertFalse("USB permission receiver must not be exported",receiver.exported);
        assertTrue("USB receiver must be enabled",receiver.enabled);
        assertTrue("Capacitor minSdk must support USB Host",Build.VERSION.SDK_INT >= 24);
        // Emulators can report no USB Host feature and no USB devices.
        // Source/manifest and permission safety are the only claims here.
    }

    private boolean jsTrue(ActivityScenario<MainActivity> scenario, String code) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicBoolean value = new AtomicBoolean(false);
        scenario.onActivity(activity -> {
            if (activity.getBridge() == null || activity.getBridge().getWebView() == null) {
                done.countDown();
                return;
            }
            activity.getBridge().getWebView().evaluateJavascript(code, answer -> {
                value.set("true".equals(answer));
                done.countDown();
            });
        });
        assertTrue("USB WebView QA evaluation timed out",done.await(4,TimeUnit.SECONDS));
        return value.get();
    }

    @Test public void bundledWebviewCallsNativeUsbDiscoveryWithoutAnAttachedPrinter() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            boolean ready = false;
            for (int i = 0; i < 30; i++) {
                if (jsTrue(scenario,
                    "!!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.OzzylUsbPrinter)")) {
                    ready = true;break;
                }
                Thread.sleep(400);
            }
            assertTrue("Bundled USB Capacitor plugin not registered",ready);
            assertTrue(jsTrue(scenario,
                "(function(){window.__ozzylUsbProbe=null;" +
                "window.Capacitor.Plugins.OzzylUsbPrinter.listAttached()" +
                ".then(r=>{window.__ozzylUsbProbe=Array.isArray(r.printers);})" +
                ".catch(()=>{window.__ozzylUsbProbe=false;});return true;})()"));
            boolean result = false;
            for (int i=0;i<25;i++) {
                if (jsTrue(scenario,"window.__ozzylUsbProbe===true")) {
                    result=true;break;
                }
                Thread.sleep(400);
            }
            assertTrue("USB Host discovery bridge failed without physical printer",result);
        }
    }
}
