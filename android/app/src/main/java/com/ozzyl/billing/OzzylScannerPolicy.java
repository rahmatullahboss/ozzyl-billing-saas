package com.ozzyl.billing;

import java.util.Locale;

/** Restrict checkout scans to Ozzyl product and Smart Pack/Shelf codes. */
final class OzzylScannerPolicy {
    private OzzylScannerPolicy(){}
    static String normalize(String raw){
        if(raw==null||raw.length()>128)return null;
        String text=raw.trim().toUpperCase(Locale.ROOT);
        if(text.startsWith("]C0"))text=text.substring(3);
        return text.matches("^(?:O[0-9]{6,12}|B[0-9A-F]{16})$")?text:null;
    }
}
