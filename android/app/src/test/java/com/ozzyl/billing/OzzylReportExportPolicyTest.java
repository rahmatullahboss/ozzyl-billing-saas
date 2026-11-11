package com.ozzyl.billing;

import org.junit.Test;
import static org.junit.Assert.*;

public class OzzylReportExportPolicyTest {
    private static final String SHOP="a5b8ccef-ef13-44d0-ac0e-c59feb1ba319";
    @Test public void pinsReportToProductionHttpsAndOneShop() {
        assertEquals(OzzylApiPolicy.ORIGIN+"/api/shops/"+SHOP+
            "/reports/export.csv?from=2026-01-01&to=2026-11-11",
            OzzylReportExportPolicy.uri(SHOP,"export","2026-01-01","2026-11-11").toString());
        assertEquals("/api/shops/"+SHOP+"/reports/events.csv",
            OzzylReportExportPolicy.uri(SHOP,"events","2026-11-01","2026-11-11").getPath());
    }
    @Test public void invalidShopReportAndRangeAreDenied() {
        String[][] cases={{"../../other","export","2026-01-01","2026-11-11"},
            {SHOP,"../../admin","2026-01-01","2026-11-11"},
            {SHOP,"events","2026-11-12","2026-11-11"},
            {SHOP,"export","2026-02-30","2026-11-11"},
            {SHOP,"export","2026-01-01\nCookie:xx","2026-11-11"},
            {SHOP,"events","1999-01-01","2026-11-11"}};
        for(String[] c:cases){
            try{OzzylReportExportPolicy.uri(c[0],c[1],c[2],c[3]);fail("Accepted invalid report input");}
            catch(IllegalArgumentException expected){}
        }
    }
}
