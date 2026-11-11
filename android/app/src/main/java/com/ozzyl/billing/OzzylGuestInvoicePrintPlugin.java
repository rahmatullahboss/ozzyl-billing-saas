package com.ozzyl.billing;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Uses Android's user-driven PrintManager (including Save as PDF) on the
 * existing React WebView document; no duplicate PDF renderer or finance API.
 * The print stylesheet exposes only the guest invoice preview, never POS data.
 */
@CapacitorPlugin(name="OzzylGuestInvoicePrint")
public final class OzzylGuestInvoicePrintPlugin extends Plugin {
    @PluginMethod
    public void print(PluginCall call) {
        final String paper=call.getString("paper","A4");
        final PrintAttributes.MediaSize size;
        if("A4".equals(paper))size=PrintAttributes.MediaSize.ISO_A4;
        else if("A5".equals(paper))size=PrintAttributes.MediaSize.ISO_A5;
        else if("LETTER".equals(paper))size=PrintAttributes.MediaSize.NA_LETTER;
        else {call.reject("Unsupported guest invoice paper size");return;}
        getActivity().runOnUiThread(()->{
            try {
                WebView view=getBridge().getWebView();
                String url=view.getUrl();
                if(url==null||!url.startsWith("https://localhost/invoice-maker")){
                    call.reject("Guest invoice print is only available on the guest document page");
                    return;
                }
                PrintManager manager=(PrintManager)getActivity().getSystemService(Context.PRINT_SERVICE);
                if(manager==null){call.reject("Android printing is unavailable");return;}
                PrintDocumentAdapter adapter=view.createPrintDocumentAdapter("Ozzyl Guest Invoice");
                PrintAttributes attrs=new PrintAttributes.Builder()
                    .setMediaSize(size)
                    .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                    .build();
                manager.print("Ozzyl Guest Invoice",adapter,attrs);
                JSObject out=new JSObject();out.put("opened",true);
                call.resolve(out);
            }catch(Exception ex){
                call.reject("Android print or Save as PDF could not start");
            }
        });
    }
}
