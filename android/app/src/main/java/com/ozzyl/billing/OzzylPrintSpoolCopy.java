package com.ozzyl.billing;

import java.io.OutputStream;
import java.util.function.BooleanSupplier;

/**
 * The print-service destination must be closed on every path before its
 * terminal callback. This pure-Java helper makes early cancellation, partial
 * writes, and I/O failure testable without a physical printer.
 */
final class OzzylPrintSpoolCopy {
    enum Outcome { COMPLETED, CANCELLED, FAILED }

    private OzzylPrintSpoolCopy() {}

    static Outcome copy(byte[] document, OutputStream destination,
                        BooleanSupplier cancellationRequested) {
        boolean cancelled = false;
        boolean failed = false;
        try (OutputStream out = destination) {
            if (document == null || document.length < 8) {
                failed = true;
            } else {
                for (int offset = 0; offset < document.length; offset += 8192) {
                    if (cancellationRequested.getAsBoolean()) {
                        cancelled = true;
                        break;
                    }
                    out.write(document, offset, Math.min(8192, document.length - offset));
                }
                if (!cancelled) out.flush();
            }
        } catch (Exception ignored) {
            failed = true;
        }
        try {
            if (cancellationRequested.getAsBoolean()) cancelled = true;
        } catch (Exception ignored) {
            failed = true;
        }
        return cancelled ? Outcome.CANCELLED :
            (failed ? Outcome.FAILED : Outcome.COMPLETED);
    }
}
