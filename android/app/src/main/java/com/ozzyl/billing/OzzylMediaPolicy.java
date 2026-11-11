package com.ozzyl.billing;

import java.net.URI;

/** Builds ONLY shop-scoped product image APIs. Never accepts storage object keys. */
final class OzzylMediaPolicy {
    static final int MAX_WEBP_BYTES=512*1024;
    static final String UUID=
        "(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";
    private OzzylMediaPolicy(){}
    static URI imageUri(String shopId,String productId){
        if(shopId==null||productId==null||!shopId.matches(UUID)||!productId.matches(UUID))
            throw new IllegalArgumentException("Invalid shop or product");
        return OzzylApiPolicy.checkedUri(OzzylApiPolicy.ORIGIN+"/api/shops/"+
            shopId+"/products/"+productId+"/image");
    }
    static void validateImage(byte[] bytes){
        if(bytes==null||bytes.length<16||bytes.length>MAX_WEBP_BYTES||
            bytes[0]!='R'||bytes[1]!='I'||bytes[2]!='F'||bytes[3]!='F'||
            bytes[8]!='W'||bytes[9]!='E'||bytes[10]!='B'||bytes[11]!='P')
            throw new IllegalArgumentException("Invalid WebP image data");
    }
    static void validateKey(String key){
        if(key==null||!key.matches("^[A-Za-z0-9._:-]{1,128}$"))
            throw new IllegalArgumentException("Invalid idempotency key");
    }
}
