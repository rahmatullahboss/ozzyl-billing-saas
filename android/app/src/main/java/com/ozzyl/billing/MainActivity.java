package com.ozzyl.billing;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(OzzylClassicPrinterPlugin.class);
        registerPlugin(OzzylUsbPrinterPlugin.class);
        registerPlugin(OzzylSystemPrintPlugin.class);
        registerPlugin(OzzylNativeApiPlugin.class);
        registerPlugin(OzzylGoogleAuthPlugin.class);
        registerPlugin(OzzylReportExportPlugin.class);
        registerPlugin(OzzylNativeMediaPlugin.class);
        registerPlugin(OzzylNativeScannerPlugin.class);
        registerPlugin(OzzylGuestInvoicePrintPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
