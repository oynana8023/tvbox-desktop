import android.app.Application;
import android.content.Context;
import com.github.catvod.crawler.Spider;

import java.io.File;
import java.lang.reflect.Method;
import java.net.URL;
import java.net.URLClassLoader;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;

/** TVBox / CatVod spider.jar 桌面端桥接入口（每次进程执行一个动作） */
public class TvboxBridge {
    static final String START = "__TVBOX_BRIDGE_START__";
    static final String END = "__TVBOX_BRIDGE_END__";

    public static void main(String[] args) {
        String result;
        try {
            if (args.length < 5) throw new IllegalArgumentException("usage: jar api ext siteKey action [args...]");
            result = run(args);
        } catch (Throwable e) {
            Throwable root = e;
            while (root.getCause() != null && root.getCause() != root) root = root.getCause();
            StringBuilder sb = new StringBuilder("{\"error\":");
            sb.append(quote(String.valueOf(root.getMessage() != null ? root.getMessage() : root)));
            sb.append(",\"exception\":").append(quote(root.getClass().getName()));
            if (Boolean.getBoolean("tvbox.spider.debug")) {
                java.io.StringWriter sw = new java.io.StringWriter();
                root.printStackTrace(new java.io.PrintWriter(sw));
                sb.append(",\"stack\":").append(quote(sw.toString()));
            }
            sb.append("}");
            result = sb.toString();
        }
        if (result == null || result.trim().isEmpty()) result = "{}";
        System.out.println(START);
        System.out.println(result);
        System.out.println(END);
    }

    static String nonEmpty(String s) {
        return s == null || s.trim().isEmpty() ? "{}" : s;
    }

    static String quote(String s) {
        if (s == null) return "\"\"";
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') sb.append('\\').append(c);
            else if (c == '\n') sb.append("\\n");
            else if (c == '\r') sb.append("\\r");
            else if (c == '\t') sb.append("\\t");
            else if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
            else sb.append(c);
        }
        return sb.append('"').toString();
    }

    static String run(String[] args) throws Exception {
        String jarPath = args[0];
        String api = args[1];
        String ext = args[2];
        String siteKey = args[3];
        String action = args[4];

        File jar = new File(jarPath);
        if (!jar.exists()) throw new IllegalArgumentException("spider.jar 不存在: " + jarPath);
        ClassLoader parent = new StubClassLoader(TvboxBridge.class.getClassLoader());
        URLClassLoader loader = new URLClassLoader(new URL[]{jar.toURI().toURL()}, parent);
        Application context = new Application();

        try {
            try {
                Class<?> initCls = loader.loadClass("com.github.catvod.spider.Init");
                Method m = initCls.getMethod("init", Context.class);
                m.invoke(null, context);
            } catch (ClassNotFoundException | NoSuchMethodException ignored) {
            }

            String className;
            if (api.startsWith("csp_") && api.length() > 4) {
                className = "com.github.catvod.spider." + api.substring(4);
            } else if (ext.startsWith("com.")) {
                className = ext;
            } else {
                throw new IllegalArgumentException("无法定位 Spider 类: api=" + api + ", ext=" + ext);
            }
            Class<?> clz = loader.loadClass(className);
            Spider spider = (Spider) clz.getDeclaredConstructor().newInstance();
            spider.siteKey = siteKey;
            Method init = clz.getMethod("init", Context.class, String.class);
            init.invoke(spider, context, ext == null ? "" : ext);

            switch (action) {
                case "home": {
                    String s = spider.homeContent(true);
                    if (s == null || s.isEmpty() || "{}".equals(s)) s = spider.homeVideoContent();
                    return nonEmpty(s);
                }
                case "category": {
                    String tid = args[5], pg = args[6];
                    boolean filter = args.length > 7 && Boolean.parseBoolean(args[7]);
                    HashMap<String, String> extend = new HashMap<>();
                    if (args.length > 8 && !args[8].isEmpty()) {
                        for (String kv : args[8].split("&")) {
                            int i = kv.indexOf('=');
                            if (i > 0) extend.put(kv.substring(0, i), kv.substring(i + 1));
                        }
                    }
                    String s = spider.categoryContent(tid, pg, filter, extend);
                    return nonEmpty(s);
                }
                case "detail": {
                    List<String> ids = new ArrayList<>(Arrays.asList(args).subList(5, args.length));
                    String s = spider.detailContent(ids);
                    return nonEmpty(s);
                }
                case "search": {
                    String wd = args[5], pg = args.length > 6 ? args[6] : "1";
                    String s = spider.searchContent(wd, false, pg);
                    return nonEmpty(s);
                }
                case "play": {
                    String flag = args[5], id = args[6];
                    List<String> vipFlags = new ArrayList<>();
                    if (args.length > 7) vipFlags.addAll(Arrays.asList(args).subList(7, args.length));
                    String s = spider.playerContent(flag, id, vipFlags);
                    return nonEmpty(s);
                }
                default:
                    throw new IllegalArgumentException("未知动作: " + action);
            }
        } finally {
            loader.close();
        }
    }
}
