package com.ozzyl.billing;

import android.webkit.WebView;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/**
 * Android WebView guest documents: no account, tenant API or financial writer.
 * Verifies the bundled React editor, native print bridge and IndexedDB drafts.
 */
@RunWith(AndroidJUnit4.class)
public final class OzzylGuestInvoiceUiTest {
    private boolean eval(ActivityScenario<MainActivity> scenario,String expression) throws Exception {
        CountDownLatch latch=new CountDownLatch(1);
        AtomicBoolean success=new AtomicBoolean(false);
        scenario.onActivity(activity->{
            WebView web=activity.getBridge()==null?null:activity.getBridge().getWebView();
            if(web==null){latch.countDown();return;}
            web.evaluateJavascript(expression,value->{
                success.set("true".equals(value));
                latch.countDown();
            });
        });
        assertTrue("Guest WebView evaluation timed out",latch.await(8,TimeUnit.SECONDS));
        return success.get();
    }
    private boolean until(ActivityScenario<MainActivity> scenario,String js) throws Exception {
        for(int i=0;i<45;i++){
            if(eval(scenario,js))return true;
            Thread.sleep(300);
        }
        return false;
    }

    @Test public void guestPrintAndShareRejectCallsOutsidePublicInvoiceRoute() throws Exception {
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            assertTrue("Native WebView did not render",until(scenario,
                "!!document.querySelector('.auth-page, .guest-invoice, .app')"));
            // Load the lazy guest bundle so its Capacitor bridge is present,
            // then navigate the WebView history away from the allowed route.
            // This exercises native route authorization rather than merely
            // checking that the login bundle did not import the guest plugin.
            assertTrue(eval(scenario,
                "(function(){window.location.assign('/invoice-maker');return true;})()"));
            assertTrue("Guest bundle did not load",until(scenario,
                "window.location.pathname==='/invoice-maker' && !!document.querySelector('.guest-invoice')"));
            assertTrue("Guest native plugin not registered",eval(scenario,
                "window.Capacitor?.isPluginAvailable?.('OzzylGuestInvoicePrint')===true"));
            assertTrue(eval(scenario,"(function(){"+
                "window.history.replaceState({},'', '/login');"+
                "window.__guestRouteGuard={print:'pending',share:'pending'};"+
                "window.Capacitor.Plugins.OzzylGuestInvoicePrint.print({paper:'A4'})"+
                ".then(()=>window.__guestRouteGuard.print='allowed')"+
                ".catch(()=>window.__guestRouteGuard.print='rejected');"+
                "window.Capacitor.Plugins.OzzylGuestInvoicePrint.shareSavedPdf()"+
                ".then(()=>window.__guestRouteGuard.share='allowed')"+
                ".catch(()=>window.__guestRouteGuard.share='rejected');"+
                "return true;})()"));
            assertTrue("Guest Print/Share escaped local route authorization",until(scenario,
                "window.__guestRouteGuard?.print==='rejected' && "+
                "window.__guestRouteGuard?.share==='rejected'"));
        }
    }

    @Test public void savedPdfShareRequiresExplicitAndroidDocumentPicker() throws Exception {
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            assertTrue("Native shell did not initialize",until(scenario,
                "!!document.querySelector('.auth-page, .guest-invoice, .app')"));
            assertTrue(eval(scenario,"(function(){window.location.assign('/invoice-maker');return true;})()"));
            assertTrue("Guest React document did not render",until(scenario,
                "!!document.querySelector('.guest-invoice h1')"));
            assertTrue("Android Share Saved PDF button missing",eval(scenario,
                "!![...document.querySelectorAll('button')].find(x=>x.textContent?.includes('সেভ করা PDF শেয়ার'))"));
            // Android's SAF picker is the only place the user can choose an
            // existing PDF. JavaScript must never provide a filesystem path.
            assertTrue(eval(scenario,
                "(function(){window.__guestPdfChosen='pending';"+
                "window.Capacitor.Plugins.OzzylGuestInvoicePrint.shareSavedPdf()"+
                ".then(x=>window.__guestPdfChosen=x.cancelled?'cancelled':'opened')"+
                ".catch(()=>window.__guestPdfChosen='error');return true;})()"));
            boolean picker=false;
            for(int i=0;i<32;i++){
                AccessibilityNodeInfo root=InstrumentationRegistry.getInstrumentation()
                    .getUiAutomation().getRootInActiveWindow();
                String pkg=root==null||root.getPackageName()==null?"":root.getPackageName().toString();
                if(pkg.contains("documentsui")){picker=true;break;}
                Thread.sleep(250);
            }
            assertTrue("Android system document picker did not open",picker);
            InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            assertTrue("Android picker cancel was not returned to JavaScript",until(scenario,
                "window.__guestPdfChosen==='cancelled'"));
        }
    }

    @Test public void guestEditorDraftSurvivesWebviewRestartWithoutLogin() throws Exception {
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            assertTrue("Native app WebView did not initialize",until(scenario,
                "!!document.querySelector('.auth-page, .guest-invoice, .app')"));
            assertTrue(eval(scenario,"(function(){window.location.assign('/invoice-maker');return true;})()"));
            assertTrue("Guest React editor did not render",until(scenario,
                "window.location.pathname==='/invoice-maker' && !!document.querySelector('.guest-invoice h1')"));
            assertTrue("Native PDF print bridge absent",eval(scenario,
                "window.Capacitor?.isPluginAvailable?.('OzzylGuestInvoicePrint')===true"));
            assertTrue("Guest editor called the merchant sign-in screen",eval(scenario,
                "!document.querySelector('.auth-page') && !!document.querySelector('.guest-paper')"));

            String update="(function(){"+
                "const element=[...document.querySelectorAll('.guest-invoice label')]"+
                ".find(x=>x.textContent?.includes('ব্যবসার নাম'))?.querySelector('input');"+
                "if(!element)return false;"+
                "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(element,'Android Guest QA');"+
                "element.dispatchEvent(new Event('input',{bubbles:true}));return true;})()";
            assertTrue("Guest business field missing",eval(scenario,update));
            assertTrue("Guest React did not update",until(scenario,
                "!!document.querySelector('.guest-paper')?.textContent?.includes('Android Guest QA')"));
            assertTrue("Guest draft never persisted locally",until(scenario,
                "!!document.querySelector('.guest-history-item')?.textContent?.includes('Android Guest QA')"));
            assertTrue(eval(scenario,"(function(){window.location.reload();return true;})()"));
            assertTrue("Guest IndexedDB draft did not restore after WebView reload",until(scenario,
                "!!document.querySelector('.guest-paper')?.textContent?.includes('Android Guest QA')"));
        }
    }
}
