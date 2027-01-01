package com.github.catvod.spider;

/**
 * 桌面端 DexNative 兼容 stub：
 * 部分 TVBox 蜘蛛基座用 DexNative.getLoader() 拿二级 dex 的 ClassLoader，
 * 桌面端没有 ART 动态加载，这里返回 null，让调用方走普通反射路径或安全降级。
 */
public final class DexNative {
    public static Object getLoader(Object obj) { return null; }
    public static Object getLoader(String dexPath) { return null; }
    public static Object getLoader(String dexPath, Object obj) { return null; }
    public static Object getLoader(Object obj, String soPath) { return null; }
    public static Object getLoadedDex(Object obj) { return null; }
    public static Object getSpider(Object obj, String key) { return null; }
    public static Object getSpider(Object obj, String key, String ext) { return null; }
    public static Object getProxy(Object obj, String url) { return null; }
    public static Object getVideo(Object obj, String url) { return null; }
    public static String getVersion() { return "desktop"; }
    private DexNative() {}
}
