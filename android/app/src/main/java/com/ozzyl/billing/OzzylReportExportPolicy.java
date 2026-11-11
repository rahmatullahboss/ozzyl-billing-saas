package com.ozzyl.billing;

import java.net.URI;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Strictly limited read-only CSV export URL builder. Server remains the RBAC authority. */
final class OzzylReportExportPolicy {
    static final int MAX_CSV_BYTES=12*1024*1024;
    private static final String UUID_PATTERN=
        "(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";
    private OzzylReportExportPolicy(){}
    static URI uri(String shopId,String report,String from,String to) {
        if(shopId==null||!shopId.matches(UUID_PATTERN))
            throw new IllegalArgumentException("Invalid shop identifier");
        if(!"export".equals(report)&&!"events".equals(report))
            throw new IllegalArgumentException("Unsupported report");
        Date a=parseDate(from),b=parseDate(to);
        if(a.after(b))throw new IllegalArgumentException("Invalid date range");
        return OzzylApiPolicy.checkedUri(OzzylApiPolicy.ORIGIN+"/api/shops/"+shopId+
            "/reports/"+report+".csv?from="+from+"&to="+to);
    }
    private static Date parseDate(String value) {
        if(value==null||!value.matches("^20[0-9]{2}-(0[1-9]|1[0-2])-[0-3][0-9]$"))
            throw new IllegalArgumentException("Invalid report date");
        try {
            SimpleDateFormat parser=new SimpleDateFormat("yyyy-MM-dd",Locale.ROOT);
            parser.setLenient(false);
            return parser.parse(value);
        }catch(ParseException ex){throw new IllegalArgumentException("Invalid calendar date");}
    }
}
