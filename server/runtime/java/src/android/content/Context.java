package android.content;

import android.content.pm.PackageManager;
import java.io.File;
import java.util.HashMap;
import java.util.Map;

/** 桌面端 Android Context 最小兼容层：仅实现 spider.jar 常用的文件与配置读取能力 */
public class Context {
    private final File baseDir;
    private final Map<String, SharedPreferences> prefs = new HashMap<>();

    public Context() {
        this(new File(System.getProperty("java.io.tmpdir"), "tvbox-desktop-spider"));
    }

    public Context(File baseDir) {
        this.baseDir = baseDir;
        this.baseDir.mkdirs();
    }

    public Context getApplicationContext() { return this; }
    public String getPackageName() { return "com.tvbox.desktop"; }
    public File getFilesDir() { return baseDir; }
    public File getCacheDir() { File d = new File(baseDir, "cache"); d.mkdirs(); return d; }
    public File getExternalFilesDir(String type) { return getFilesDir(); }
    public Object getSystemService(String name) { return null; }
    public String getString(int resId) { return ""; }
    public PackageManager getPackageManager() { return new PackageManager(); }
    public android.content.pm.PackageInfo getPackageInfo(String name, int flags) throws PackageManager.NameNotFoundException { return new android.content.pm.PackageInfo(); }
    public String getPackageCodePath() { return baseDir.getAbsolutePath(); }

    public SharedPreferences getSharedPreferences(String name, int mode) {
        return prefs.computeIfAbsent(name, k -> new SharedPreferences.Impl(new File(baseDir, k + ".xml")));
    }

    public android.content.pm.ApplicationInfo getApplicationInfo() {
        return new android.content.pm.ApplicationInfo();
    }

    public android.content.pm.ApplicationInfo getApplicationInfo(String pkg, int flags) throws PackageManager.NameNotFoundException {
        return new android.content.pm.ApplicationInfo();
    }

    public int checkCallingOrSelfPermission(String permission) { return android.content.pm.PackageManager.PERMISSION_GRANTED; }
    public int checkSelfPermission(String permission) { return android.content.pm.PackageManager.PERMISSION_GRANTED; }
    public int checkPermission(String permission, int pid) { return android.content.pm.PackageManager.PERMISSION_GRANTED; }
}
