package com.ozzyl.billing;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.ComponentActivity;
import androidx.annotation.NonNull;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.Preview;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.JSObject;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.common.InputImage;
import java.net.URI;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.LinkedHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.Locale;
import okhttp3.OkHttpClient;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native CameraX screen: upper live camera and lower, always-visible staged
 * product selection. No keyboard, HTML overlay or hidden WebView camera.
 * The screen performs only read-only shop-scoped lookup; it NEVER posts a bill.
 */
public final class OzzylCameraActivity extends ComponentActivity {
    static final String EXTRA_SHOP_ID="ozzylShopId";
    static final String EXTRA_SELECTED="ozzylSelectedItems";
    static final String EXTRA_SELLING_UNITS="ozzylSellingUnitsEnabled";
    private static final int NAVY=Color.rgb(18,57,68);
    private static final int TEAL=Color.rgb(7,136,117);
    private static final int MINT=Color.rgb(24,185,155);
    private static final int INK=Color.rgb(26,48,54);
    private static final int WHITE=Color.WHITE;
    private static final int MAX_UI_ITEMS=OzzylScannerCart.MAX_DISTINCT;

    private String shopId;
    private boolean sellingUnitsEnabled;
    private PreviewView previewView;
    private LinearLayout listView;
    private ScrollView productScroll;
    private TextView countView,statusView,grandTotalView;
    private Button torchButton;
    private ProcessCameraProvider cameraProvider;
    private Camera camera;
    private BarcodeScanner detector;
    private final OzzylScannerCart cart=new OzzylScannerCart();
    private final Set<String> pending=new HashSet<>();
    private final Map<String,Long> lastSeen=new LinkedHashMap<>();
    private final AtomicBoolean analysisBusy=new AtomicBoolean(false);
    private final ExecutorService analysisThread=Executors.newSingleThreadExecutor();
    private final ExecutorService lookupThread=Executors.newSingleThreadExecutor();
    private final OkHttpClient http=new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .connectTimeout(10,java.util.concurrent.TimeUnit.SECONDS)
        .readTimeout(12,java.util.concurrent.TimeUnit.SECONDS)
        .build();
    private boolean finished=false;
    private boolean torchOn=false;

