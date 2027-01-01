package android.content.pm;

/** 桌面端 android.content.pm.ApplicationInfo 兼容 stub */
public class ApplicationInfo {
    public String packageName = "com.tvbox.desktop";
    public String processName = "com.tvbox.desktop";
    public String sourceDir = System.getProperty("java.io.tmpdir");
    public String publicSourceDir = sourceDir;
    public String dataDir = System.getProperty("java.io.tmpdir");
    public String nativeLibraryDir = System.getProperty("java.io.tmpdir");
    public String className;
    public int flags = 0;
    public int targetSdkVersion = 33;
}
