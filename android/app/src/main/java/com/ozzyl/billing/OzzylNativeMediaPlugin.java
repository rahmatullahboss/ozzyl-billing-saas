package com.ozzyl.billing;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.URI;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import okhttp3.OkHttpClient;

/** Binary WebP image bridge. No arbitrary URLs, storage keys or JS-visible cookies. */
@CapacitorPlugin(name="OzzylNativeMedia")
public final class OzzylNativeMediaPlugin extends Plugin {
    private final ExecutorService io=Executors.newFixedThreadPool(3);
    private final OzzylNativeMediaTransport media=new OzzylNativeMediaTransport(
        new OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .connectTimeout(12,java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(20,java.util.concurrent.TimeUnit.SECONDS)
            .build()
    );

    @PluginMethod
    public void getImage(PluginCall call){
        final URI uri;
        try{uri=OzzylMediaPolicy.imageUri(call.getString("shopId"),call.getString("productId"));}
        catch(Exception ex){call.reject("Invalid product image request");return;}
        io.execute(()->{
            try{
                byte[] bytes=media.readImage(uri);
                JSObject out=new JSObject();
                out.put("base64",Base64.encodeToString(bytes,Base64.NO_WRAP));
                call.resolve(out);
            }catch(Exception ex){
                call.reject("Image unavailable or access denied");
            }
        });
    }

    @PluginMethod
    public void uploadImage(PluginCall call){
        final URI uri;
        final byte[] bytes;
        final String key=call.getString("idempotencyKey");
        try{
            uri=OzzylMediaPolicy.imageUri(call.getString("shopId"),call.getString("productId"));
            String data=call.getString("base64");
            if(data==null||data.length()>720000)throw new IllegalArgumentException("Image too large");
            bytes=Base64.decode(data,Base64.NO_WRAP);
            OzzylMediaPolicy.validateImage(bytes);
            OzzylMediaPolicy.validateKey(key);
        }catch(Exception ex){
            call.reject("Invalid product image upload");
            return;
        }
        io.execute(()->{
            try{
                String data=media.uploadImage(uri,bytes,key);
                JSObject output=new JSObject();
                // JSON body contains normal image metadata only, no session cookie.
                output.put("json",data);
                call.resolve(output);
            }catch(Exception ex){
                call.reject("Image upload rejected or network unavailable. Check the product and retry manually.");
            }
        });
    }

    @Override protected void handleOnDestroy(){
        io.shutdownNow();
        super.handleOnDestroy();
    }
}
