package com.ozzyl.billing;

import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintJob;
import android.print.PrintManager;
import android.print.PageRange;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.FileOutputStream;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * User-initiated Android PrintManager adapter for one already-rasterized PDF.
 * This is NOT a Bluetooth driver or a claim that actual paper was printed.
 * Android's print service determines physical device compatibility.
 */
@CapacitorPlugin(name="OzzylSystemPrint")
public final class OzzylSystemPrintPlugin extends Plugin {
    @PluginMethod
    public void printCachedTicket(PluginCall call) {
        final byte[] document;
        final String paper = call.getString("paper");
        if (!OzzylSystemPrintPolicy.allowedPaper(paper)) {
            call.reject("Unsupported ticket paper");
            return;
        }
        try {
            document = OzzylSystemPrintPolicy.snapshotPdf(
                getContext().getCacheDir(), call.getString("fileName"));
        } catch (Exception ignored) {
            call.reject("Private ticket PDF unavailable");
            return;
        }
        if (getActivity() == null) {
            call.reject("Android print requires a foreground screen");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager manager = (PrintManager)getContext().getSystemService(Context.PRINT_SERVICE);
                if (manager == null) throw new IllegalStateException("System print unavailable");
                PrintAttributes.Builder attrs = new PrintAttributes.Builder()
                    .setColorMode(PrintAttributes.COLOR_MODE_MONOCHROME);
                if ("A4".equals(paper)) attrs.setMediaSize(PrintAttributes.MediaSize.ISO_A4);
                else if ("A5".equals(paper)) attrs.setMediaSize(PrintAttributes.MediaSize.ISO_A5);
                else if ("LETTER".equals(paper)) attrs.setMediaSize(PrintAttributes.MediaSize.NA_LETTER);
                // For POS58/POS80 the embedded PDF size is authoritative; an
                // actual thermal print service must support that media itself.
                PrintDocumentAdapter adapter = new PrintDocumentAdapter() {
                    // Android can keep the document adapter alive after Activity recreation.
                    // Job scope must not be shut down by the Capacitor Plugin lifecycle.
                    private final ExecutorService spool = Executors.newSingleThreadExecutor();
                    @Override
                    public void onLayout(PrintAttributes oldAttrs, PrintAttributes newAttrs,
                            CancellationSignal cancellation, LayoutResultCallback callback,
                            Bundle extras) {
                        if (cancellation.isCanceled()) {
                            callback.onLayoutCancelled();
                            return;
                        }
                        callback.onLayoutFinished(new PrintDocumentInfo.Builder("ozzyl-ticket.pdf")
                            .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                            .setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN).build(), true);
                    }

                    @Override
                    public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                            CancellationSignal cancellation, WriteResultCallback callback) {
                        try {
                            spool.execute(() -> {
                                boolean cancelled = cancellation.isCanceled();
                                boolean failed = false;
                                // Always close the output descriptor, including an early
                                // cancellation and a write error, BEFORE notifying Android.
                                try (FileOutputStream out = new FileOutputStream(
                                        destination.getFileDescriptor())) {
                                    for (int offset = 0; offset < document.length && !cancelled;
                                         offset += 8192) {
                                        if (cancellation.isCanceled()) {
                                            cancelled = true;
                                            break;
                                        }
                                        out.write(document, offset,
                                            Math.min(8192, document.length - offset));
                                    }
                                    if (!cancelled) out.flush();
                                } catch (Exception ignored) {
                                    failed = true;
                                } finally {
                                    try { destination.close(); } catch (IOException ignored) {}
                                }
                                if (cancellation.isCanceled() || cancelled) {
                                    callback.onWriteCancelled();
                                } else if (failed) {
                                    callback.onWriteFailed("Ticket PDF could not be sent to Android print");
                                } else {
                                    callback.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
                                }
                            });
                        } catch (RejectedExecutionException ignored) {
                            // onFinish may have already shut down this document job.
                            try { destination.close(); } catch (IOException ignoredClose) {}
                            callback.onWriteFailed("Ticket print session ended");
                        }
                    }

                    @Override
                    public void onFinish() {
                        // The print service owns this callback; an Activity recreation must
                        // not prematurely dispose of a still-spooling document.
                        spool.shutdown();
                        super.onFinish();
                    }
                };
                PrintJob job = manager.print("Ozzyl Billing information ticket", adapter, attrs.build());
                if (job == null) throw new IllegalStateException("Print dialog unavailable");
                JSObject result = new JSObject();
                result.put("dialogOpened", true);
                // Dialog opened != print job completed; owner inspects physical paper.
                call.resolve(result);
            } catch (Exception ignored) {
                call.reject("Android system print dialog could not be opened");
            }
        });
    }

}
