package com.ozzyl.billing;

import java.io.File;
import java.io.FileInputStream;
import java.io.DataInputStream;
import java.io.IOException;

/**
 * PDF-only, private-cache print scope. The web layer never supplies arbitrary
 * paths, content:// URIs, tenant data, URLs, or arbitrary Android job titles.
 */
final class OzzylSystemPrintPolicy {
    static final long MAX_PDF_BYTES = 12L * 1024L * 1024L;

    private OzzylSystemPrintPolicy() {}

    static boolean allowedFileName(String name) {
        return name != null && name.matches("^ozzyl-ticket-[0-9]{13}(?:-[a-f0-9]{8})?\\.pdf$");
    }

    static boolean allowedPaper(String paper) {
        return "POS58".equals(paper) || "POS80".equals(paper) ||
            "A4".equals(paper) || "A5".equals(paper) || "LETTER".equals(paper);
    }

    static File verifiedPdf(File cacheDir, String name) throws IOException {
        if (!allowedFileName(name)) throw new IOException("Invalid Ozzyl ticket filename");
        File file = new File(cacheDir, name);
        // Strict basename allowlist above prevents any traversal; canonical check
        // also protects against malicious filesystem links.
        if (!file.getCanonicalFile().getParentFile().equals(cacheDir.getCanonicalFile()))
            throw new IOException("Ticket path outside private cache");
        if (!file.isFile() || file.length() < 8 || file.length() > MAX_PDF_BYTES)
            throw new IOException("Ticket PDF is missing or too large");
        byte[] prefix = new byte[5];
        try (FileInputStream in = new FileInputStream(file)) {
            if (in.read(prefix) != prefix.length ||
                prefix[0] != '%' || prefix[1] != 'P' || prefix[2] != 'D' ||
                prefix[3] != 'F' || prefix[4] != '-')
                throw new IOException("Ticket is not PDF");
        }
        return file;
    }

    /**
     * Freeze the exact PDF bytes when the user opens the system print dialog.
     * A later cache cleanup, file replacement, or activity restart must never
     * change the document being delivered by this print adapter.
     * The strict size cap bounds each in-memory snapshot to 12 MiB.
     */
    static byte[] snapshotPdf(File cacheDir, String name) throws IOException {
        File file = verifiedPdf(cacheDir, name);
        long length = file.length();
        if (length < 8 || length > MAX_PDF_BYTES)
            throw new IOException("Invalid ticket PDF size");
        byte[] document = new byte[(int)length];
        try (DataInputStream in = new DataInputStream(new FileInputStream(file))) {
            in.readFully(document);
            if (in.read() != -1)
                throw new IOException("Ticket PDF changed during snapshot");
        }
        if (document[0] != '%' || document[1] != 'P' ||
            document[2] != 'D' || document[3] != 'F' || document[4] != '-')
            throw new IOException("Ticket is not PDF");
        return document;
    }
}