    private int dp(float size){return Math.round(getResources().getDisplayMetrics().density*size);}
    private TextView label(String text,int size,int color,boolean bold){
        TextView label=new TextView(this);
        label.setText(text);label.setTextSize(size);label.setTextColor(color);
        if(bold)label.setTypeface(null,android.graphics.Typeface.BOLD);
        return label;
    }
    private Button button(String text){
        Button b=new Button(this);
        b.setText(text);
        b.setTextSize(15);
        b.setTextColor(WHITE);
        b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(TEAL));
        b.setMinHeight(dp(44));
        return b;
    }
    private LinearLayout.LayoutParams lp(int width,int height){
        return new LinearLayout.LayoutParams(width,height);
    }

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        shopId=getIntent().getStringExtra(EXTRA_SHOP_ID);
        sellingUnitsEnabled=getIntent().getBooleanExtra(EXTRA_SELLING_UNITS,false);
        if(shopId==null||!shopId.matches(OzzylMediaPolicy.UUID)){
            setResult(Activity.RESULT_CANCELED);
            finish();return;
        }
        getWindow().setStatusBarColor(NAVY);
        getWindow().setNavigationBarColor(NAVY);
        // Camera preview is a native TextureView, never a WebView background.
        LinearLayout screen=new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setBackgroundColor(WHITE);
        ViewCompat.setOnApplyWindowInsetsListener(screen,(view,insets)->{
            androidx.core.graphics.Insets bars=insets.getInsets(WindowInsetsCompat.Type.systemBars());
            view.setPadding(bars.left,bars.top,bars.right,bars.bottom);
            return insets;
        });
        setContentView(screen);

        LinearLayout top=new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setBackgroundColor(NAVY);
        top.setPadding(dp(14),dp(5),dp(10),dp(5));
        TextView title=label("পণ্য স্ক্যান করুন",18,WHITE,true);
        top.addView(title,new LinearLayout.LayoutParams(0,dp(54),1));
        title.setGravity(Gravity.CENTER_VERTICAL);
        torchButton=button("ফ্ল্যাশ");
        torchButton.setOnClickListener(view->toggleTorch());
        top.addView(torchButton,lp(dp(82),dp(46)));
        Button done=button("শেষ করুন");
        done.setContentDescription("ক্যামেরা বন্ধ করে নির্বাচিত পণ্য বিলে যোগ করুন");
        done.setOnClickListener(view->closeWithSelection());
        top.addView(done,lp(dp(115),dp(46)));
        screen.addView(top,lp(-1,dp(64)));

        FrameLayout cameraFrame=new FrameLayout(this);
        cameraFrame.setBackgroundColor(Color.BLACK);
        previewView=new PreviewView(this);
        previewView.setContentDescription("Native live camera preview");
        // COMPATIBLE uses TextureView; works reliably on devices where SurfaceView
        // composition over a WebView or transparent layer failed.
        previewView.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        cameraFrame.addView(previewView,new FrameLayout.LayoutParams(-1,-1));
        FrameLayout target=new FrameLayout(this);
        android.graphics.drawable.GradientDrawable border=new android.graphics.drawable.GradientDrawable();
        border.setColor(Color.TRANSPARENT);
        border.setCornerRadius(dp(16));
        border.setStroke(dp(3),MINT);
        target.setBackground(border);
        FrameLayout.LayoutParams targetSize=new FrameLayout.LayoutParams(dp(280),dp(150),Gravity.CENTER);
        cameraFrame.addView(target,targetSize);
        // Compact live view: reserve 60% of the remaining screen for the scanned cart.
        // Camera view stays large enough for the 280×150 dp targeting rectangle.
        screen.addView(cameraFrame,new LinearLayout.LayoutParams(-1,0,2));

        LinearLayout lower=new LinearLayout(this);
        lower.setOrientation(LinearLayout.VERTICAL);
        lower.setBackgroundColor(WHITE);
        lower.setPadding(dp(13),dp(10),dp(13),dp(6));
        LinearLayout summary=new LinearLayout(this);
        summary.setGravity(Gravity.CENTER_VERTICAL);
        countView=label("কার্ট · স্ক্যান: ০টি পণ্য",17,INK,true);
        summary.addView(countView,new LinearLayout.LayoutParams(0,dp(36),1));
        grandTotalView=label("৳ ০.০০",16,TEAL,true);
        summary.addView(grandTotalView,lp(-2,dp(36)));
        grandTotalView.setGravity(Gravity.CENTER_VERTICAL);
        lower.addView(summary);
        statusView=label("ক্যামেরায় পণ্যের বারকোড ধরুন। একই পণ্যের পরিমাণ + দিয়ে বাড়ান।",13,INK,false);
        statusView.setPadding(0,dp(4),0,dp(7));
        lower.addView(statusView,lp(-1,-2));
        ScrollView scroll=new ScrollView(this);
        productScroll=scroll;
        scroll.setFillViewport(false);
        listView=new LinearLayout(this);
        listView.setContentDescription("Scanned products and quantity controls");
        listView.setOrientation(LinearLayout.VERTICAL);
        TextView empty=label("এখনো কোনো পণ্য স্ক্যান হয়নি",15,INK,false);
        empty.setGravity(Gravity.CENTER);
        listView.addView(empty,lp(-1,dp(100)));
        scroll.addView(listView,lp(-1,-2));
        lower.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        screen.addView(lower,new LinearLayout.LayoutParams(-1,0,3));

        BarcodeScannerOptions options=new BarcodeScannerOptions.Builder()
            // Printed Ozzyl Code 128 / QR plus real-packaged EAN-8, EAN-13 and UPC-A.
            .setBarcodeFormats(Barcode.FORMAT_CODE_128,Barcode.FORMAT_QR_CODE,
                Barcode.FORMAT_EAN_8,Barcode.FORMAT_EAN_13,Barcode.FORMAT_UPC_A)
            .build();
        detector=BarcodeScanning.getClient(options);
        startCamera();
    }

    private void startCamera(){
        ListenableFuture<ProcessCameraProvider> future=ProcessCameraProvider.getInstance(this);
        future.addListener(()->{
            if(finished||isFinishing())return;
            try{
                cameraProvider=future.get();
                cameraProvider.unbindAll();
                Preview preview=new Preview.Builder().build();
                preview.setSurfaceProvider(previewView.getSurfaceProvider());
                ImageAnalysis analysis=new ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build();
                analysis.setAnalyzer(analysisThread,this::analyze);
                camera=cameraProvider.bindToLifecycle(this,CameraSelector.DEFAULT_BACK_CAMERA,preview,analysis);
                statusView.setText("ক্যামেরা চালু। পণ্য ধরুন; একই পণ্য আবার ধরলে পরিমাণ বাড়বে না।");
            }catch(Exception ex){
                statusView.setText("ক্যামেরা চালু হয়নি। ফোনের Camera permission বা অন্য অ্যাপ পরীক্ষা করুন।");
            }
        },ContextCompat.getMainExecutor(this));
    }
    @androidx.camera.core.ExperimentalGetImage
    private void analyze(@NonNull ImageProxy proxy){
        if(finished||!analysisBusy.compareAndSet(false,true)){
            proxy.close();return;
        }
        android.media.Image image=proxy.getImage();
        if(image==null){analysisBusy.set(false);proxy.close();return;}
        InputImage input=InputImage.fromMediaImage(image,proxy.getImageInfo().getRotationDegrees());
        detector.process(input)
            .addOnSuccessListener(barcodes->{
                for(Barcode item:barcodes){
                    String code=OzzylScannerPolicy.normalize(item.getRawValue(),sellingUnitsEnabled);
                    if(code!=null){acceptCode(code);break;}
                }
            }).addOnCompleteListener(task->{
                analysisBusy.set(false);
                proxy.close();
            });
    }
    private void acceptCode(String code){
        runOnUiThread(()->{
            if(finished||cart.get(code)!=null||pending.contains(code))return;
            boolean groupPending=false;
            for(String waiting:pending)if(waiting.matches("^B[0-9A-F]{16}$")){groupPending=true;break;}
            if((code.matches("^B[0-9A-F]{16}$")&&(cart.size()>0||!pending.isEmpty()))||
                cart.hasGroupSelection()||groupPending){
                statusView.setText("বক্স/শেলফ QR আলাদা স্ক্যান করুন; আগে বিলে ফিরে নির্বাচিত পণ্য যোগ করুন।");
                return;
            }
            long now=android.os.SystemClock.elapsedRealtime();
            if(now-lastSeen.getOrDefault(code,0L)<2000)return;
            if(cart.size()+pending.size()>=MAX_UI_ITEMS){
                statusView.setText("একবারে সর্বোচ্চ ৬০ ধরনের পণ্য বেছে নিতে পারবেন।");return;
            }
            lastSeen.put(code,now);
            pending.add(code);
            statusView.setText("পণ্য খোঁজা হচ্ছে…");
            lookupThread.execute(()->lookupProduct(code));
        });
    }
    private void lookupProduct(String code){
        OzzylScannerCart.Product item=null;
        String failure=null;
        try{
            // A multi-unit Code128 is an exact, shop-scoped identity. Read it
            // from the same authenticated backend before legacy product scan.
            // No final money/stock authority lives on this Android screen.
            if(sellingUnitsEnabled&&!code.matches("^B[0-9A-F]{16}$")){
                String unitUrl=OzzylApiPolicy.ORIGIN+"/api/shops/"+shopId+"/selling-units/scan/"+code;
                URI unitUri=OzzylApiPolicy.checkedUri(unitUrl);
                JSObject unitHeaders=new JSObject();
                unitHeaders.put("x-ozzyl-client","1");
                OzzylNativeHttpTransport.Result unitResponse=
                    new OzzylNativeHttpTransport(http).execute(unitUri,"GET",null,unitHeaders);
                if(unitResponse.status==200){
                    JSONObject u=new JSONObject(unitResponse.data);
                    JSONObject p=u.getJSONObject("product");
                    JSONObject selected=u.getJSONObject("sellingUnit");
                    String factor=selected.getString("sellingFactor");
                    String amount=selected.getString("sellingUnitPriceMinor");
                    if(!code.equals(u.getString("matchedCode"))||
                       !p.getBoolean("active")||
                       !p.getString("id").matches(OzzylMediaPolicy.UUID)||
                       !selected.getString("sellingUnitId").matches(OzzylMediaPolicy.UUID)||
                       !factor.matches("^[1-9][0-9]{0,8}$")||
                       !amount.matches("^(0|[1-9][0-9]{0,10})$")||
                       Long.parseLong(amount)>10000000000L)
                        throw new IllegalStateException("Invalid signed-in selling-unit identity");
                    item=new OzzylScannerCart.Product(p.getString("id"),code,
                        p.getString("name")+" ("+selected.getString("sellingUnitCode")+")",
                        selected.getString("sellingUnitCode"),Long.parseLong(amount),
                        p.optBoolean("trackStock",false),
                        p.optLong("availablePieces",0),Integer.parseInt(factor));
                }else if(unitResponse.status!=404){
                    throw new IllegalStateException("Selling-unit barcode unavailable");
                }
            }
            if(item==null){
            String path=OzzylApiPolicy.ORIGIN+"/api/shops/"+shopId+"/products/scan/"+code;
            URI uri=OzzylApiPolicy.checkedUri(path);
            JSObject headers=new JSObject();
            headers.put("x-ozzyl-client","1");
            OzzylNativeHttpTransport.Result response=
                new OzzylNativeHttpTransport(http).execute(uri,"GET",null,headers);
            if(response.status!=200)throw new IllegalStateException("Product not found");
            JSONObject resolved=new JSONObject(response.data);
            if(code.startsWith("B")){
                // Group code selects a container; it is never a priced inventory item.
                JSONObject group=resolved.getJSONObject("scanGroup");
                if(!code.equals(group.getString("code"))||
                    !group.getString("id").matches(OzzylMediaPolicy.UUID)||
                    group.getJSONArray("items").length()<1)
                    throw new IllegalStateException("Invalid Smart Pack response");
                item=new OzzylScannerCart.Product(group.getString("id"),code,
                    group.getString("label")+" (বক্স/শেলফ)", "PCS",0,false,0);
            }else{
                JSONObject product=resolved.getJSONObject("product");
                if(!code.equals(resolved.getString("matchedCode"))||
                    !product.getString("barcodeCode").matches("^O[0-9]{6,12}$")||
                    !product.getBoolean("active")||
                    !product.getString("id").matches(OzzylMediaPolicy.UUID))
                    throw new IllegalStateException("Invalid product response");
                // Manufacturer aliases always resolve to the canonical Ozzyl
                // product identity, so they cannot add duplicate cart lines.
                item=new OzzylScannerCart.Product(product.getString("id"),
                    product.getString("barcodeCode"),product.getString("name"),
                    product.optString("unitCode","PCS"),product.getLong("unitPriceMinor"),
                    product.optBoolean("trackStock",false),
                    product.optLong("availablePieces",0));
            }
            }
        }catch(Exception ex){
            failure="পণ্য পাওয়া যায়নি বা নেটওয়ার্ক সমস্যা। আবার স্ক্যান করুন।";
        }
        final OzzylScannerCart.Product found=item;
        final String message=failure;
        runOnUiThread(()->{
            pending.remove(code);
            if(finished)return;
            if(found==null){statusView.setText(message);return;}
            try{
                if(cart.add(found)){
                    statusView.setText(found.group
                        ?"বক্স/শেলফ কোড পাওয়া গেছে। একা নির্বাচন করে বিলে ফিরে পণ্য ও পরিমাণ বাছুন।"
                        :found.name+" যোগ হয়েছে। আরও পণ্য স্ক্যান করুন।");
                    renderList();
                    productScroll.post(()->productScroll.fullScroll(View.FOCUS_DOWN));
                }
            }catch(IllegalArgumentException ex){statusView.setText("এই পণ্যের স্টক পর্যাপ্ত নয়।");}
            catch(IllegalStateException ex){statusView.setText("স্ক্যান তালিকা পূর্ণ। বিলে ফিরে যান।");}
        });
    }
    private void renderList(){
        int scrollPosition=productScroll.getScrollY();
        listView.removeAllViews();
        for(OzzylScannerCart.Product product:cart.items()){
            LinearLayout row=new LinearLayout(this);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(5),dp(6),dp(5),dp(6));
            LinearLayout info=new LinearLayout(this);
            info.setOrientation(LinearLayout.VERTICAL);
            info.addView(label(product.name,15,INK,true));
            info.addView(label(product.group?
                "বিলে ফিরে পণ্য বাছুন · "+product.code:
                "৳ "+String.format(Locale.ROOT,"%.2f",product.unitPriceMinor/100.0)+
                    " / "+product.unit+" · "+product.code,12,INK,false));
            row.addView(info,new LinearLayout.LayoutParams(0,dp(63),1));
            Button minus=button("−");minus.setContentDescription(product.name+" পরিমাণ কমান");
            minus.setOnClickListener(view->{cart.decrement(product.code);renderList();});
            row.addView(minus,lp(dp(40),dp(44)));
            TextView qty=label(product.quantity(),16,INK,true);
            qty.setGravity(Gravity.CENTER);
            row.addView(qty,lp(dp(56),dp(44)));
            Button plus=button("+");plus.setContentDescription(product.name+" পরিমাণ বাড়ান");
            plus.setEnabled(!product.group&&product.canIncrement());
            plus.setOnClickListener(view->{
                if(!cart.increment(product.code))Toast.makeText(this,"স্টক বা পরিমাণের সীমা",Toast.LENGTH_SHORT).show();
                renderList();
            });
            row.addView(plus,lp(dp(40),dp(44)));
            listView.addView(row,lp(-1,dp(72)));
            View divider=new View(this);divider.setBackgroundColor(Color.rgb(225,232,229));
            listView.addView(divider,lp(-1,dp(1)));
        }
        if(cart.size()==0){
            TextView empty=label("এখনো কোনো পণ্য স্ক্যান হয়নি",15,INK,false);
            empty.setGravity(Gravity.CENTER);
            listView.addView(empty,lp(-1,dp(94)));
        }
        int count=0;
        for(OzzylScannerCart.Product item:cart.items())count+=item.steps;
        countView.setText("কার্ট · পণ্য: "+cart.size()+" ধরন · পরিমাণ: "+count);
        grandTotalView.setText(cart.hasGroupSelection()?"বক্স/শেলফ: বিলে ফিরে পণ্য ও পরিমাণ বাছুন":
            "৳ "+String.format(Locale.ROOT,"%.2f",cart.estimatedTotalMinor()/100.0));
        productScroll.post(()->productScroll.scrollTo(0,scrollPosition));
    }
    private void toggleTorch(){
        if(camera==null){Toast.makeText(this,"ক্যামেরা প্রস্তুত নয়",Toast.LENGTH_SHORT).show();return;}
        torchOn=!torchOn;
        camera.getCameraControl().enableTorch(torchOn);
        torchButton.setText(torchOn?"ফ্ল্যাশ অফ":"ফ্ল্যাশ");
    }
    private void closeWithSelection(){
        if(finished)return;
        if(!pending.isEmpty()){
            new android.app.AlertDialog.Builder(this)
                .setTitle("স্ক্যান শেষ করবেন?")
                .setMessage("কিছু পণ্য এখনো খোঁজা হচ্ছে। পাওয়া পণ্যগুলো নিয়ে বিলিংয়ে ফিরবেন?")
                .setPositiveButton("যা আছে যোগ করুন",(dialog,which)->finishSelection())
                .setNegativeButton("অপেক্ষা",null)
                .show();
            return;
        }
        finishSelection();
    }
    private void finishSelection(){
        if(finished)return;
        finished=true;
        JSONArray items=new JSONArray();
        for(OzzylScannerCart.Product product:cart.items()){
            JSONObject selected=new JSONObject();
            try{
                selected.put("barcode",product.code);
                selected.put("steps",product.steps);
                items.put(selected);
            }catch(org.json.JSONException ignored){}
        }
        Intent result=new Intent();
        result.putExtra(EXTRA_SELECTED,items.toString());
        setResult(Activity.RESULT_OK,result);
        finish();
    }
    @Override public void onBackPressed(){closeWithSelection();}
    @Override protected void onDestroy(){
        finished=true;
        if(cameraProvider!=null)cameraProvider.unbindAll();
        if(detector!=null)detector.close();
        analysisThread.shutdownNow();
        lookupThread.shutdownNow();
        super.onDestroy();
    }
}
