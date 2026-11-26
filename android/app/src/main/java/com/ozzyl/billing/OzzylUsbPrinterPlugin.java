package com.ozzyl.billing;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * Android USB Host/OTG transport for the EXISTING ESC/POS receipt raster.
 * No billing, customer, network or financial logic. Explicit printer choice
 * and system USB permission; never automatically resends uncertain output.
 */
@CapacitorPlugin(name = "OzzylUsbPrinter")
public final class OzzylUsbPrinterPlugin extends Plugin {
    private static final String PERMISSION_ACTION = "com.ozzyl.billing.USB_PRINTER_PERMISSION";
    private static final int MAX_BASE64_LENGTH = 5500;
    private static final int TRANSFER_TIMEOUT_MS = 5000;
    private final ExecutorService operations = Executors.newSingleThreadExecutor();
    // The connection is owned by the single USB I/O executor.
    private UsbDeviceConnection connection;
    private UsbInterface claimedInterface;
    private UsbEndpoint bulkOut;
    private int connectedDeviceId = -1;
    private int connectedVendorId = -1;
    private int connectedProductId = -1;
    // Permission response is delivered by the explicit app receiver on main.
    private PluginCall permissionCall;
    private int permissionDeviceId = -1;

    @Override public void load() {
        super.load();
        OzzylUsbPermissionReceiver.attach(this);
    }

    private UsbManager manager() {
        return (UsbManager)getContext().getSystemService(Context.USB_SERVICE);
    }

    private static UsbEndpoint output(UsbInterface iface) {
        for (int i = 0; i < iface.getEndpointCount(); i++) {
            UsbEndpoint endpoint = iface.getEndpoint(i);
            if (endpoint.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK &&
                endpoint.getDirection() == UsbConstants.USB_DIR_OUT) return endpoint;
        }
        return null;
    }

    private static UsbInterface outputInterface(UsbDevice device) {
        // Prefer USB Printer class 7. Vendor-class 255 is discoverable only as
        // an explicitly selected candidate: the operator must verify ESC/POS.
        UsbInterface vendor = null;
        for (int i = 0; i < device.getInterfaceCount(); i++) {
            UsbInterface iface = device.getInterface(i);
            if (output(iface) == null) continue;
            if (iface.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) return iface;
            if (iface.getInterfaceClass() == UsbConstants.USB_CLASS_VENDOR_SPEC && vendor == null)
                vendor = iface;
        }
        return vendor;
    }

    private UsbDevice device(int id) {
        UsbManager usb = manager();
        if (usb == null) return null;
        for (UsbDevice candidate : usb.getDeviceList().values()) {
            if (candidate.getDeviceId() == id && outputInterface(candidate) != null) return candidate;
        }
        return null;
    }

    @PluginMethod public void listAttached(PluginCall call) {
        UsbManager usb = manager();
        JSArray printers = new JSArray();
        if (usb != null) {
            List<UsbDevice> devices = new ArrayList<>(usb.getDeviceList().values());
            devices.sort(Comparator.comparingInt(UsbDevice::getDeviceId));
            for (UsbDevice candidate : devices) {
                UsbInterface iface = outputInterface(candidate);
                if (iface == null) continue;
                JSObject item = new JSObject();
                item.put("deviceId", candidate.getDeviceId());
                item.put("vendorId", candidate.getVendorId());
                item.put("productId", candidate.getProductId());
                item.put("interfaceClass", iface.getInterfaceClass());
                item.put("name", "USB " + candidate.getVendorId() + ":" + candidate.getProductId());
                printers.put(item);
            }
        }
        JSObject result = new JSObject();
        result.put("printers", printers);
        call.resolve(result);
    }

