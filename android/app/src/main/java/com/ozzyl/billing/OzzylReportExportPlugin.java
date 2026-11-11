package com.ozzyl.billing;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.webkit.CookieManager;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Owner-authorized CSV export is streamed directly to private Android cache.
 * Financial data and session cookies are NEVER returned to WebView JavaScript.
 * No arbitrary URL, redirect, public storage permission or background upload.
 */
@CapacitorPlugin(name="OzzylReportExport")
public final class OzzylReportExportPlugin extends Plugin {
    private final ExecutorService jobs=Executors.newSingleThreadExecutor();
    private final OkHttpClient http=new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .connectTimeout(12,java.util.concurrent.TimeUnit.SECONDS)
        .readTimeout(25,java.util.concurrent.TimeUnit.SECONDS)
        .build();

    @PluginMethod
    public void shareCsv(PluginCall call) {
        final URI uri;
        final String kind=call.getString("kind");
        try {
            uri=OzzylReportExportPolicy.uri(
                call.getString("shopId"),kind,call.getString("from"),call.getString("to"));
        } catch (Exception ex) {
            call.reject("Invalid report export request");
            return;
        }
        jobs.execute(() -> {
            File output=null;
            try {
                String cookie=CookieManager.getInstance().getCookie(OzzylApiPolicy.ORIGIN);
                if(cookie==null||!cookie.contains("ozzyl_session=")){
                    call.reject("Please sign in before downloading a financial report");
                    return;
                }
                Request req=new Request.Builder().url(uri.toString())
                    .get().header("Cookie",cookie).header("x-ozzyl-client","1")
                    .header("Cache-Control","no-store")
                    .build();
                try(Response response=http.newCall(req).execute()){
                    if(response.code()!=200) {
                        call.reject("Report export unavailable or access denied");
                        return;
                    }
                    String type=response.header("Content-Type","");
                    if(!type.toLowerCase(Locale.ROOT).startsWith("text/csv")){
                        call.reject("Unexpected financial export file type");
                        return;
                    }
                    ResponseBody body=response.body();
                    if(body==null||body.contentLength()>OzzylReportExportPolicy.MAX_CSV_BYTES){
                        call.reject("CSV report is empty or exceeds safe size limit");
                        return;
                    }
                    File directory=new File(getContext().getCacheDir(),"ozzyl-reports");
                    if(!directory.isDirectory()&&!directory.mkdirs())
                        throw new java.io.IOException("Cache unavailable");
                    cleanOldReports(directory);
                    output=new File(directory,"ozzyl-"+kind+"-"+System.currentTimeMillis()+".csv");
                    try(InputStream in=body.byteStream();FileOutputStream out=new FileOutputStream(output)){
                        byte[] chunk=new byte[8192];long total=0;int n;
                        while((n=in.read(chunk))!=-1){
                            total+=n;
                            if(total>OzzylReportExportPolicy.MAX_CSV_BYTES)
                                throw new java.io.IOException("Report size cap exceeded");
                            out.write(chunk,0,n);
                        }
                        if(total==0)throw new java.io.IOException("Empty report");
                        out.flush();
                    }
                }
                final File shareFile=output;
                final Uri content=FileProvider.getUriForFile(getContext(),
                    getContext().getPackageName()+".fileprovider",shareFile);
                if(getActivity()==null)throw new IllegalStateException("No foreground Android activity");
                getActivity().runOnUiThread(() -> {
                    try{
                        Intent send=new Intent(Intent.ACTION_SEND);
                        send.setType("text/csv");
                        send.putExtra(Intent.EXTRA_STREAM,content);
                        send.setClipData(ClipData.newRawUri("Ozzyl CSV report",content));
                        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        getActivity().startActivity(Intent.createChooser(send,"CSV সংরক্ষণ বা শেয়ার করুন"));
                        JSObject result=new JSObject();
                        result.put("opened",true);
                        call.resolve(result);
                    }catch(Exception ignored){
                        call.reject("No Android app available for sharing this report");
                    }
                });
            } catch(Exception ex){
                if(output!=null&&output.exists())output.delete();
                // Never log credentials, query strings, report contents or raw exceptions.
                call.reject("Report export failed. Verify your account and try again.");
            }
        });
    }

    private void cleanOldReports(File directory) {
        File[] old=directory.listFiles();
        if(old==null)return;
        long cutoff=System.currentTimeMillis()-24*60*60*1000L;
        for(File f:old){
            if(f.isFile()&&f.getName().matches("^ozzyl-(export|events)-[0-9]+\\.csv$")
                &&f.lastModified()<cutoff)f.delete();
        }
    }
    @Override protected void handleOnDestroy(){
        jobs.shutdownNow();
        super.handleOnDestroy();
    }
}
