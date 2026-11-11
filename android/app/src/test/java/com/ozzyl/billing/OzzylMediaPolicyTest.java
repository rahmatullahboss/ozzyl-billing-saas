package com.ozzyl.billing;

import org.junit.Test;
import static org.junit.Assert.*;

public class OzzylMediaPolicyTest {
    private static final String SHOP="a5b8ccef-ef13-44d0-ac0e-c59feb1ba319";
    private static final String PRODUCT="1a55900c-e9a4-4cdf-9328-ce92ba0728da";
    @Test public void restrictsImageScopeAndSourceBytes() {
        assertEquals(OzzylApiPolicy.ORIGIN+"/api/shops/"+SHOP+"/products/"+PRODUCT+"/image",
            OzzylMediaPolicy.imageUri(SHOP,PRODUCT).toString());
        for(String p:new String[]{"../../admin","111","1%2F2",null}){
            try{OzzylMediaPolicy.imageUri(SHOP,p);fail();}catch(IllegalArgumentException expected){}
        }
        byte[] valid=new byte[24];
        valid[0]='R';valid[1]='I';valid[2]='F';valid[3]='F';
        valid[8]='W';valid[9]='E';valid[10]='B';valid[11]='P';
        OzzylMediaPolicy.validateImage(valid);
        valid[0]='x';
        try{OzzylMediaPolicy.validateImage(valid);fail();}catch(IllegalArgumentException expected){}
        try{OzzylMediaPolicy.validateImage(new byte[512*1024+1]);fail();}catch(IllegalArgumentException expected){}
        OzzylMediaPolicy.validateKey("test:key-1");
        try{OzzylMediaPolicy.validateKey("x\r\nCookie:y");fail();}catch(IllegalArgumentException expected){}
    }
}