    @PluginMethod public void connect(PluginCall call) {
        Integer id = call.getInt("deviceId");
        if (id == null || id < 0) { call.reject("Choose an attached USB printer"); return; }
        UsbManager usb = manager();
        UsbDevice candidate = device(id);
        if (usb == null || candidate == null) {
            call.reject("Selected USB printer disconnected or lacks Bulk OUT");
            return;
        }
        synchronized (this) {
            if (permissionCall != null) {
                call.reject("USB permission request already pending");
                return;
            }
        }
        if (usb.hasPermission(candidate)) { open(candidate, call); return; }
        if (getActivity() == null) {
            call.reject("USB permission requires a foreground Android screen");
            return;
        }
        synchronized (this) {
            permissionCall = call;
            permissionDeviceId = id;
        }
        try {
            // Immutable and explicitly addressed permission PendingIntent.
            // UsbManager supplies the system-owned permission result extras.
            Intent intent = new Intent(getContext(), OzzylUsbPermissionReceiver.class)
                .setAction(PERMISSION_ACTION);
            PendingIntent permission = PendingIntent.getBroadcast(getContext(), 0, intent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            usb.requestPermission(candidate, permission);
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                boolean expired = false;
                synchronized (OzzylUsbPrinterPlugin.this) {
                    if (permissionCall == call) {
                        permissionCall = null;
                        permissionDeviceId = -1;
                        expired = true;
                    }
                }
                if (expired) call.reject("USB permission timed out; select the printer again");
            }, 30000);
        } catch (Exception ignored) {
            synchronized (this) {
                permissionCall = null;
                permissionDeviceId = -1;
            }
            call.reject("USB permission request could not be opened");
        }
    }

    @SuppressWarnings("deprecation")
    void handlePermissionResult(Intent intent) {
        if (intent == null || !PERMISSION_ACTION.equals(intent.getAction())) return;
        final PluginCall call;
        final int id;
        synchronized (this) {
            call = permissionCall;
            id = permissionDeviceId;
            permissionCall = null;
            permissionDeviceId = -1;
        }
        if (call == null) return;
        UsbDevice selected = device(id);
        UsbDevice reported = intent.getParcelableExtra(UsbManager.EXTRA_DEVICE);
        UsbManager usb = manager();
        if (usb == null || selected == null || reported == null ||
            reported.getDeviceId() != id ||
            reported.getVendorId() != selected.getVendorId() ||
            reported.getProductId() != selected.getProductId() ||
            !usb.hasPermission(selected) ||
            !intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)) {
            call.reject("USB permission denied or printer disconnected");
            return;
        }
        open(selected, call);
    }

    private void open(UsbDevice chosen, PluginCall call) {
        try {
            operations.execute(() -> {
                closeConnection();
                UsbManager usb = manager();
                UsbDevice selected = device(chosen.getDeviceId());
                if (usb == null || selected == null ||
                    selected.getVendorId() != chosen.getVendorId() ||
                    selected.getProductId() != chosen.getProductId() ||
                    !usb.hasPermission(selected)) {
                    call.reject("USB printer authorization or identity changed");
                    return;
                }
                UsbInterface iface = outputInterface(selected);
                if (iface == null) { call.reject("USB Bulk OUT interface missing"); return; }
                UsbDeviceConnection opened = null;
                try {
                    opened = usb.openDevice(selected);
                    if (opened == null || !opened.claimInterface(iface, false))
                        throw new IllegalStateException("USB interface is unavailable");
                    UsbEndpoint target = output(iface);
                    if (target == null) throw new IllegalStateException("USB output endpoint missing");
                    connection = opened;
                    claimedInterface = iface;
                    bulkOut = target;
                    connectedDeviceId = selected.getDeviceId();
                    connectedVendorId = selected.getVendorId();
                    connectedProductId = selected.getProductId();
                    JSObject result = new JSObject();
                    result.put("deviceId", connectedDeviceId);
                    result.put("vendorId", connectedVendorId);
                    result.put("productId", connectedProductId);
                    result.put("interfaceClass", iface.getInterfaceClass());
                    result.put("name", "USB " + connectedVendorId + ":" + connectedProductId);
                    call.resolve(result);
                } catch (Exception ignored) {
                    if (opened != null) opened.close();
                    closeConnection();
                    call.reject("Unable to connect USB printer");
                }
            });
        } catch (RejectedExecutionException ignored) {
            call.reject("USB printer service stopped");
        }
    }

    @PluginMethod public void write(PluginCall call) {
        String encoded = call.getString("base64");
        if (encoded == null || encoded.length() > MAX_BASE64_LENGTH) {
            call.reject("USB ESC/POS packet missing or too large");
            return;
        }
        final byte[] bytes;
        try {
            bytes = Base64.decode(encoded, Base64.DEFAULT);
            OzzylUsbPacketPolicy.validatePacketSize(bytes.length);
        } catch (Exception ignored) {
            call.reject("Invalid USB print packet");
            return;
        }
        try {
            operations.execute(() -> {
                try {
                    UsbDevice selected = device(connectedDeviceId);
                    UsbManager usb = manager();
                    if (connection == null || bulkOut == null || selected == null ||
                        usb == null || !usb.hasPermission(selected) ||
                        selected.getVendorId() != connectedVendorId ||
                        selected.getProductId() != connectedProductId)
                        throw new IllegalStateException("USB printer disconnected or changed");
                    int offset = 0;
                    while (offset < bytes.length) {
                        int sent = connection.bulkTransfer(bulkOut, bytes, offset,
                            bytes.length - offset, TRANSFER_TIMEOUT_MS);
                        offset = OzzylUsbPacketPolicy.advance(offset, bytes.length, sent);
                    }
                    call.resolve();
                } catch (Exception ignored) {
                    closeConnection();
                    call.reject("USB print uncertain or partial. Check paper; reconnect and confirm any reprint");
                }
            });
        } catch (RejectedExecutionException ignored) {
            call.reject("USB printer service stopped");
        }
    }

    @PluginMethod public void disconnect(PluginCall call) {
        final PluginCall pending;
        synchronized (this) {
            pending = permissionCall;
            permissionCall = null;
            permissionDeviceId = -1;
        }
        if (pending != null) pending.reject("USB printer selection cancelled");
        try {
            operations.execute(() -> { closeConnection(); call.resolve(); });
        } catch (RejectedExecutionException ignored) {
            call.reject("USB printer service stopped");
        }
    }

    private void closeConnection() {
        UsbDeviceConnection previous = connection;
        UsbInterface iface = claimedInterface;
        connection = null;
        claimedInterface = null;
        bulkOut = null;
        connectedDeviceId = -1;
        connectedVendorId = -1;
        connectedProductId = -1;
        if (previous != null) {
            if (iface != null) try { previous.releaseInterface(iface); } catch (Exception ignored) {}
            try { previous.close(); } catch (Exception ignored) {}
        }
    }

    @Override protected void handleOnDestroy() {
        OzzylUsbPermissionReceiver.detach(this);
        final PluginCall pending;
        synchronized (this) {
            pending = permissionCall;
            permissionCall = null;
            permissionDeviceId = -1;
        }
        if (pending != null) pending.reject("USB printer screen closed");
        try { operations.execute(this::closeConnection); } catch (RejectedExecutionException ignored) {}
        operations.shutdown();
        super.handleOnDestroy();
    }
}
