package com.ozzyl.billing;

import android.content.Context;
import android.net.Uri;
import androidx.core.content.FileProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Scoped Android PDF export infrastructure; no real customer data. */
@RunWith(AndroidJUnit4.class)
public final class OzzylNativeShareTest {
    @Test public void privateCachePdfHasGrantableUri() throws Exception {
        Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        File pdf=new File(context.getCacheDir(),"ozzyl-label-qa.pdf");
        byte[] bytes="%PDF-1.4\nsynthetic-qa-only\n".getBytes(StandardCharsets.UTF_8);
        try {
            try(FileOutputStream out=new FileOutputStream(pdf)){out.write(bytes);}
            Uri uri=FileProvider.getUriForFile(context,context.getPackageName()+".fileprovider",pdf);
            assertEquals("content",uri.getScheme());
            try(InputStream input=context.getContentResolver().openInputStream(uri)){
                assertNotNull("Scoped PDF content was not readable",input);
                byte[] seen=new byte[bytes.length];
                int received=0;
                while(received<seen.length){
                    int count=input.read(seen,received,seen.length-received);
                    if(count<0)break;
                    received+=count;
                }
                assertEquals(bytes.length,received);
                assertArrayEquals(bytes,seen);
            }
            File outside=context.getExternalFilesDir(null);
            if(outside!=null){
                try {
                    FileProvider.getUriForFile(context,context.getPackageName()+".fileprovider",
                        new File(outside,"unrelated-merchant-document.pdf"));
                    fail("FileProvider exposed files outside its private cache allowlist");
                } catch(IllegalArgumentException expected){}
            }
        } finally{
            assertTrue("QA PDF cache cleanup failed",!pdf.exists()||pdf.delete());
        }
    }
}
