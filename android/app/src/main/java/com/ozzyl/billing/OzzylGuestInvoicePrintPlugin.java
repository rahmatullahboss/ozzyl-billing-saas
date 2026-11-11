package com.ozzyl.billing;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Reuses the existing guest document in the Capacitor WebView with the
 * supported Android PrintManager path. Android PrintManager generates the PDF;
 * the user may Save as PDF using the system dialog. An explicit SAF picker then
 * lets the user select that saved PDF to share through the Android Sharesheet.
 * No duplicate PDF renderer, private POS invoice or backend is involved.
 */
@CapacitorPlugin(name="OzzylGuestInvoicePrint")
public final class OzzylGuestInvoicePrintPlugin extends Plugin {
    private static final long MAX_PDF_BYTES=12L*1024*1024;
    private final ExecutorService readJobs=Executors.newSingleThreadExecutor();

    private boolean isGuestPage(){
        if(getBridge()==null||getBridge().getWebView()==null)return false;
        String url=getBridge().getWebView().getUrl();
        if(url==null)return false;
        Uri address=Uri.parse(url);
        return "https".equals(address.getScheme())&&
            "localhost".equals(address.getHost())&&
            "/invoice-maker".equals(address.getPath())&&
            address.getPort()==-1;
    }

    @PluginMethod
    public void print(PluginCall call) {
        final String paper=call.getString("paper","A4");
        final PrintAttributes.MediaSize size;
        if("A4".equals(paper))size=PrintAttributes.MediaSize.ISO_A4;
        else if("A5".equals(paper))size=PrintAttributes.MediaSize.ISO_A5;
        else if("LETTER".equals(paper))size=PrintAttributes.MediaSize.NA_LETTER;
        else {call.reject("Unsupported guest invoice paper size");return;}
        getActivity().runOnUiThread(()->{
            try{
                if(!isGuestPage()){call.reject("Print only allowed on the local guest invoice page");return;}
                WebView view=getBridge().getWebView();
                PrintManager manager=(PrintManager)getActivity().getSystemService(Context.PRINT_SERVICE);
                if(manager==null){call.reject("Android printing is unavailable");return;}
                PrintDocumentAdapter adapter=view.createPrintDocumentAdapter("Ozzyl Guest Invoice");
                PrintAttributes attrs=new PrintAttributes.Builder()
                    .setMediaSize(size)
                    .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                    .build();
                manager.print("Ozzyl Guest Invoice",adapter,attrs);
                JSObject response=new JSObject();response.put("opened",true);
                call.resolve(response);
            }catch(Exception ex){
                call.reject("Android print or Save as PDF could not start");
            }
        });
    }

    @PluginMethod
    public void shareSavedPdf(PluginCall call){
        // WebView.getUrl() is MAIN-thread only; Capacitor @PluginMethod itself
        // runs on CapacitorPlugins. Never access the WebView on that thread.
        getActivity().runOnUiThread(()->{
            if(!isGuestPage()){
                call.reject("Share only allowed on the local guest invoice page");return;
            }
            try{
                Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("application/pdf");
                pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivityForResult(call,pick,"onPdfChosen");
            }catch(Exception ex){
                call.reject("Android PDF picker could not start");
            }
        });
    }

    @ActivityCallback
    private void onPdfChosen(PluginCall call,ActivityResult result){
        if(call==null)return;
        if(result.getResultCode()!=Activity.RESULT_OK||result.getData()==null||
           result.getData().getData()==null){
            JSObject cancelled=new JSObject();cancelled.put("opened",false);
            cancelled.put("cancelled",true);call.resolve(cancelled);return;
        }
        Uri pdf=result.getData().getData();
        if(!"content".equals(pdf.getScheme())){
            call.reject("Only a PDF selected from Android Documents is allowed");return;
        }
        // A Documents provider can be remote/cloud-backed. Never block the
        // Android UI thread while checking its MIME type and up to 12MB of data.
        readJobs.execute(()->{
          try{
            String type=getContext().getContentResolver().getType(pdf);
            if(type!=null&&!"application/pdf".equals(type)&&
                !"application/octet-stream".equals(type)){
                call.reject("The selected file is not a PDF");return;
            }
            try(InputStream input=getContext().getContentResolver().openInputStream(pdf)){
                if(input==null)throw new IllegalArgumentException("Missing PDF stream");
                byte[] header=new byte[5];
                int count=0;
                while(count<header.length){
                    int n=input.read(header,count,header.length-count);
                    if(n<0)break;
                    count+=n;
                }
                if(count!=5||header[0]!='%'||header[1]!='P'||header[2]!='D'||
                   header[3]!='F'||header[4]!='-'){
                    call.reject("Selected file has an invalid PDF signature");return;
                }
                long bytes=5;
                byte[] buffer=new byte[8192];
                int n;
                while((n=input.read(buffer))!=-1){
                    bytes+=n;
                    if(bytes>MAX_PDF_BYTES){
                        call.reject("Selected PDF is larger than 12 MB");return;
                    }
                }
            }
            // No JS-supplied file path, no all-files permissions and no file upload.
            Activity activity=getActivity();
            if(activity==null){
                call.reject("Android app is no longer active");return;
            }
            activity.runOnUiThread(()->{
                try{
                    Intent send=new Intent(Intent.ACTION_SEND);
                    send.setType("application/pdf");
                    send.putExtra(Intent.EXTRA_STREAM,pdf);
                    send.setClipData(ClipData.newRawUri("Guest Invoice PDF",pdf));
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    activity.startActivity(Intent.createChooser(send,"PDF সংরক্ষণ বা শেয়ার করুন"));
                    JSObject response=new JSObject();response.put("opened",true);
                    response.put("cancelled",false);call.resolve(response);
                }catch(Exception ex){
                    call.reject("Unable to share the selected PDF");
                }
            });
          }catch(Exception ex){
            call.reject("Unable to read the selected PDF");
          }
        });
    }

    @Override protected void handleOnDestroy(){
        readJobs.shutdownNow();
        super.handleOnDestroy();
    }
}
