package com.ozzyl.billing;

import android.app.Activity;
import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/** Native Google identity adapter; server remains the only authentication authority. */
@CapacitorPlugin(name="OzzylGoogleAuth")
public final class OzzylGoogleAuthPlugin extends Plugin {
    @PluginMethod
    public void signIn(PluginCall call) {
        final String clientId=call.getString("clientId");
        final String nonce=call.getString("nonce");
        final Activity activity=getActivity();
        if(activity==null||clientId==null||!clientId.endsWith(".apps.googleusercontent.com")||
                nonce==null||nonce.length()<32||nonce.length()>128){
            call.reject("Google sign-in configuration unavailable");
            return;
        }
        try {
            GetSignInWithGoogleOption option=new GetSignInWithGoogleOption.Builder(clientId)
                    .setNonce(nonce).build();
            GetCredentialRequest request=new GetCredentialRequest.Builder()
                    .addCredentialOption(option).build();
            activity.runOnUiThread(()->CredentialManager.create(activity).getCredentialAsync(
                activity,request,new CancellationSignal(),ContextCompat.getMainExecutor(activity),
                new CredentialManagerCallback<GetCredentialResponse,GetCredentialException>(){
                    @Override public void onResult(GetCredentialResponse response){
                        Credential result=response.getCredential();
                        if(!(result instanceof CustomCredential)||
                           !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(result.getType())){
                            call.reject("Unexpected Google credential");return;
                        }
                        try{
                            JSObject payload=new JSObject();
                            payload.put("credential",GoogleIdTokenCredential.createFrom(
                                    ((CustomCredential)result).getData()).getIdToken());
                            call.resolve(payload);
                        }catch(Exception ignored){call.reject("Google sign-in failed");}
                    }
                    @Override public void onError(GetCredentialException ignored){
                        call.reject("Google sign-in cancelled or unavailable");
                    }
                }
            ));
        }catch(Exception ignored){call.reject("Google sign-in unavailable on this device");}
    }
}
