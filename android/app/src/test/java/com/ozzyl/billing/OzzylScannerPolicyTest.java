package com.ozzyl.billing;

import org.junit.Test;
import static org.junit.Assert.*;

public final class OzzylScannerPolicyTest {
    @Test public void acceptsShopLabelsOnly(){
        assertEquals("O123456",OzzylScannerPolicy.normalize("o123456"));
        assertEquals("O987654321012",OzzylScannerPolicy.normalize(" ]C0o987654321012 "));
        assertEquals("B0123456789ABCDEF",OzzylScannerPolicy.normalize("b0123456789abcdef"));
        for(String value:new String[]{
            "0123456789012","https://example.invalid","O12345","O1234567890123",
            "BEGIN:VCARD","O123456\nO654321","javascript:alert(1)",null
        })assertNull(OzzylScannerPolicy.normalize(value));
    }
}
