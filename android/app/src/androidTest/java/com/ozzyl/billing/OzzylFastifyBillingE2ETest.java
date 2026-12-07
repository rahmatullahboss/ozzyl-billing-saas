package com.ozzyl.billing;

import android.util.Base64;
import android.webkit.CookieManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.JSObject;
import java.io.ByteArrayInputStream;
import java.net.InetAddress;
import java.net.URI;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.tls.HandshakeCertificates;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Native transport + disposable Fastify/PostgreSQL 18 QA, using test-only TLS trust. */
@RunWith(AndroidJUnit4.class)
public final class OzzylFastifyBillingE2ETest {
    private static final String HOST="android-qa.test";
    private OzzylNativeHttpTransport transport;
    private OkHttpClient http;
    private String root;
    private String password;

    private String requiredArg(String name) {
        String value=InstrumentationRegistry.getArguments().getString(name);
        if(value==null||value.isEmpty())throw new IllegalStateException("Missing QA fixture: "+name);
        return value;
    }

    private void setup() throws Exception {
        String port=requiredArg("qaPort");
        password=requiredArg("qaPassword");
        if(!port.matches("^[0-9]{4,5}$"))throw new IllegalArgumentException("Invalid QA port");
        X509Certificate certificate=(X509Certificate)CertificateFactory.getInstance("X.509")
            .generateCertificate(new ByteArrayInputStream(Base64.decode(requiredArg("qaCert"),Base64.DEFAULT)));
        HandshakeCertificates trust=new HandshakeCertificates.Builder()
            .addTrustedCertificate(certificate).build();
        http=new OkHttpClient.Builder()
            .dns(hostname -> {
                if(!HOST.equals(hostname))throw new java.net.UnknownHostException("QA destination denied");
                return Collections.singletonList(InetAddress.getByName("127.0.0.1"));
            })
            .sslSocketFactory(trust.sslSocketFactory(),trust.trustManager())
            .followRedirects(false).followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .connectTimeout(10,TimeUnit.SECONDS).readTimeout(18,TimeUnit.SECONDS).build();
        transport=new OzzylNativeHttpTransport(http);
        root="https://"+HOST+":"+port;
        clearSession();
    }
    private void clearSession() {
        CookieManager cookies=CookieManager.getInstance();
        cookies.setCookie(root,"ozzyl_session=; Path=/; Max-Age=0; HttpOnly; Secure");
        cookies.flush();
    }
    private static JSObject headers(String key) {
        JSObject h=new JSObject();
        h.put("x-ozzyl-client","1");
        h.put("content-type","application/json");
        if(key!=null)h.put("idempotency-key",key);
        return h;
    }
    private OzzylNativeHttpTransport.Result req(String method,String path,String body,String key) throws Exception {
        return transport.execute(URI.create(root+path),method,body,headers(key));
    }
    private void login(String email) throws Exception {
        String payload=new JSONObject().put("email",email).put("password",password).toString();
        OzzylNativeHttpTransport.Result result=req("POST","/api/auth/login",payload,null);
        assertEquals("Verified QA user login failed",200,result.status);
        assertFalse(result.data.contains("ozzyl_session"));
        assertTrue(CookieManager.getInstance().getCookie(root).contains("ozzyl_session="));
    }

