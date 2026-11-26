package com.ozzyl.billing;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import java.lang.ref.WeakReference;

/** Package-private explicit PendingIntent receiver; not exported. */
public final class OzzylUsbPermissionReceiver extends BroadcastReceiver {
    private static WeakReference<OzzylUsbPrinterPlugin> active = new WeakReference<>(null);

    static synchronized void attach(OzzylUsbPrinterPlugin plugin) {
        active = new WeakReference<>(plugin);
    }
    static synchronized void detach(OzzylUsbPrinterPlugin plugin) {
        if (active.get() == plugin) active.clear();
    }
    @Override public void onReceive(Context context, Intent intent) {
        OzzylUsbPrinterPlugin plugin;
        synchronized (OzzylUsbPermissionReceiver.class) {
            plugin = active.get();
        }
        if (plugin != null) plugin.handlePermissionResult(intent);
    }
}
