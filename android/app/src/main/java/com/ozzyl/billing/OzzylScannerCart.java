package com.ozzyl.billing;

import java.util.LinkedHashMap;
import java.util.ArrayList;
import java.util.List;

/** No billing write here: editable staged scan selection only. */
final class OzzylScannerCart {
    static final int MAX_DISTINCT=60;
    static final int MAX_STEPS=999;
    static final class Product {
        final String id,code,name,unit;
        final long unitPriceMinor,availablePieces;
        final boolean trackStock;
        int steps=1;
        final int selectedUnitBaseFactor;
        final boolean group;
        Product(String id,String code,String name,String unit,long price,boolean tracked,long available){
            this.id=id;this.code=code;this.name=name;this.unit=unit;
            unitPriceMinor=price;trackStock=tracked;availablePieces=available;
            this.selectedUnitBaseFactor=0;
            this.group=code.matches("^B[0-9A-F]{16}$");
        }
        Product(String id,String code,String name,String unit,long price,boolean tracked,
                long available,int baseFactor){
            this.id=id;this.code=code;this.name=name;this.unit=unit;
            this.unitPriceMinor=price;this.trackStock=tracked;this.availablePieces=available;
            this.selectedUnitBaseFactor=baseFactor;
            this.group=false;
            if(baseFactor<1||baseFactor>1000000000)
                throw new IllegalArgumentException("Invalid selected unit conversion");
        }
        int scale(){
            switch(unit){
                case "KG":case "L":case "M":return 1000;
                case "CM":return 10;
                default:return 1;
            }
        }
        int stepBase(){
            if(selectedUnitBaseFactor>0)return selectedUnitBaseFactor;
            switch(unit){
                case "KG":case "L":case "M":return 100;
                case "CM":return 10;
                default:return 1;
            }
        }
        String quantity(){
            if(selectedUnitBaseFactor>0)return Integer.toString(steps);
            long base=(long)steps*stepBase();
            int scale=scale();
            if(scale==1)return Long.toString(base);
            if(base%scale==0)return Long.toString(base/scale);
            return java.math.BigDecimal.valueOf(base).divide(java.math.BigDecimal.valueOf(scale))
                .stripTrailingZeros().toPlainString();
        }
        long subtotalMinor(){
            if(selectedUnitBaseFactor>0)return Math.multiplyExact(unitPriceMinor,(long)steps);
            return java.math.BigDecimal.valueOf(unitPriceMinor)
                .multiply(java.math.BigDecimal.valueOf(steps*(long)stepBase()))
                .divide(java.math.BigDecimal.valueOf(scale()),0,java.math.RoundingMode.HALF_UP).longValue();
        }
        boolean canIncrement(){
            if(group)return false; // group quantity is chosen in shared React POS
            return steps<MAX_STEPS&&(!trackStock||(steps+1L)*stepBase()<=availablePieces);
        }
    }
    private final LinkedHashMap<String,Product> products=new LinkedHashMap<>();
    boolean add(Product product){
        if(products.containsKey(product.code))return false;
        if(products.size()>=MAX_DISTINCT)throw new IllegalStateException("Scanner selection is full");
        if(product.trackStock&&product.availablePieces<product.stepBase())
            throw new IllegalArgumentException("Out of stock");
        if(product.unitPriceMinor<0)throw new IllegalArgumentException("Invalid product price");
        products.put(product.code,product);
        return true;
    }
    Product get(String code){return products.get(code);}
    boolean hasGroupSelection(){
        for(Product p:products.values())if(p.group)return true;
        return false;
    }
    int size(){return products.size();}
    List<Product> items(){return new ArrayList<>(products.values());}
    boolean increment(String code){
        Product product=get(code);
        if(product==null||!product.canIncrement())return false;
        product.steps++;
        return true;
    }
    boolean decrement(String code){
        Product product=get(code);
        if(product==null)return false;
        if(product.steps==1){products.remove(code);return true;}
        product.steps--;
        return true;
    }
    long estimatedTotalMinor(){
        long amount=0;
        for(Product product:products.values())amount=Math.addExact(amount,product.subtotalMinor());
        return amount;
    }
}
