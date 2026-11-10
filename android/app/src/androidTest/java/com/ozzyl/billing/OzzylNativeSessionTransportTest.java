package com.ozzyl.billing;

import android.webkit.CookieManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.getcapacitor.JSObject;
import java.net.InetAddress;
import java.net.URI;
import java.util.Collections;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import okhttp3.tls.HandshakeCertificates;
import okhttp3.tls.HeldCertificate;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/**
 * Android native transport E2E against a fully isolated synthetic HTTPS server.
 * Tests the production transport class, not a duplicate implementation.
 * No real user account, tenant or production billing write is used.
 */
@RunWith(AndroidJUnit4.class)
public class OzzylNativeSessionTransportTest {
    private static final String HOST="android-qa.test";
    private static final String SESSION="synthetic_android_session_qa_only";
    private static final String COOKIE_ORIGIN="https://"+HOST;

    @Test public void loginCookieMeLogoutAndExpiredSessionDoNotLeakTokens() throws Exception {
        HeldCertificate certificate = new HeldCertificate.Builder()
            .commonName(HOST).addSubjectAlternativeName(HOST).build();
        HandshakeCertificates serverCerts = new HandshakeCertificates.Builder()
            .heldCertificate(certificate).build();
        HandshakeCertificates clientCerts = new HandshakeCertificates.Builder()
            .addTrustedCertificate(certificate.certificate()).build();
        MockWebServer fakeServer = new MockWebServer();
        fakeServer.useHttps(serverCerts.sslSocketFactory(), false);
        CookieManager manager = CookieManager.getInstance();
        manager.setCookie(COOKIE_ORIGIN,"ozzyl_session=; Path=/; Max-Age=0; HttpOnly; Secure");
        manager.flush();
        try {
            fakeServer.enqueue(new MockResponse().setResponseCode(200)
                .setHeader("Content-Type","application/json")
                .setHeader("Set-Cookie","ozzyl_session="+SESSION+"; Path=/; Max-Age=1800; HttpOnly; Secure; SameSite=Lax")
                .setBody("{\"ok\":true}"));
            fakeServer.enqueue(new MockResponse().setResponseCode(200)
                .setHeader("Content-Type","application/json")
                .setBody("{\"user\":{\"name\":\"QA Merchant\"}}"));
            fakeServer.enqueue(new MockResponse().setResponseCode(204)
                .setHeader("Set-Cookie","ozzyl_session=; Path=/; Max-Age=0; HttpOnly; Secure"));
            fakeServer.enqueue(new MockResponse().setResponseCode(401)
                .setHeader("Content-Type","application/json")
                .setBody("{\"code\":\"NOT_AUTHENTICATED\"}"));
            fakeServer.start();

            OkHttpClient client=new OkHttpClient.Builder()
                .dns(hostname -> {
                    if(!HOST.equals(hostname))throw new java.net.UnknownHostException("Unexpected host");
                    return Collections.singletonList(InetAddress.getByName("127.0.0.1"));
                })
                .sslSocketFactory(clientCerts.sslSocketFactory(),clientCerts.trustManager())
                .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
                .build();
            OzzylNativeHttpTransport transport=new OzzylNativeHttpTransport(client);
            String root="https://"+HOST+":"+fakeServer.getPort();
            JSObject headers=new JSObject();
            headers.put("x-ozzyl-client","1");
            headers.put("content-type","application/json");

            OzzylNativeHttpTransport.Result login=transport.execute(
                URI.create(root+"/api/auth/login"),"POST","{\"email\":\"qa@example.invalid\"}",headers);
            assertEquals(200,login.status);
            assertEquals("{\"ok\":true}",login.data);
            assertFalse("Session token leaked through JSON body",login.data.contains(SESSION));
            assertTrue("Native session cookie was not retained",
                manager.getCookie(COOKIE_ORIGIN).contains("ozzyl_session="+SESSION));
            RecordedRequest first=fakeServer.takeRequest(2,TimeUnit.SECONDS);
            assertNotNull(first);
            assertNull("Unauthenticated login had a Cookie header",first.getHeader("Cookie"));

            OzzylNativeHttpTransport.Result profile=transport.execute(
                URI.create(root+"/api/me"),"GET",null,new JSObject());
            assertEquals(200,profile.status);
            assertTrue(profile.data.contains("QA Merchant"));
            assertFalse(profile.data.contains(SESSION));
            RecordedRequest second=fakeServer.takeRequest(2,TimeUnit.SECONDS);
            assertNotNull(second);
            assertTrue("Native transport did not attach session",
                second.getHeader("Cookie").contains("ozzyl_session="+SESSION));

            OzzylNativeHttpTransport.Result logout=transport.execute(
                URI.create(root+"/api/auth/logout"),"POST","{}",headers);
            assertEquals(204,logout.status);
            RecordedRequest third=fakeServer.takeRequest(2,TimeUnit.SECONDS);
            assertNotNull(third);
            assertTrue(third.getHeader("Cookie").contains("ozzyl_session="+SESSION));

            OzzylNativeHttpTransport.Result after=transport.execute(
                URI.create(root+"/api/me"),"GET",null,new JSObject());
            assertEquals(401,after.status);
            RecordedRequest fourth=fakeServer.takeRequest(2,TimeUnit.SECONDS);
            assertNotNull(fourth);
            String remaining=fourth.getHeader("Cookie");
            assertTrue("Logout failed to clear the native session",
                remaining==null || !remaining.contains(SESSION));
        } finally {
            manager.setCookie(COOKIE_ORIGIN,"ozzyl_session=; Path=/; Max-Age=0; HttpOnly; Secure");
            manager.flush();
            fakeServer.shutdown();
        }
    }
}
