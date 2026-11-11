package com.ozzyl.billing;

import static org.junit.Assert.*;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

public class OzzylPrintSpoolCopyTest {
    private static byte[] pdf() {
        byte[] data = new byte[20000];
        for (int i=0; i<data.length; i++) data[i]=(byte)(i%256);
        data[0]='%';data[1]='P';data[2]='D';data[3]='F';data[4]='-';
        return data;
    }

    private static class Probe extends OutputStream {
        final ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        boolean closed=false, flushed=false, failWrite=false, failClose=false;
        int writeCalls=0;
        @Override public void write(int b) throws IOException {
            if (failWrite) throw new IOException("Simulated printer destination failure");
            bytes.write(b);writeCalls++;
        }
        @Override public void write(byte[] b,int offset,int size) throws IOException {
            if (failWrite) throw new IOException("Simulated printer destination failure");
            bytes.write(b,offset,size);writeCalls++;
        }
        @Override public void flush() { flushed=true; }
        @Override public void close() throws IOException {
            closed=true;
            if(failClose)throw new IOException("Simulated close failure");
        }
    }

    @Test public void completedSpoolClosesDescriptorAndRetainsExactBytes() {
        Probe dest=new Probe();
        byte[] data=pdf();
        assertEquals(OzzylPrintSpoolCopy.Outcome.COMPLETED,
            OzzylPrintSpoolCopy.copy(data,dest,()->false));
        assertTrue(dest.closed);
        assertTrue(dest.flushed);
        assertArrayEquals(data,dest.bytes.toByteArray());
    }

    @Test public void alreadyCancelledSpoolClosesWithoutWriting() {
        Probe dest=new Probe();
        assertEquals(OzzylPrintSpoolCopy.Outcome.CANCELLED,
            OzzylPrintSpoolCopy.copy(pdf(),dest,()->true));
        assertTrue(dest.closed);
        assertEquals(0,dest.writeCalls);
        assertFalse(dest.flushed);
    }

    @Test public void midPacketCancelNeverReportsSuccessAndClosesDescriptor() {
        Probe dest=new Probe();
        AtomicInteger checks=new AtomicInteger(0);
        assertEquals(OzzylPrintSpoolCopy.Outcome.CANCELLED,
            OzzylPrintSpoolCopy.copy(pdf(),dest,()->checks.incrementAndGet()>=2));
        assertTrue(dest.closed);
        assertEquals(8192,dest.bytes.size());
        assertFalse(dest.flushed);
    }

    @Test public void brokenDestinationOrCloseCannotReportSuccess() {
        Probe writeFailure=new Probe();
        writeFailure.failWrite=true;
        assertEquals(OzzylPrintSpoolCopy.Outcome.FAILED,
            OzzylPrintSpoolCopy.copy(pdf(),writeFailure,()->false));
        assertTrue(writeFailure.closed);

        Probe closeFailure=new Probe();
        closeFailure.failClose=true;
        assertEquals(OzzylPrintSpoolCopy.Outcome.FAILED,
            OzzylPrintSpoolCopy.copy(pdf(),closeFailure,()->false));
        assertTrue(closeFailure.closed);
    }

    @Test public void invalidDocumentDoesNotLeakTheDescriptor() {
        Probe dest=new Probe();
        assertEquals(OzzylPrintSpoolCopy.Outcome.FAILED,
            OzzylPrintSpoolCopy.copy(new byte[0],dest,()->false));
        assertTrue(dest.closed);
        assertEquals(0,dest.writeCalls);
    }
}
