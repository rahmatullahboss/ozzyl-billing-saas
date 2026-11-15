package com.ozzyl.billing;

import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import androidx.camera.view.PreviewView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/**
 * Emulator acceptance of the NEW native camera layout. This validates the
 * camera-hosting view and scan list, not the phone's physical optical sensor.
 */
@RunWith(AndroidJUnit4.class)
public final class OzzylCameraActivityTest {
    private static boolean contains(View node,Class<?> type){
        if(type.isInstance(node))return true;
        if(node instanceof ViewGroup){
            ViewGroup group=(ViewGroup)node;
            for(int i=0;i<group.getChildCount();i++)
                if(contains(group.getChildAt(i),type))return true;
        }
        return false;
    }
    private static boolean containsDescription(View node,String text){
        if(node.getContentDescription()!=null&&text.contentEquals(node.getContentDescription()))return true;
        if(node instanceof ViewGroup){
            ViewGroup group=(ViewGroup)node;
            for(int i=0;i<group.getChildCount();i++)
                if(containsDescription(group.getChildAt(i),text))return true;
        }
        return false;
    }
    @Test public void nativeCameraIsAboveProductListWithoutSoftwareKeyboard() {
        Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        Intent launch=new Intent(context,OzzylCameraActivity.class);
        launch.putExtra(OzzylCameraActivity.EXTRA_SHOP_ID,"a5b8ccef-ef13-44d0-ac0e-c59feb1ba319");
        try(ActivityScenario<OzzylCameraActivity> scenario=ActivityScenario.launch(launch)){
            scenario.onActivity(activity->{
                View root=activity.getWindow().getDecorView();
                assertTrue("Native CameraX PreviewView is missing",contains(root,PreviewView.class));
                ViewGroup content=activity.findViewById(android.R.id.content);
                assertTrue("Native scanner layout missing",content.getChildAt(0) instanceof android.widget.LinearLayout);
                android.widget.LinearLayout screen=(android.widget.LinearLayout)content.getChildAt(0);
                assertEquals("Camera must be above the scanned products",3,screen.getChildCount());
                assertTrue("Upper native camera frame missing",screen.getChildAt(1) instanceof android.widget.FrameLayout);
                assertTrue("Lower product list container missing",screen.getChildAt(2) instanceof android.widget.LinearLayout);
                android.widget.LinearLayout.LayoutParams cameraParams=
                    (android.widget.LinearLayout.LayoutParams)screen.getChildAt(1).getLayoutParams();
                android.widget.LinearLayout.LayoutParams cartParams=
                    (android.widget.LinearLayout.LayoutParams)screen.getChildAt(2).getLayoutParams();
                assertEquals("Camera should use 40% of flexible height",2f,cameraParams.weight,0f);
                assertEquals("Product cart should use 60% of flexible height",3f,cartParams.weight,0f);
                assertTrue("No product list is displayed beneath the camera",
                    containsDescription(root,"Scanned products and quantity controls"));
                assertTrue("Close/finish button unavailable",
                    containsDescription(root,"ক্যামেরা বন্ধ করে নির্বাচিত পণ্য বিলে যোগ করুন"));
                assertFalse("Barcode scanning must not contain text inputs or show an IME",
                    contains(root,EditText.class));
                assertFalse("Native camera screen unexpectedly finished",activity.isFinishing());
            });
        }
    }
}
