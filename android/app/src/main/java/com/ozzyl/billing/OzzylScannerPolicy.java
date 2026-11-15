package com.ozzyl.billing;

import java.util.Locale;

/** Match shared web policy: Ozzyl internal product, Smart Pack/Shelf, and
 * checksum-valid EAN/UPC/GTIN. Server resolves the shop-scoped identity.
 */
final class OzzylScannerPolicy {
    private OzzylScannerPolicy(){}
    static String normalize(String raw,boolean allowSellingUnits){
        String legacy=normalize(raw);
        if(legacy!=null)return legacy;
        if(!allowSellingUnits||raw==null||raw.length()>128)return null;
        String code=raw.trim();
        // Native scanner is a read-only locator; final server checkout authorizes
        // selected unit, current price, conversion and physical stock.
        return code.matches("^[A-Za-z0-9_-]{1,128}$")?code:null;
    }
    static String normalize(String raw){
        if(raw==null||raw.length()>128)return null;
        String text=raw.trim().toUpperCase(Locale.ROOT);
        if(text.matches("^\\](?:C[01]|E[0-4]|A0|Q[0-4]).+"))text=text.substring(3);
        if(text.matches("^(?:O[0-9]{6,12}|B[0-9A-F]{16})$"))return text;
        if(!text.matches("^(?:[0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$"))return null;
        int sum=0,weight=3;
        for(int i=text.length()-2;i>=0;i--){
            sum+=(text.charAt(i)-'0')*weight;
            weight=weight==3?1:3;
        }
        if((10-sum%10)%10!=text.charAt(text.length()-1)-'0')return null;
        return "00000000000000".substring(0,14-text.length())+text;
    }
}
