package com.ozzyl.billing;

import org.junit.Test;
import static org.junit.Assert.*;

public final class OzzylScannerPolicyTest {
    @Test public void selectedUnitBarcodeRequiresExplicitNativeRollout(){
        assertNull(OzzylScannerPolicy.normalize("MUS_BOX_12"));
        assertEquals("MUS_BOX_12",OzzylScannerPolicy.normalize("MUS_BOX_12",true));
        assertEquals("MUS-Box_12",OzzylScannerPolicy.normalize("MUS-Box_12",true));
        assertEquals("O123456",OzzylScannerPolicy.normalize("o123456",true));
        assertNull(OzzylScannerPolicy.normalize("https://not-allowed",true));
        assertNull(OzzylScannerPolicy.normalize("MUS_BOX_12\\nWRONG",true));
    }
    @Test public void acceptsInternalAndCheckedManufacturerBarcodes(){
        assertEquals("O123456",OzzylScannerPolicy.normalize("o123456"));
        assertEquals("O987654321012",OzzylScannerPolicy.normalize(" ]C0o987654321012 "));
        assertEquals("B0123456789ABCDEF",OzzylScannerPolicy.normalize("b0123456789abcdef"));
        assertEquals("B0123456789ABCDEF",OzzylScannerPolicy.normalize("]C1B0123456789ABCDEF"));
        assertEquals("B0123456789ABCDEF",OzzylScannerPolicy.normalize("]Q3B0123456789ABCDEF"));
        assertEquals("O123456",OzzylScannerPolicy.normalize("]C1O123456"));
        assertEquals("00036000291452",OzzylScannerPolicy.normalize("036000291452"));
        assertEquals("00036000291452",OzzylScannerPolicy.normalize("]E00036000291452"));
        assertEquals("00000096385074",OzzylScannerPolicy.normalize("96385074"));
        for(String value:new String[]{
            "0123456789013","036000291453","https://example.invalid","O12345","O1234567890123",
            "BEGIN:VCARD","O123456\nO654321","javascript:alert(1)",null
        })assertNull(OzzylScannerPolicy.normalize(value));
    }
}
