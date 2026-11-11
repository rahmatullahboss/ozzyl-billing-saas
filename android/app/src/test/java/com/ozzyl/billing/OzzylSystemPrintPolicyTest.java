package com.ozzyl.billing;

import static org.junit.Assert.*;
import java.io.File;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class OzzylSystemPrintPolicyTest {
    @Rule public TemporaryFolder folder = new TemporaryFolder();

    @Test public void onlyExactPrivateTicketBasenamesAndPaperTypes() {
        assertTrue(OzzylSystemPrintPolicy.allowedFileName("ozzyl-ticket-1762860000000-abcdef12.pdf"));
        assertTrue(OzzylSystemPrintPolicy.allowedFileName("ozzyl-ticket-1762860000000.pdf"));
        assertFalse(OzzylSystemPrintPolicy.allowedFileName("../ozzyl-ticket-1762860000000.pdf"));
        assertFalse(OzzylSystemPrintPolicy.allowedFileName("ozzyl-labels-1-1762860000000.pdf"));
        assertFalse(OzzylSystemPrintPolicy.allowedFileName("ozzyl-ticket-1762860000000-abcdef12.txt"));
        assertFalse(OzzylSystemPrintPolicy.allowedFileName(null));
        for(String paper:new String[]{"POS58","POS80","A4","A5","LETTER"})
            assertTrue(OzzylSystemPrintPolicy.allowedPaper(paper));
        assertFalse(OzzylSystemPrintPolicy.allowedPaper("EXTERNAL"));
        assertFalse(OzzylSystemPrintPolicy.allowedPaper(null));
    }

    @Test public void printFileMustBeExistingPrivateValidPdf() throws Exception {
        File file=folder.newFile("ozzyl-ticket-1762860000000-abcdef12.pdf");
        Files.write(file.toPath(),"%PDF-1.4\n".getBytes(StandardCharsets.US_ASCII));
        assertEquals(file.getCanonicalFile(),
            OzzylSystemPrintPolicy.verifiedPdf(folder.getRoot(),file.getName()).getCanonicalFile());
        Files.write(file.toPath(),"not pdf".getBytes(StandardCharsets.US_ASCII));
        try {
            OzzylSystemPrintPolicy.verifiedPdf(folder.getRoot(),file.getName());
            fail("Invalid PDF must be rejected");
        } catch(java.io.IOException expected) {}
        try {
            OzzylSystemPrintPolicy.verifiedPdf(folder.getRoot(),"../"+file.getName());
            fail("Traversal must be rejected");
        } catch(java.io.IOException expected) {}
    }
    @Test public void frozenTicketDoesNotChangeOrDisappearDuringPrintDialog() throws Exception {
        File file=folder.newFile("ozzyl-ticket-1762860000001-aabbccdd.pdf");
        byte[] original="%PDF-1.4\\nORIGINAL".replace("\\n","\n").getBytes(StandardCharsets.US_ASCII);
        Files.write(file.toPath(),original);
        byte[] frozen=OzzylSystemPrintPolicy.snapshotPdf(folder.getRoot(),file.getName());
        assertArrayEquals(original,frozen);
        // Another export can overwrite/delete the private file while the Android
        // chooser remains open; a pending print job must use the original snapshot.
        Files.write(file.toPath(),"%PDF-1.4\\nREPLACED".replace("\\n","\n").getBytes(StandardCharsets.US_ASCII));
        assertArrayEquals(original,frozen);
        Files.delete(file.toPath());
        assertArrayEquals(original,frozen);
        try {
            OzzylSystemPrintPolicy.snapshotPdf(folder.getRoot(),file.getName());
            fail("A newly opened dialog must reject missing PDF");
        } catch(java.io.IOException expected) {}
    }

    @Test public void frozenSnapshotRejectsOversizedAndTruncatedPdf() throws Exception {
        File file=folder.newFile("ozzyl-ticket-1762860000002-abcdef12.pdf");
        Files.write(file.toPath(),"%PDF-1.4\\n".replace("\\n","\n").getBytes(StandardCharsets.US_ASCII));
        try (RandomAccessFile out=new RandomAccessFile(file,"rw")) {
            out.setLength(OzzylSystemPrintPolicy.MAX_PDF_BYTES+1);
        }
        try {
            OzzylSystemPrintPolicy.snapshotPdf(folder.getRoot(),file.getName());
            fail("Oversized PDF must be rejected before allocating snapshot");
        } catch(java.io.IOException expected) {}
        Files.write(file.toPath(),"%PDF-".getBytes(StandardCharsets.US_ASCII));
        try {
            OzzylSystemPrintPolicy.snapshotPdf(folder.getRoot(),file.getName());
            fail("Truncated PDF must be rejected");
        } catch(java.io.IOException expected) {}
    }
}
