package com.ozzyl.billing;

import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.JSObject;
import java.io.ByteArrayInputStream;
import java.net.InetAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.Iterator;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.OkHttpClient;
import okhttp3.tls.HandshakeCertificates;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/**
 * Real React UI in the installed Android WebView, real Fastify/PostgreSQL 18.
 * Network interception is added ONLY by Android instrumentation. It is not
 * included in the application APK and has no production release code path.
 * All requests go to disposable loopback TLS QA (never the live shop).
 */
@RunWith(AndroidJUnit4.class)
public final class OzzylUiBillingE2ETest {
    private static final String HOST="android-qa.test";
    private String base;
    private OzzylNativeHttpTransport transport;

    private String required(String key) {
        String value=InstrumentationRegistry.getArguments().getString(key);
        if(value==null||value.isEmpty())throw new IllegalStateException("Missing Android UI QA fixture: "+key);
        return value;
    }

    private void setup() throws Exception {
        String port=required("qaPort");
        if(!port.matches("^[0-9]{4,5}$"))throw new IllegalArgumentException("Invalid QA port");
        X509Certificate cert=(X509Certificate)CertificateFactory.getInstance("X.509")
            .generateCertificate(new ByteArrayInputStream(android.util.Base64.decode(required("qaCert"),
                android.util.Base64.DEFAULT)));
        HandshakeCertificates trust=new HandshakeCertificates.Builder().addTrustedCertificate(cert).build();
        OkHttpClient client=new OkHttpClient.Builder()
            .dns(host -> {
                if(!HOST.equals(host))throw new java.net.UnknownHostException("QA host required");
                return Collections.singletonList(InetAddress.getByName("127.0.0.1"));
            })
            .sslSocketFactory(trust.sslSocketFactory(),trust.trustManager())
            .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .connectTimeout(10,TimeUnit.SECONDS).readTimeout(20,TimeUnit.SECONDS).build();
        transport=new OzzylNativeHttpTransport(client);
        base="https://"+HOST+":"+port;
        CookieManager.getInstance().setCookie(base,
            "ozzyl_session=; Path=/; Max-Age=0; HttpOnly; Secure");
        CookieManager.getInstance().flush();
        // Do not test against a phone with an existing merchant session.
        String live=CookieManager.getInstance().getCookie("https://billing.ozzyl.com");
        assertTrue("Refusing Android QA on an emulator containing a live merchant login",
            live==null||!live.contains("ozzyl_session="));
    }

    public final class QaNetworkBridge {
        @JavascriptInterface public String request(String serialized) {
            try {
                JSONObject payload=new JSONObject(serialized);
                String path=payload.getString("path");
                String method=payload.optString("method","GET").toUpperCase(java.util.Locale.ROOT);
                if(path.length()>2000||!path.startsWith("/api/")||path.startsWith("//")
                    ||path.indexOf('\\')>=0||path.indexOf('#')>=0
                    ||!new URI(path).normalize().getRawPath().equals(new URI(path).getRawPath())) {
                    throw new IllegalArgumentException("QA API path denied");
                }
                method=OzzylApiPolicy.checkedMethod(method);
                String body=payload.isNull("body")?null:payload.optString("body",null);
                OzzylApiPolicy.checkedBody(method,body);
                JSObject headers=new JSObject();
                JSONObject input=payload.optJSONObject("headers");
                if(input!=null) {
                    Iterator<String> keys=input.keys();
                    int count=0;
                    while(keys.hasNext()){
                        String key=keys.next();
                        if(++count>8)throw new IllegalArgumentException("Too many QA headers");
                        String value=input.getString(key);
                        OzzylApiPolicy.checkedHeader(key,value);
                        headers.put(key,value);
                    }
                }
                OzzylNativeHttpTransport.Result response=transport.execute(
                    URI.create(base+path),method,body,headers);
                return new JSONObject().put("status",response.status)
                    .put("body",response.data).put("contentType",response.contentType).toString();
            }catch(Exception ex){
                // Never return credentials, session cookies, request bodies or connection URLs.
                return "{\"status\":599,\"body\":\"{\\\"message\\\":\\\"Isolated Android UI QA request failed\\\"}\",\"contentType\":\"application/json\"}";
            }
        }
    }

    private boolean eval(ActivityScenario<MainActivity> scenario,String expression) throws Exception {
        CountDownLatch latch=new CountDownLatch(1);
        AtomicBoolean truth=new AtomicBoolean(false);
        scenario.onActivity(activity -> {
            WebView web=activity.getBridge()==null?null:activity.getBridge().getWebView();
            if(web==null){latch.countDown();return;}
            web.evaluateJavascript(expression, value -> {
                truth.set("true".equals(value));
                latch.countDown();
            });
        });
        assertTrue("Android WebView evaluation timed out",latch.await(6,TimeUnit.SECONDS));
        return truth.get();
    }
    private boolean eventually(ActivityScenario<MainActivity> scenario,String js) throws Exception {
        for(int i=0;i<45;i++) {
            if(eval(scenario,js))return true;
            Thread.sleep(300);
        }
        return false;
    }
    private void type(ActivityScenario<MainActivity> scenario,String selector,String value) throws Exception {
        String js="(function(){const el=document.querySelector("+JSONObject.quote(selector)+");"+
            "if(!el)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;"+
            "setter.call(el,"+JSONObject.quote(value)+");"+
            "el.dispatchEvent(new Event('input',{bubbles:true}));return true;})()";
        assertTrue("Android UI input missing: "+selector,eval(scenario,js));
    }