    @Test public void verifiedLoginBillReplayTenantRbacLogout() throws Exception {
        setup();
        try {
            assertEquals(401,req("GET","/api/me",null,null).status);
            login(requiredArg("ownerAEmail"));
            JSONObject me=new JSONObject(req("GET","/api/me",null,null).data);
            assertEquals("OWNER",me.getJSONArray("shops").getJSONObject(0).getString("role"));
            String a=me.getJSONArray("shops").getJSONObject(0).getString("id");
            String b=requiredArg("shopB");
            assertNotEquals(a,b);
            CookieManager.getInstance().flush();
            transport=new OzzylNativeHttpTransport(http);
            assertEquals(200,req("GET","/api/me",null,null).status);
            OzzylNativeHttpTransport.Result scanned=req("GET","/api/shops/"+a+
                "/products/scan/"+requiredArg("qaBarcode"),null,null);
            assertEquals("Shop-scoped native camera product lookup failed",200,scanned.status);
            assertEquals(requiredArg("qaProductId"),new JSONObject(scanned.data)
                .getJSONObject("product").getString("id"));

            String bill="{\"customer\":{\"name\":\"Android QA Buyer\",\"phone\":\"01723458961\"},"+
                "\"lines\":[{\"description\":\"QA Tea\",\"quantity\":\"2\",\"unitPriceMinor\":1500}]," +
                "\"payments\":[{\"method\":\"CASH\",\"amountMinor\":3000}]}";
            String key="android-qa-bill-"+requiredArg("qaRunId");
            OzzylNativeHttpTransport.Result created=req("POST","/api/shops/"+a+"/bills",bill,key);
            assertEquals("Native billing write rejected",201,created.status);
            JSONObject invoice=new JSONObject(created.data);
            assertEquals(3000,invoice.getInt("totalMinor"));
            String id=invoice.getString("id");
            OzzylNativeHttpTransport.Result replay=req("POST","/api/shops/"+a+"/bills",bill,key);
            assertEquals(200,replay.status);
            assertEquals(id,new JSONObject(replay.data).getString("id"));
            assertEquals(409,req("POST","/api/shops/"+a+"/bills",
                bill.replace("\"CASH\"","\"MANUAL_BANK\""),key).status);
            assertEquals(200,req("GET","/api/shops/"+a+"/bills/"+id+"/receipt",null,null).status);
            String csv="/api/shops/"+a+"/reports/export.csv?from=2026-01-01&to=2026-12-31";
            OzzylNativeHttpTransport.Result reportCsv=req("GET",csv,null,null);
            assertEquals(200,reportCsv.status);
            assertTrue(reportCsv.contentType.startsWith("text/csv"));
            assertTrue(reportCsv.data.contains("Invoice Number")&&reportCsv.data.contains("ISSUED_INVOICE"));
            assertEquals(200,req("GET","/api/shops/"+a+
                "/reports/events.csv?from=2026-01-01&to=2026-12-31",null,null).status);
            assertEquals(403,req("GET","/api/shops/"+b+"/products",null,null).status);
            java.net.URI mediaUri=java.net.URI.create(root+"/api/shops/"+a+
                "/products/"+requiredArg("qaProductId")+"/image");
            byte[] input=android.util.Base64.decode(requiredArg("qaWebp"),android.util.Base64.DEFAULT);
            OzzylNativeMediaTransport nativeMedia=new OzzylNativeMediaTransport(http);
            String imageKey="android-image-"+requiredArg("qaRunId");
            org.json.JSONObject upload=new org.json.JSONObject(nativeMedia.uploadImage(mediaUri,input,imageKey));
            assertTrue(upload.getJSONObject("image").getInt("byteSize")>0);
            assertEquals(true,new org.json.JSONObject(nativeMedia.uploadImage(mediaUri,input,imageKey)).getBoolean("replayed"));
            byte[] retrieved=nativeMedia.readImage(mediaUri);
            OzzylMediaPolicy.validateImage(retrieved);
            assertTrue(retrieved.length<=512*1024);
            assertEquals(200,req("POST","/api/auth/logout","{}",null).status);
            assertEquals(401,req("GET","/api/me",null,null).status);
            try{nativeMedia.readImage(mediaUri);fail("Image remained accessible after logout");}
            catch(java.io.IOException expected){}

            login(requiredArg("ownerBEmail"));
            assertEquals(403,req("GET","/api/shops/"+a+"/products/scan/"+
                requiredArg("qaBarcode"),null,null).status);
            assertEquals(403,req("GET","/api/shops/"+a+"/bills/"+id+"/receipt",null,null).status);
            try{nativeMedia.readImage(mediaUri);fail("Cross-tenant image access allowed");}
            catch(java.io.IOException expected){}
            assertEquals(200,req("POST","/api/auth/logout","{}",null).status);

            login(requiredArg("cashierAEmail"));
            assertTrue(nativeMedia.readImage(mediaUri).length>16);
            try{nativeMedia.uploadImage(mediaUri,input,"cashier-image-"+requiredArg("qaRunId"));
                fail("Cashier image upload was permitted");}
            catch(java.io.IOException expected){}
            assertEquals(404,req("GET","/api/shops/"+a+"/bills/"+id,null,null).status);
            String cashierKey="android-qa-cashier-"+requiredArg("qaRunId");
            OzzylNativeHttpTransport.Result cashierBill=req("POST","/api/shops/"+a+"/bills",bill,cashierKey);
            assertEquals(201,cashierBill.status);
            String cashierInvoiceId=new JSONObject(cashierBill.data).getString("id");
            assertNotEquals(id,cashierInvoiceId);
            assertEquals(200,req("POST","/api/shops/"+a+"/bills",bill,cashierKey).status);
            assertEquals(403,req("GET","/api/shops/"+a+
                "/reports?from=2026-01-01&to=2026-12-31",null,null).status);
            assertEquals(403,req("GET","/api/shops/"+a+
                "/reports/export.csv?from=2026-01-01&to=2026-12-31",null,null).status);
            OzzylNativeHttpTransport.Result today=req("GET","/api/shops/"+a+"/my/today",null,null);
            assertEquals(200,today.status);
            assertEquals(1,new JSONObject(today.data).getInt("count"));
            assertEquals(200,req("POST","/api/auth/logout","{}",null).status);
            assertEquals(401,req("GET","/api/me",null,null).status);
        } finally {
            clearSession();
        }
    }

