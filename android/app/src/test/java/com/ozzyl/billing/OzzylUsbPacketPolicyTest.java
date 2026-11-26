package com.ozzyl.billing;

import org.junit.Test;
import static org.junit.Assert.*;

public final class OzzylUsbPacketPolicyTest {
    @Test public void packetBoundsAreStrict() {
        OzzylUsbPacketPolicy.validatePacketSize(1);
        OzzylUsbPacketPolicy.validatePacketSize(4096);
        for (int n : new int[]{0,-1,4097,8192}) {
            try { OzzylUsbPacketPolicy.validatePacketSize(n); fail("Allowed "+n); }
            catch (IllegalArgumentException expected) {}
        }
    }

    @Test public void partialAcknowledgmentsAdvanceOnlyTheUnsentSuffix() {
        assertEquals(8,OzzylUsbPacketPolicy.advance(0,32,8));
        assertEquals(32,OzzylUsbPacketPolicy.advance(8,32,24));
        for (int n : new int[]{-1,0,33,5000}) {
            try { OzzylUsbPacketPolicy.advance(0,32,n); fail("Allowed "+n); }
            catch (IllegalStateException expected) {}
        }
        try { OzzylUsbPacketPolicy.advance(32,32,1); fail(); }
        catch (IllegalStateException expected) {}
    }
}
