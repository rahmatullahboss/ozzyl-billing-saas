package com.ozzyl.billing;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Paired Bluetooth Classic SPP ESC/POS adapter.
 *
 * Never scans or pairs arbitrary devices; explicit user choice is required.
 * Never retries or automatically resends a print job: a failing write may have
 * already printed part of a financial receipt.
 */
@CapacitorPlugin(
    name = "OzzylClassicPrinter",
    permissions = {
        @Permission(strings = {Manifest.permission.BLUETOOTH_CONNECT}, alias = "connect")
    }
)
public class OzzylClassicPrinterPlugin extends Plugin {
    private static final UUID SERIAL_PORT = UUID.fromString("00001101-0000-1000-8000-00805f9b34fb");
    private static final int MAX_CHUNK_BYTES = 4096;
    private final ExecutorService operations = Executors.newSingleThreadExecutor();
    private BluetoothSocket socket;
    private String printerAddress;
    private String printerName;

    private BluetoothAdapter adapter() {
        BluetoothManager manager = (BluetoothManager) getContext().getSystemService(android.content.Context.BLUETOOTH_SERVICE);
        return manager == null ? null : manager.getAdapter();
    }

    private boolean permitted() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || getPermissionState("connect") == PermissionState.GRANTED;
    }

    @PluginMethod
    public void listPaired(PluginCall call) {
        if (!permitted()) {
            requestPermissionForAlias("connect", call, "onListPermission");
            return;
        }
        listPairedInternal(call);
    }

    @PermissionCallback
    private void onListPermission(PluginCall call) {
        if (!permitted()) { call.reject("Bluetooth permission denied"); return; }
        listPairedInternal(call);
    }

    private void listPairedInternal(PluginCall call) {
        operations.execute(() -> {
            try {
                BluetoothAdapter bluetooth = adapter();
                if (bluetooth == null || !bluetooth.isEnabled()) {
                    call.reject("Enable Bluetooth before selecting a paired printer");
                    return;
                }
                Set<BluetoothDevice> bonded = bluetooth.getBondedDevices();
                List<BluetoothDevice> devices = new ArrayList<>(bonded);
                Collections.sort(devices, (a,b) -> {
                    String nameA = a.getName() == null ? "" : a.getName();
                    String nameB = b.getName() == null ? "" : b.getName();
                    return nameA.compareToIgnoreCase(nameB);
                });
                JSArray printers = new JSArray();
                for (BluetoothDevice device : devices) {
                    JSObject printer = new JSObject();
                    printer.put("name", device.getName() == null ? "Paired Bluetooth printer" : device.getName());
                    printer.put("address", device.getAddress());
                    printers.put(printer);
                }
                JSObject result = new JSObject();
                result.put("printers", printers);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Cannot list paired Bluetooth devices", e);
            }
        });
    }

    @PluginMethod
    public void connect(PluginCall call) {
        if (!permitted()) {
            requestPermissionForAlias("connect", call, "onConnectPermission");
            return;
        }
        connectInternal(call);
    }

    @PermissionCallback
    private void onConnectPermission(PluginCall call) {
        if (!permitted()) { call.reject("Bluetooth permission denied"); return; }
        connectInternal(call);
    }

    private void connectInternal(PluginCall call) {
        String selected = call.getString("address");
        if (selected == null || !selected.matches("(?i)^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$")) {
            call.reject("Invalid paired Bluetooth address");
            return;
        }
        operations.execute(() -> {
            BluetoothSocket candidate = null;
            try {
                BluetoothAdapter bluetooth = adapter();
                if (bluetooth == null || !bluetooth.isEnabled()) throw new IllegalStateException("Bluetooth is turned off");
                BluetoothDevice chosen = null;
                for (BluetoothDevice device : bluetooth.getBondedDevices()) {
                    if (selected.equalsIgnoreCase(device.getAddress())) { chosen = device; break; }
                }
                if (chosen == null) throw new SecurityException("Printer is not already paired");
                closeSocket();
                candidate = chosen.createRfcommSocketToServiceRecord(SERIAL_PORT);
                candidate.connect();
                socket = candidate;
                printerAddress = chosen.getAddress();
                printerName = chosen.getName();
                JSObject result = new JSObject();
                result.put("name", printerName == null ? "Classic Bluetooth printer" : printerName);
                result.put("address", printerAddress);
                call.resolve(result);
            } catch (Exception e) {
                if (candidate != null) try { candidate.close(); } catch (Exception ignored) {}
                call.reject("Bluetooth Classic SPP connect failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        String encoded = call.getString("base64");
        if (encoded == null || encoded.length() > 5500) {
            call.reject("Print packet is missing or exceeds 4096 bytes");
            return;
        }
        byte[] data;
        try {
            data = Base64.decode(encoded, Base64.DEFAULT);
            if (data.length < 1 || data.length > MAX_CHUNK_BYTES) throw new IllegalArgumentException("Invalid packet size");
        } catch (Exception e) {
            call.reject("Invalid print data");
            return;
        }
        operations.execute(() -> {
            try {
                if (socket == null || !socket.isConnected()) throw new IllegalStateException("Printer is disconnected");
                OutputStream output = socket.getOutputStream();
                output.write(data);
                output.flush();
                call.resolve();
            } catch (Exception e) {
                closeSocket();
                call.reject("Printer write failed; a partial receipt may have printed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        operations.execute(() -> {
            closeSocket();
            call.resolve();
        });
    }

    private void closeSocket() {
        BluetoothSocket old = socket;
        socket = null;
        printerAddress = null;
        printerName = null;
        if (old != null) try { old.close(); } catch (Exception ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        closeSocket();
        operations.shutdownNow();
        super.handleOnDestroy();
    }
}
