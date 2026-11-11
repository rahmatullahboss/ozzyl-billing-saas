package com.ozzyl.billing;

import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** Bounded, authenticated WebP transport shared by the app and isolated QA tests. */
final class OzzylNativeMediaTransport {
    private final OkHttpClient client;
    OzzylNativeMediaTransport(OkHttpClient client){this.client=client;}
    private static String origin(URI uri){return uri.getScheme()+"://"+uri.getRawAuthority();}
    private static String cookie(URI uri) throws IOException{
        String value=CookieManager.getInstance().getCookie(origin(uri));
        if(value==null||!value.contains("ozzyl_session="))throw new IOException("Session required");
        return value;
    }
    private static byte[] bounded(ResponseBody body,int maxBytes) throws IOException{
        if(body==null||body.contentLength()>maxBytes)throw new IOException("Invalid response size");
        try(InputStream in=body.byteStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] chunk=new byte[8192];int n;
            while((n=in.read(chunk))!=-1){
                if(out.size()+n>maxBytes)throw new IOException("Response too large");
                out.write(chunk,0,n);
            }
            return out.toByteArray();
        }
    }
    byte[] readImage(URI uri) throws IOException{
        Request request=new Request.Builder().url(uri.toString()).get()
            .header("Cookie",cookie(uri)).header("x-ozzyl-client","1")
            .header("Cache-Control","no-store").build();
        try(Response response=client.newCall(request).execute()){
            if(response.code()!=200)throw new IOException("Image unavailable or access denied");
            String type=response.header("Content-Type","");
            if(!type.toLowerCase(java.util.Locale.ROOT).startsWith("image/webp"))
                throw new IOException("Unexpected image type");
            byte[] bytes=bounded(response.body(),OzzylMediaPolicy.MAX_WEBP_BYTES);
            OzzylMediaPolicy.validateImage(bytes);
            return bytes;
        }
    }
    String uploadImage(URI uri,byte[] image,String idempotencyKey) throws IOException{
        OzzylMediaPolicy.validateImage(image);
        OzzylMediaPolicy.validateKey(idempotencyKey);
        RequestBody body=RequestBody.create(image,MediaType.parse("image/webp"));
        Request request=new Request.Builder().url(uri.toString()).put(body)
            .header("Cookie",cookie(uri))
            .header("x-ozzyl-client","1")
            .header("idempotency-key",idempotencyKey)
            .header("Cache-Control","no-store").build();
        try(Response response=client.newCall(request).execute()){
            if(response.code()<200||response.code()>299)
                throw new IOException("Media write rejected or access denied");
            String type=response.header("Content-Type","");
            if(!type.toLowerCase(java.util.Locale.ROOT).contains("json"))
                throw new IOException("Unexpected image upload response");
            return new String(bounded(response.body(),16*1024),java.nio.charset.StandardCharsets.UTF_8);
        }
    }
}
