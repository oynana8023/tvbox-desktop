package com.github.catvod.crawler;

import android.content.Context;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import okhttp3.Dns;

/** TVBox / CatVod Spider 抽象基类桌面端兼容层 */
public abstract class Spider implements AutoCloseable {
    public String siteKey;
    public Object net;
    public Object local;
    public Object js;
    public Object dialog;

    public void init(Context context, String extend) throws Exception {}
    public String homeContent(boolean filter) throws Exception { return ""; }
    public String homeVideoContent() throws Exception { return ""; }
    public String categoryContent(String tid, String pg, boolean filter, HashMap<String, String> extend) throws Exception { return ""; }
    public String detailContent(List<String> ids) throws Exception { return ""; }
    public String searchContent(String key, boolean quick) throws Exception { return ""; }
    public String searchContent(String key, boolean quick, String pg) throws Exception { return searchContent(key, quick); }
    public String playerContent(String flag, String id, List<String> vipFlags) throws Exception { return ""; }
    public String liveContent(String url) throws Exception { return ""; }
    public boolean manualVideoCheck() throws Exception { return false; }
    public boolean isVideoFormat(String url) throws Exception { return false; }
    public Object[] proxy(Map<String, String> params) throws Exception { return new Object[0]; }
    public String action(String action) throws Exception { return ""; }
    public static okhttp3.Dns safeDns() { return Dns.SYSTEM; }
    public static okhttp3.Dns getDns() { return Dns.SYSTEM; }
    public void close() throws Exception {}
}
