package com.ozzyl.billing;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/**
 * Real Android 15 WebView smoke without merchant credentials.
 * Uses only read-only public-config and intentionally unauthenticated /api/me.
 * Does not log any API bodies, token values, or customer information.
 */
@RunWith(AndroidJUnit4.class)
public class OzzylStartupUiTest {
    private boolean jsTrue(ActivityScenario<MainActivity> scenario, String expression) throws Exception {
        CountDownLatch latch = new CountDownLatch(1);
        AtomicBoolean outcome = new AtomicBoolean(false);
        scenario.onActivity(activity -> {
            if (activity.getBridge() == null || activity.getBridge().getWebView() == null) {
                latch.countDown();
                return;
            }
            activity.getBridge().getWebView().evaluateJavascript(expression, value -> {
                outcome.set("true".equals(value));
                latch.countDown();
            });
        });
        assertTrue("WebView JS evaluation unavailable", latch.await(4, TimeUnit.SECONDS));
        return outcome.get();
    }

    private boolean eventually(ActivityScenario<MainActivity> scenario, String expression) throws Exception {
        for (int attempt = 0; attempt < 25; attempt++) {
            if (jsTrue(scenario, expression)) return true;
            Thread.sleep(500);
        }
        return false;
    }

    @Test public void renderedLoginScreenAndPublicApiAreUsable() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            assertTrue("Native login page did not render",
                eventually(scenario, "!!document.querySelector('.auth-page') && !!document.querySelector('input[type=password]')"));