    private static String key(){return java.util.UUID.randomUUID().toString();}
    private JSONObject json(String method,String path,int status,JSONObject body,String idem) throws Exception {
        OzzylNativeHttpTransport.Result response=req(method,path,body==null?null:body.toString(),idem);
        assertEquals(method+" "+path.replaceAll("[0-9a-f-]{36}",":id"),status,response.status);
        return new JSONObject(response.data);
    }
    private void availability(String path,boolean g07,boolean g08) throws Exception {
        JSONObject access=json("GET",path+"/inventory/pilot-modules",200,null,null);
        assertEquals(g07,access.getBoolean("g07"));assertEquals(g08,access.getBoolean("g08"));
    }
    @Test public void systemwideInventoryWithRealNativeTransport() throws Exception {
        setup();
        try {
            assertEquals(401,req("GET","/api/me",null,null).status);
            login(requiredArg("ownerAEmail"));
            String a=new JSONObject(req("GET","/api/me",null,null).data).getJSONArray("shops").getJSONObject(0).getString("id");
            String b=requiredArg("shopB"),pa="/api/shops/"+a,pb="/api/shops/"+b;
            String settings="/inventory/pilot-modules/settings";
            assertNotEquals(a,b);
            availability(pa,true,true);
            JSONObject initial=json("GET",pa+settings,200,null,null);
            assertTrue(initial.getBoolean("schemaReady"));assertTrue(initial.getBoolean("writerConfigured"));
            for(int i=0;i<initial.getJSONArray("modules").length();i++){
                JSONObject m=initial.getJSONArray("modules").getJSONObject(i);
                assertTrue(m.getBoolean("enabled"));assertEquals(0,m.getInt("version"));
            }
            assertEquals(403,req("GET",pb+"/stock-counts",null,null).status);
            assertEquals(403,req("GET",pb+"/variant-groups",null,null).status);
            JSONObject group=new JSONObject().put("name","Android QA Variants").put("unitCode","PCS").put("categoryId",JSONObject.NULL);
            String parent=json("POST",pa+"/variant-groups",201,group,key()).getString("parentId");
            JSONObject variant=new JSONObject().put("size","M").put("color","Red").put("sku","ANDROID-QA-VARIANT").put("unitPriceMinor",1000).put("costPriceMinor",500).put("initialStockQuantity","10").put("active",true);
            String product=json("POST",pa+"/variant-groups/"+parent+"/variants",201,variant,key()).getString("productId");
            JSONObject snapshot=json("GET",pa+"/stock-counts/products/"+product+"/snapshot",200,null,null);
            JSONObject count=new JSONObject().put("productId",product).put("countedQuantity","9")
                .put("observedBaseUnits",snapshot.get("physicalBaseUnits")).put("observedStockRevision",snapshot.get("stockRevision"))
                .put("reservedBaseUnits",snapshot.get("reservedBaseUnits")).put("varianceReason","Android isolated QA count");
            String id=json("POST",pa+"/stock-counts",201,count,key()).getString("countId");
            String approval=pa+"/stock-counts/"+id+"/approve",approvalKey=key();
            assertEquals("9",json("POST",approval,200,new JSONObject(),approvalKey).getString("stockOnHandBaseUnits"));
            assertTrue(json("POST",approval,200,new JSONObject(),approvalKey).getBoolean("replayed"));
            JSONObject disable=new JSONObject().put("enabled",false).put("expectedVersion",0).put("reason","Android isolated owner opt-out");
            for(String module:new String[]{"G07","G08"}){
                String idem=key();
                json("PUT",pa+settings+"/"+module,200,disable,idem);
                assertTrue(json("PUT",pa+settings+"/"+module,200,disable,idem).getBoolean("replayed"));
            }
            availability(pa,false,false);
            assertEquals(404,req("GET",pa+"/stock-counts",null,null).status);
            assertEquals(404,req("GET",pa+"/variant-groups",null,null).status);
            assertEquals(200,req("POST","/api/auth/logout","{}",null).status);
            assertEquals(401,req("GET","/api/me",null,null).status);
            login(requiredArg("ownerBEmail"));availability(pb,true,true);
            assertEquals(200,req("GET",pb+"/stock-counts",null,null).status);
            assertEquals(200,req("GET",pb+"/variant-groups",null,null).status);
            assertEquals(403,req("PUT",pa+settings+"/G07",disable.toString(),key()).status);
            assertEquals(0,json("GET",pb+settings+"/history",200,null,null).getJSONArray("events").length());
            assertEquals(200,req("POST","/api/auth/logout","{}",null).status);
            login(requiredArg("cashierAEmail"));availability(pa,false,false);
            assertEquals(403,req("PUT",pa+settings+"/G07",disable.toString(),key()).status);
            assertEquals(403,req("GET",pa+"/stock-counts",null,null).status);
            assertEquals(200,req("POST","/api/auth/logout","{}",null).status);
            login(requiredArg("ownerAEmail"));
            JSONObject enable=new JSONObject().put("enabled",true).put("expectedVersion",1).put("reason","Android isolated owner re-enable");
            for(String module:new String[]{"G07","G08"})json("PUT",pa+settings+"/"+module,200,enable,key());
            availability(pa,true,true);
            assertEquals(4,json("GET",pa+settings+"/history",200,null,null).getJSONArray("events").length());
            assertEquals(200,req("POST","/api/auth/logout","{}",null).status);
            assertEquals(401,req("GET","/api/me",null,null).status);
        } finally {clearSession();}
    }
}