    @Test public void reactLoginCashierCheckoutFromActualAndroidScreen() throws Exception {
        setup();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            assertTrue("Login screen missing",eventually(scenario,
                "!!document.querySelector('.auth-page input[type=password]')"));
            scenario.onActivity(activity -> {
                WebView web=activity.getBridge().getWebView();
                web.addJavascriptInterface(new QaNetworkBridge(),"OzzylQaNetwork");
                web.reload(); // JavaScriptInterface is available after next page load.
            });
            assertTrue("Instrumentation bridge not injected",eventually(scenario,
                "typeof window.OzzylQaNetwork !== 'undefined' && !!document.querySelector('.auth-page')"));
            String patch="(function(){if(window.__ozzylQaFetchInstalled)return true;"+
                "if(!window.OzzylQaNetwork)return false;"+
                "const previous=window.fetch.bind(window);"+
                "window.fetch=function(input,opts={}){"+
                "if(typeof input==='string' && input.startsWith('/api/')){"+
                "const headers=Object.fromEntries(new Headers(opts.headers||{}).entries());"+
                "const body=typeof opts.body==='string'?opts.body:null;"+
                "return Promise.resolve().then(()=>{"+
                "const r=JSON.parse(window.OzzylQaNetwork.request(JSON.stringify({path:input,method:opts.method||'GET',headers,body})));"+
                "return new Response([204,205].includes(r.status)?null:r.body,{status:r.status,headers:{'content-type':r.contentType||'application/json'}});"+
                "});}return previous(input,opts);};"+
                "window.__ozzylQaFetchInstalled=true;return true;})()";
            assertTrue("React QA API adapter not installed",eval(scenario,patch));
            type(scenario,".auth-box input[type=email]",required("ownerAEmail"));
            type(scenario,".auth-box input[type=password]",required("qaPassword"));
            assertTrue("Login submit missing",eval(scenario,
                "(function(){const b=document.querySelector('.auth-submit');if(!b)return false;b.click();return true;})()"));
            assertTrue("React billing workspace did not open after Fastify auth",eventually(scenario,
                "!!document.querySelector('.pos-workspace')"));
            assertTrue("Native multi-product camera scan button or OzzylCameraScanner plugin missing",eventually(scenario,
                "!!document.querySelector('button[aria-label=\\\"ক্যামেরা দিয়ে বারকোড স্ক্যান\\\"]') && !!window.Capacitor?.isPluginAvailable?.('OzzylCameraScanner')"));
            type(scenario,"input[aria-label='গ্রাহকের মোবাইল নম্বর']","01723458961");
            type(scenario,"input[aria-label='গ্রাহকের নাম']","QA Android UI Customer");
            type(scenario,".pos-line input[aria-label='পণ্যের নাম']","Android UI Tea");
            type(scenario,".pos-line input[aria-label='পরিমাণ']","2");
            type(scenario,".pos-line input[aria-label='দাম']","15");
            assertTrue("Checkout button stayed disabled",eventually(scenario,
                "(function(){const b=document.querySelector('.pos-checkout-button');return !!b&&!b.disabled;})()"));
            assertTrue("Checkout click failed",eval(scenario,
                "(function(){document.querySelector('.pos-checkout-button').click();return true;})()"));
            assertTrue("React UI did not confirm a committed invoice",eventually(scenario,
                "!!document.querySelector('.billing-committed-notice')"));
            assertTrue("Committed invoice missing after receipt UI",eval(scenario,
                "!!document.querySelector('.billing-committed-notice strong')"));
            // The same signed-in React bundle must expose the non-financial Instant Print
            // workflow in the Capacitor Android WebView. No physical printer is invoked.
            assertTrue("Instant Print navigation missing",eval(scenario,
                "(function(){const b=[...document.querySelectorAll('.sidebar nav button')]"+
                ".find(x=>x.textContent.includes('ইনস্ট্যান্ট প্রিন্ট'));if(!b)return false;b.click();return true;})()"));
            assertTrue("Instant Print workspace did not open",eventually(scenario,
                "!!document.querySelector('.instant-print-workspace')"));
            type(scenario,"input[placeholder='001']","QA-101");
            assertTrue("Native doctor ticket preview missing",eventually(scenario,
                "!!document.querySelector('.quick-ticket-paper') && "+
                "document.querySelector('.quick-ticket-paper').textContent.includes('QA-101')"));
            assertTrue("Existing Android Classic printer adapter missing",eventually(scenario,
                "!!document.querySelector('.instant-print-workspace .ble-receipt-panel') && "+
                "!!window.Capacitor?.isPluginAvailable?.('OzzylClassicPrinter')"));
            assertTrue("Native ticket PDF/share action missing",eval(scenario,
                "!![...document.querySelectorAll('.instant-print-actions button')]"+
                ".find(b=>b.textContent.includes('PDF সেভ'))"));
            assertTrue("Native Android PrintManager dialog control or plugin missing",eventually(scenario,
                "!![...document.querySelectorAll('.instant-print-actions button')]"+
                ".find(b=>b.textContent.includes('Android সিস্টেম প্রিন্ট')) && "+
                "!!window.Capacitor?.isPluginAvailable?.('OzzylSystemPrint')"));
            // No ticket number should be committed into POS financial invoices.
            // The earlier checkout count remains asserted by the disposable PG runner.
            // Explicitly use the UI logout button, then verify private checkout is removed.
            assertTrue("Logout click failed",eval(scenario,
                "(function(){const b=document.querySelector('.sidebar-bottom button');if(!b)return false;b.click();return true;})()"));
            assertTrue("Logout did not return to authentication screen",eventually(scenario,
                "!!document.querySelector('.auth-page input[type=password]') && !document.querySelector('.pos-workspace')"));
        }finally{
            CookieManager.getInstance().setCookie(base,"ozzyl_session=; Path=/; Max-Age=0; HttpOnly; Secure");
            CookieManager.getInstance().flush();
        }
    }
}
