package com.ozzyl.billing;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONException;

@CapacitorPlugin(name="OzzylCameraScanner",permissions={
    @Permission(strings={Manifest.permission.CAMERA},alias="camera")
})
public final class OzzylNativeScannerPlugin extends Plugin {
    @PluginMethod
    public void scan(PluginCall call) {
        String shopId=call.getString("shopId");
        if(shopId==null||!shopId.matches(OzzylMediaPolicy.UUID)){
            call.reject("Invalid shop for barcode scanning");
            return;
        }
        if(getPermissionState("camera")!=PermissionState.GRANTED){
            requestPermissionForAlias("camera",call,"onPermission");
            return;
        }
        launch(call);
    }

    @PermissionCallback
    private void onPermission(PluginCall call) {
        if(getPermissionState("camera")!=PermissionState.GRANTED){
            call.reject("Camera permission denied. Enable Camera access in Android Settings.");
            return;
        }
        launch(call);
    }

    private void launch(PluginCall call) {
        try{
            Intent intent=new Intent(getActivity(),OzzylCameraActivity.class);
            intent.putExtra(OzzylCameraActivity.EXTRA_SHOP_ID,call.getString("shopId"));
            intent.putExtra(OzzylCameraActivity.EXTRA_SELLING_UNITS,Boolean.TRUE.equals(call.getBoolean("allowSellingUnits",false)));
            startActivityForResult(call,intent,"onResult");
        }catch(Exception ex){
            call.reject("Unable to open the native camera");
        }
    }

    @ActivityCallback
    private void onResult(PluginCall call,androidx.activity.result.ActivityResult result) {
        if(call==null)return;
        JSObject response=new JSObject();
        if(result.getResultCode()!=Activity.RESULT_OK||result.getData()==null){
            response.put("cancelled",true);
            response.put("items",new JSONArray());
            call.resolve(response);
            return;
        }
        String data=result.getData().getStringExtra(OzzylCameraActivity.EXTRA_SELECTED);
        try{
            JSONArray items=new JSONArray(data==null?"[]":data);
            if(items.length()>OzzylScannerCart.MAX_DISTINCT)
                throw new JSONException("Too many scanned products");
            response.put("cancelled",false);
            response.put("items",items);
            call.resolve(response);
        }catch(JSONException ex){
            call.reject("Scanner selection could not be restored");
        }
    }
}
