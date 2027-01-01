package com.github.catvod.crawler;

public class SpiderDebug {
    private static boolean enabled() {
        return Boolean.getBoolean("tvbox.spider.debug");
    }

    public static void log(String msg) {
        if (enabled()) System.err.println("[Spider] " + msg);
    }

    public static void log(Object msg) {
        if (enabled()) System.err.println("[Spider] " + String.valueOf(msg));
    }

    public static void log(Throwable t) {
        if (enabled() && t != null) t.printStackTrace();
    }

    public static void log(String msg, Throwable t) {
        if (enabled()) {
            System.err.println("[Spider] " + msg);
            if (t != null) t.printStackTrace();
        }
    }
}