            jsTrue(scenario, "(function(){window.__ozzylQaApi = null;" +
                "Promise.all([fetch('/api/public-config'),fetch('/api/me')])" +
                ".then(r => {window.__ozzylQaApi = r[0].status===200 && r[1].status===401;})" +
                ".catch(()=>{window.__ozzylQaApi=false;});return true;})()");
            assertTrue("Android native JSON transport did not return 200/401",
                eventually(scenario, "window.__ozzylQaApi === true"));
        }
    }

    /** Actual installed bundled WebView, with synthetic API only. No live login/write. */
    @Test public void bundledSystemwideInventoryHonorsOwnerAvailability() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            assertTrue("Native login page did not render", eventually(scenario,
                "!!document.querySelector('.auth-page input[type=password]')"));
            String patch =
                "(function(){\n" +
                " const shop='11111111-1111-4111-8111-111111111111', product='22222222-2222-4222-8222-222222222222';\n" +
                " const state=window.__inventoryQa={g07:true,g08:true,fail:false,loginCalls:0,availabilityCalls:0};\n" +
                " const response=(body,status=200)=>Promise.resolve(new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}}));\n" +
                " // Test-only synthetic API. Never forward an authentication or business call to production.\n" +
                " window.fetch=(input,opts={})=>{\n" +
                "  const url=new URL(typeof input==='string'?input:input.url,location.origin);\n" +
                "  if(url.origin!==location.origin||!url.pathname.startsWith('/api/'))return response({code:'DENIED'},403);\n" +
                "  const p=url.pathname,m=(opts.method||'GET').toUpperCase();\n" +
                "  if(p==='/api/auth/login'&&m==='POST'){state.loginCalls++;return response({ok:true});}\n" +
                "  if(m!=='GET')return response({code:'UNEXPECTED_WRITE'},405);\n" +
                "  if(p==='/api/me')return response({user:{id:'11111111-1111-4111-8111-111111111112',name:'QA Owner',email:'qa@example.invalid',hasPassword:true,googleConnected:false},shops:[{id:shop,name:'QA Shop',role:'OWNER',activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false});\n" +
                "  if(p.endsWith('/inventory/pilot-modules')){state.availabilityCalls++;return state.fail?response({code:'UNAVAILABLE'},503):response({g07:state.g07,g08:state.g08});}\n" +
                "  if(p.endsWith('/products'))return response({products:[{id:product,name:'QA Stock Product',sku:'QA-001',active:true,trackStock:true,stockOnHand:10,reservedPieces:0,availablePieces:10,unitPriceMinor:1000,costPriceMinor:500,unitCode:'PCS',barcodeCode:'QA-001'}],hasMore:false,totalCount:1,activeCount:1,trackedCount:1,matchingCount:1});\n" +
                "  if(p.endsWith('/retail/categories'))return response({categories:[]});\n" +
                "  if(p.endsWith('/storefront/settings'))return response({autoPublish:false,enabled:false});\n" +
                "  if(p.endsWith('/walk-in-policy'))return response({enabled:false});\n" +
                "  if(p.endsWith('/commerce/capabilities'))return response({schemaReady:true,capabilities:[]});\n" +
                "  if(p.endsWith('/onboarding/business-focus'))return response({focus:'GENERAL',version:0,advisoryOnly:true});\n" +
                "  return response({code:'FIXTURE_NOT_DEFINED'},404);\n" +
                " };\n" +
                " history.replaceState(null,'','/app/catalog');\n" +
                " const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;\n" +
                " for(const [selector,value] of [['.auth-box input[type=email]','qa@example.invalid'],['.auth-box input[type=password]','SyntheticQa123!']]){\n" +
                "   const el=document.querySelector(selector);if(!el)return false;setter.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));\n" +
                " }\n" +
                " return true;\n" +
                "})()\n";
            assertTrue("Synthetic fixture not installed", jsTrue(scenario, patch));
            assertTrue("Synthetic login submit missing", jsTrue(scenario,
                "(function(){const b=document.querySelector('.auth-submit');if(!b)return false;b.click();return true;})()"));
            String g07="[...document.querySelectorAll('button')].some(b=>['স্টক গণনা','Cycle Count'].includes(b.textContent.trim()))";
            String g08="[...document.querySelectorAll('button')].some(b=>['সাইজ / রঙের ভ্যারিয়েন্ট','Manage Size / Color Variants'].includes(b.textContent.trim()))";
            assertTrue("Both inventory controls missing from installed bundle", eventually(scenario,
                "window.__inventoryQa.loginCalls===1 && ("+g07+") && ("+g08+")"));
            // Navigate away/back using the shared authenticated app router, not a WebView reload.
            String away="(function(){history.pushState(null,'','/app/dashboard');window.dispatchEvent(new PopStateEvent('popstate'));return true;})()";
            String back="(function(){history.pushState(null,'','/app/catalog');window.dispatchEvent(new PopStateEvent('popstate'));return true;})()";
            assertTrue(jsTrue(scenario,away));
            assertTrue(eventually(scenario,"!document.querySelector('.catalog-workspace-tabs')"));
            assertTrue(jsTrue(scenario,"(window.__inventoryQa.g07=false,true)"));
            assertTrue(jsTrue(scenario,back));
            assertTrue("G07 opt-out must not hide G08",eventually(scenario,
                "window.__inventoryQa.availabilityCalls>=2 && !("+g07+") && ("+g08+")"));
            assertTrue(jsTrue(scenario,away));
            assertTrue(eventually(scenario,"!document.querySelector('.catalog-workspace-tabs')"));
            assertTrue(jsTrue(scenario,"(window.__inventoryQa.g07=true,window.__inventoryQa.g08=false,true)"));
            assertTrue(jsTrue(scenario,back));
            assertTrue("G08 opt-out must not hide G07",eventually(scenario,
                "window.__inventoryQa.availabilityCalls>=3 && ("+g07+") && !("+g08+")"));
            assertTrue(jsTrue(scenario,away));
            assertTrue(eventually(scenario,"!document.querySelector('.catalog-workspace-tabs')"));
            assertTrue(jsTrue(scenario,"(window.__inventoryQa.fail=true,true)"));
            assertTrue(jsTrue(scenario,back));
            assertTrue("Failed availability must hide both controls",eventually(scenario,
                "window.__inventoryQa.availabilityCalls>=4 && document.body.textContent.includes('QA Stock Product') && !("+g07+") && !("+g08+")"));
        }
    }
}
