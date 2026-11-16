package com.ozzyl.billing;

import org.junit.Test;
import static org.junit.Assert.*;

public final class OzzylScannerCartTest {
    @Test public void selectedBoxCountsPhysicalStockButNotTwelveTimesItsPrice(){
        OzzylScannerCart cart=new OzzylScannerCart();
        OzzylScannerCart.Product box=new OzzylScannerCart.Product(
            "11111111-1111-4111-8111-111111111111","BOX-A00","Soap (Box)","BOX",
            13000,true,24,12);
        assertTrue(cart.add(box));
        assertFalse(cart.hasGroupSelection());
        assertEquals("1",box.quantity());
        assertEquals(13000,cart.estimatedTotalMinor());
        assertTrue(cart.increment(box.code));
        assertEquals("2",box.quantity());
        assertEquals(26000,cart.estimatedTotalMinor());
        assertFalse(cart.increment(box.code));
    }
    @Test public void smartPackIsASelectionOnlyNotNativeQuantityOrSale(){
        OzzylScannerCart cart=new OzzylScannerCart();
        OzzylScannerCart.Product group=new OzzylScannerCart.Product("11111111-1111-4111-8111-111111111111",
            "B0123456789ABCDEF","Mixed carton","PCS",0,false,0);
        assertTrue(cart.add(group));
        assertFalse(group.canIncrement());
        assertTrue(cart.hasGroupSelection());
        assertFalse(cart.increment(group.code));
        assertEquals(1,cart.size());
        assertEquals("1",cart.get(group.code).quantity());
        assertEquals(0,cart.estimatedTotalMinor());
    }
    private OzzylScannerCart.Product product(String code,String unit,boolean tracked,long stock){
        return new OzzylScannerCart.Product("qa-id",code,"Test item",unit,12500,tracked,stock);
    }
    @Test public void repeatedCameraFramesNeverAddDuplicatesOrAutoincrement(){
        OzzylScannerCart cart=new OzzylScannerCart();
        assertTrue(cart.add(product("O123456","PCS",true,3)));
        assertFalse(cart.add(product("O123456","PCS",true,3)));
        assertEquals(1,cart.size());
        assertEquals("1",cart.get("O123456").quantity());
        assertTrue(cart.increment("O123456"));
        assertEquals("2",cart.get("O123456").quantity());
        assertTrue(cart.increment("O123456"));
        assertFalse(cart.increment("O123456"));
        assertEquals(37500,cart.estimatedTotalMinor());
        assertTrue(cart.decrement("O123456"));
        assertEquals("2",cart.get("O123456").quantity());
        assertTrue(cart.decrement("O123456"));
        assertTrue(cart.decrement("O123456"));
        assertEquals(0,cart.size());
    }
    @Test public void kiloAndLiterStepsRespectBaseStockUnits(){
        OzzylScannerCart cart=new OzzylScannerCart();
        assertTrue(cart.add(product("O111111","KG",true,200)));
        assertEquals("0.1",cart.get("O111111").quantity());
        assertTrue(cart.increment("O111111"));
        assertEquals("0.2",cart.get("O111111").quantity());
        assertFalse(cart.increment("O111111"));
        assertTrue(cart.add(product("O222222","L",true,500)));
        assertEquals("0.1",cart.get("O222222").quantity());
        assertTrue(cart.add(product("O333333","CM",true,20)));
        assertEquals("1",cart.get("O333333").quantity());
        assertTrue(cart.increment("O333333"));
        assertEquals("2",cart.get("O333333").quantity());
    }
    @Test public void rejectsOutOfStockProduct(){
        OzzylScannerCart cart=new OzzylScannerCart();
        try{cart.add(product("O111111","PCS",true,0));fail();}
        catch(IllegalArgumentException expected){}
        assertEquals(0,cart.size());
    }
}
